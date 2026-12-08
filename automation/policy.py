"""Project-scoped permission policy, translated into each agent's own permission settings.

The policy is data in automation/permissions.json. This module validates it and refuses to load a policy that would widen
what a worker can do beyond exact, read-only, project-local commands.
"""

import json
import re
from functools import lru_cache
from pathlib import Path

from .config import ROOT

POLICY = "automation/permissions.json"
# Exact commands only. A command must match one of these shapes and must not contain a shell operator.
ALLOWED_SHAPES = (
    re.compile(r"git (?:status --short(?: --untracked-files=all)?|diff --stat|diff --name-only|log --oneline -\d{1,3}|"
               r"show --stat HEAD)\Z"),
    re.compile(r"python tools/validate_assets\.py --manifest assets/manifest\.json --root \.\Z"),
)
FORBIDDEN = re.compile(
    r"[;&|`$<>*?~\\]|\.\.|\brm\b|\bdel\b|\brmdir\b|\bformat\b|\bcurl\b|\bwget\b|\biwr\b|invoke-|\bssh\b|\bscp\b|"
    r"\bpush\b|\breset\b|\bclean\b|\brebase\b|\bcommit\b|\bcheckout\b|\binstall\b|\bpublish\b|\bdeploy\b|vercel|"
    r"\.env|\.ssh|\.aws|credential|password|secret|token|colab\s+pay", re.I)
REQUIRED_DENIALS = ("credential", "destructive", "purchases", "deployment", "security-control", "prohibited models",
                    "outside the project")
STATUSES = {"authorized", "blocked"}


def validate(document):
    if not isinstance(document, dict) or document.get("version") != 1:
        raise ValueError("Unsupported permission policy")
    commands = document.get("worker_commands")
    if not isinstance(commands, list):
        raise ValueError("Permission policy needs a worker_commands list")
    for command in commands:
        if not isinstance(command, str) or FORBIDDEN.search(command) or not any(s.fullmatch(command) for s in ALLOWED_SHAPES):
            raise ValueError(f"Command is not safe to pre-authorize: {command!r}")
    deny = " | ".join(map(str, document.get("deny", []))).lower()
    for needle in REQUIRED_DENIALS:
        if needle not in deny:
            raise ValueError(f"Permission policy must keep the {needle} restriction")
    for entry in document.get("operations", []) + document.get("blockers", []):
        if entry.get("status") not in STATUSES:
            raise ValueError("Every operation needs an authorized or blocked status")
    if any(entry.get("status") != "blocked" for entry in document.get("blockers", [])):
        raise ValueError("Blockers must stay blocked until a human changes the policy")
    return document


def load(root=ROOT):
    return validate(json.loads((Path(root) / POLICY).read_text(encoding="utf-8")))


@lru_cache(maxsize=1)
def worker_commands():
    """Approved exact commands. An invalid or missing policy grants nothing."""
    try:
        return tuple(load()["worker_commands"])
    except (OSError, ValueError):
        return ()


def claude_rules(commands):
    return [f"Bash({command})" for command in commands]


def agy_rules(commands):
    return [f"command(regex:^{re.escape(command)}$)" for command in commands]
