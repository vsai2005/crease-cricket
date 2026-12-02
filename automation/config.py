"""Registered tasks, ownership boundaries, and local prompt assembly."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNS = ROOT / "automation" / "runs"
ID = re.compile(r"[a-z][a-z0-9-]{0,63}\Z")
TIERS = ("low", "medium", "high")
OWNERSHIP = {
    "integration": ("apps/web/", "index.html", "package.json", "vite.config.ts", "tests/e2e/", "playwright.config.ts"),
    "gameplay": ("packages/cricket/", "packages/animation/", "tests/cricket.test.ts"),
    "motion": ("packages/motion-sdk/", "packages/pose-engine/", "packages/motion-core/", "packages/cricket-motion/",
               "packages/motion/", "apps/motion-lab/", "tests/motion.test.ts"),
    "automation": ("automation/evidence/",),
    "assets": ("assets/", "public/assets/", "tools/cricket/", "tests/assets.test.ts"),
}
PROVIDERS = ("codex", "claude", "antigravity")
GATES = {
    "0": ("foundation",),
    "1": ("lint", "unit", "build", "e2e"),
    "2": (),
    "3": (),
    "4": (),
}
CHECKS = {"foundation", "lint", "build", "unit", "e2e", "smoke", "smoke-agy", "review", "gameplay", "motion", "automation", "assets-build", "assets-test"}


def within(path, scope):
    return path.startswith(scope) if scope.endswith("/") else path == scope


def safe_path(path):
    if not isinstance(path, str) or "\\" in path or ":" in path or path.startswith("/"):
        return False
    parts = path.rstrip("/").split("/")
    return all(part and part.lower() not in {".", "..", ".git"} for part in parts)


def load_tasks(root=ROOT):
    data = json.loads((root / "automation" / "tasks.json").read_text(encoding="utf-8"))
    tasks = {}
    for task in data:
        task_id = task["id"]
        owner = task["owner"]
        paths = task["paths"]
        if not ID.fullmatch(task_id) or task_id in tasks:
            raise ValueError(f"Invalid or duplicate task ID: {task_id}")
        if owner not in OWNERSHIP or not paths or any(
            not safe_path(path) or not any(within(path, scope) for scope in OWNERSHIP[owner]) for path in paths
        ):
            raise ValueError(f"Invalid ownership boundaries for {task_id}")
        if any(not safe_path(path) or path.endswith("/") for path in task["inputs"]):
            raise ValueError(f"Invalid input file for {task_id}")
        if any(gate not in GATES for gate in task.get("requires_gates", [])):
            raise ValueError(f"Invalid gate prerequisite for {task_id}")
        if not task["checks"] or any(check not in CHECKS for check in task["checks"]):
            raise ValueError(f"Unknown or missing verification for {task_id}")
        if (
            task["effort"] not in TIERS or not task["providers"]
            or any(provider not in PROVIDERS for provider in task["providers"])
            or not 15 <= task["timeout"] <= 1800
            or not 1 <= task["max_attempts"] <= 3
            or not isinstance(task["priority"], int)
        ):
            raise ValueError(f"Invalid run limits for {task_id}")
        if any(not isinstance(task[key], str) or not task[key].strip() for key in
               ("objective", "context", "procedure", "outputs", "acceptance")):
            raise ValueError(f"Missing prompt content for {task_id}")
        tasks[task_id] = task

    def visit(task_id, ancestors):
        if task_id not in tasks:
            raise ValueError(f"Unknown dependency: {task_id}")
        if task_id in ancestors:
            raise ValueError(f"Circular dependency: {task_id}")
        for dependency in tasks[task_id]["dependencies"]:
            visit(dependency, ancestors | {task_id})

    for task_id in tasks:
        visit(task_id, set())
    return tasks


def shell_rule():
    from . import policy  # Imported here because policy needs this module's ROOT.
    commands = policy.worker_commands()
    if not commands:
        return "Shell commands are not available and are denied."
    return "Shell commands are denied except these exact read-only commands: " + "; ".join(commands) + "."


def generate_prompt(task, provider=None, model=None, effort=None, previous=None, correction=None):
    context = task["context"]
    if previous:
        context += f"\nPrevious attempt evidence: {previous}"
    sections = [
        ("TASK ID", task["id"]),
        ("OBJECTIVE", task["objective"]),
        ("ASSIGNED AGENT", provider or ", ".join(task["providers"])),
        ("SELECTED MODEL", model or "Pending signed-in CLI catalog verification"),
        ("REASONING EFFORT", effort or task["effort"]),
        ("RELEVANT PROJECT CONTEXT", context),
        *([("CORRECTION INSTRUCTIONS", correction)] if correction else []),
        ("DEPENDENCIES", ", ".join(task["dependencies"]) or "None"),
        ("INPUT FILES", "\n".join(f"- {path}" for path in task["inputs"])),
        ("PERMITTED FILES", "\n".join(f"- {path}" for path in task["paths"])),
        ("PROCEDURE", "Read AGENTS.md and docs/contracts.md before editing.\n" + task["procedure"]),
        ("CONSTRAINTS", shell_rule() + " Use file read, search and edit tools for all other work. "
         "The controller handles Git and tests. "
         "Work only in the assigned worktree and permitted paths. Do not spawn agents, "
         "install dependencies, use paid services, publish, modify Git history or use destructive commands. "
         "Keep camera data on-device. Do not claim tests, camera measurements or human acceptance without evidence."),
        ("REQUIRED OUTPUTS", task["outputs"]),
        ("ACCEPTANCE CRITERIA", task["acceptance"]),
        ("REQUIRED TESTS", "\n".join(f"- {check} (run by the controller)" for check in task["checks"])),
        ("HANDOFF INSTRUCTIONS", "Leave edits unstaged in the assigned worktree. Summarize changed files, "
         "observed checks, and any blocker or remaining validation."),
    ]
    return "\n\n".join(f"## {name}\n{body}" for name, body in sections) + "\n"
