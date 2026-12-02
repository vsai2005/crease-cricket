"""Bounded scheduling, isolated verification, and serialized integration."""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from threading import Lock

from . import adapters, processes, quota, recovery
from .config import GATES, PROVIDERS, ROOT, RUNS, generate_prompt, load_tasks, safe_path, within
from .state import State, exclusive

QUOTA = re.compile(r"rate.limit|usage.limit|hit your usage limit|usage_limit_exceeded|quota.exceeded|too many requests|insufficient.quota|status.?429", re.I)
RESET = re.compile(r"retry.after.{0,10}?(\d{1,6})\b", re.I)
DENIAL = re.compile(r"rejected: blocked by policy|auto-denied|permission check failed|permission was denied", re.I)
RESUMABLE = {"interrupted", "paused", "stopped", "held", "timeout"}
ROUTING_PREFERENCE = ("antigravity", "claude", "codex")
MAX_INTEGRATION_ATTEMPTS = 3
REVIEW_MARKER ="automation/evidence/playable-review.md"


class Controller:
    def __init__(self, root=ROOT, runs=None):
        self.root = root
        self.runs = runs or (RUNS if root == ROOT else root / "automation" / "runs")
        self.state = State(self.runs)
        self.specs = load_tasks(root)
        self.state.register(self.specs)
        self.lock = self.runs / "worker.lock"
        self.verification_lock = Lock()

    def probe(self):
        with ThreadPoolExecutor(max_workers=3) as pool:
            records = pool.map(lambda provider: adapters.discover(provider, self.runs), PROVIDERS)
            for record in records:
                self.state.save_provider(record)
                if record["provider"] == "codex":
                    reset = adapters.codex_limit_reset()
                    if reset:
                        self.state.cooldown("codex", reset)
                for window in record.get("quota") or []:
                    if window["pool"] == "Gemini Models" and window["remaining"] == 0 and window["reset"]:
                        self.state.cooldown(record["provider"], window["reset"])
        return self.state.providers()

    def git(self, directory, *args, check=True, stdin=None, binary=False):
        program = adapters.executable("git")
        if not program:
            raise RuntimeError("Git is missing")
        command = [program, "-c", f"core.hooksPath={self.runs / 'absent-hooks'}", "-C", str(directory), *args]
        if binary or isinstance(stdin, bytes):
            # Patches must cross the pipe byte-for-byte; Windows text mode would rewrite line endings.
            result = subprocess.run(command, capture_output=True, timeout=30, env=adapters.environment(),
                                    input=stdin, check=False)
            if check and result.returncode:
                text = (result.stderr or result.stdout).decode("utf-8", "replace").strip()
                raise RuntimeError(text or f"Git failed ({result.returncode})")
            return result
        result = subprocess.run(command, capture_output=True, timeout=30, env=adapters.environment(),
                                encoding="utf-8", errors="replace", input=stdin, check=False)
        if check and result.returncode:
            raise RuntimeError(result.stderr.strip() or result.stdout.strip() or f"Git failed ({result.returncode})")
        return result

    def head(self, directory=None):
        result = self.git(directory or self.root, "rev-parse", "--verify", "HEAD", check=False)
        return result.stdout.strip() if result.returncode == 0 else None

    def recover(self):
        for row in self.state.rows("SELECT * FROM tasks WHERE state='running'"):
            attempts = self.state.rows("SELECT * FROM attempts WHERE task=? ORDER BY number DESC LIMIT 1", (row["id"],))
            if not attempts:
                self.state.task_update(row["id"], "retry", "Recovered interrupted bookkeeping")
                continue
            attempt = attempts[0]
            pid = attempt["pid"]
            if attempt["identity"] and processes.process_identity(pid) == attempt["identity"]:
                processes.terminate_group(pid)
            log = Path(attempt["log"])
            session = adapters.session_from_log(attempt["provider"], log) if log.is_file() else None
            if attempt["status"] == "running":
                self.state.end_attempt(attempt["id"], "interrupted", "Controller restarted", session=session)
            spec = json.loads(row["spec"])
            status = ("held" if self.state.held(row["id"]) else "retry") if row["attempts"] < spec["max_attempts"] else "failed"
            self.state.task_update(row["id"], status, "Recovered after controller interruption", retry_at=time.time())
        for row in self.state.rows("SELECT * FROM tasks WHERE state='integrating'"):
            current = self.head()
            merged = current and self.git(self.root, "merge-base", "--is-ancestor", row["candidate"], current,
                                          check=False).returncode == 0
            self.state.task_update(row["id"], "complete" if merged else "review",
                                   "Recovered integration state after restart")

    def prompt(self, task_id):
        row = self.state.task(task_id)
        attempts = self.state.rows("SELECT prompt FROM attempts WHERE task=? ORDER BY number DESC LIMIT 1", (task_id,))
        if attempts:
            return attempts[0]["prompt"]
        spec = json.loads(row["spec"])
        choice = self.route(spec, self.state.providers(), [])
        return generate_prompt(spec, choice[0]["provider"], choice[1]) if choice else generate_prompt(spec)

    def route(self, spec, records, attempts, recovery=False):
        now = time.time()
        # Prefer another provider after a hard failure. The same provider may resume an interrupted session.
        last = attempts[0] if attempts else None
        # Antigravity has the most spare subscription allowance, so it leads; Codex stays last while quota-limited.
        order = [name for name in ROUTING_PREFERENCE if name in spec["providers"]]
        if recovery and "claude" in order:
            # Complex recovery work goes to Claude first. Allowance rules below still apply.
            order.remove("claude")
            order.insert(0, "claude")
        elif last and last["provider"] in order and last["status"] not in RESUMABLE:
            order.remove(last["provider"])
            order.append(last["provider"])
        elif last and last["provider"] in order and last["session"]:
            order.remove(last["provider"])
            order.insert(0, last["provider"])
        recent = self.state.rows("SELECT provider,started FROM attempts WHERE started > ?", (now - quota.UNKNOWN_WINDOW_SECONDS,))
        for provider in quota.rank(records, order, recent, now, keep_order=recovery):
            record = records.get(provider, {})
            model = adapters.select_model(record, spec["effort"])
            if model:
                return record, model
        return None

    def probe_due(self, providers):
        """Refresh provider data when it is stale, or when an excluded provider's allowance may have reset."""
        now = time.time()
        for provider in PROVIDERS:
            record = providers.get(provider, {})
            if now - record.get("checked", 0) > 15 * 60:
                return True
            verdict = quota.assess(record, now)
            if not verdict["sufficient"] and (verdict.get("resume_at") or 0) and verdict["resume_at"] <= now:
                return True
        return False

    def worktree(self, row, spec):
        attempts = row["attempts"]
        existing = Path(row["worktree"]) if row["worktree"] else None
        if existing and existing.is_dir() and self.head(existing) == row["base"]:
            directory, base = existing, row["base"]
        else:
            base = self.head()
            if base is None:
                raise RuntimeError("A committed baseline is required before a worker can launch")
            directory = self.runs / "worktrees" / f"{row['id']}-{attempts + 1}-{time.time_ns()}"
            directory.parent.mkdir(exist_ok=True)
            self.git(self.root, "worktree", "add", "--detach", str(directory), base)
        missing = [path for path in spec["inputs"] if not (directory / path).is_file()]
        if missing:
            raise RuntimeError("Committed baseline lacks task inputs: " + ", ".join(missing))
        for path in spec["paths"]:
            destination = directory / path
            parent = destination if path.endswith("/") else destination.parent
            if not parent.resolve().is_relative_to(directory.resolve()):
                raise RuntimeError("Permitted output parent escapes the task worktree")
            parent.mkdir(parents=True, exist_ok=True)
        if directory != existing:
            self.state.task_update(row["id"], row["state"], "Prepared isolated worktree", worktree=str(directory), base=base)
        return directory, base

    def run(self, max_tasks=1):
        with exclusive(self.lock):
            self.recover()
            if self.state.mode() != "running" or not self.state.eligible():
                return 0
            if self.state.setting("network") == "down":
                return 0  # The recovery supervisor holds agent dispatch until connectivity and sign-in are rechecked.
            providers = self.state.providers()
            if self.probe_due(providers):
                providers = self.probe()
            limit = min(max_tasks, processes.worker_limit(processes.memory_status()))
            jobs = []
            active_paths = []
            busy_providers = set()
            gate_states = {gate["id"]: gate["state"] for gate in self.state.rows("SELECT id,state FROM gates")}
            for row in self.state.eligible():
                if self.state.mode() != "running" or len(jobs) >= limit:
                    break
                spec = json.loads(row["spec"])
                waiting = [gate for gate in spec.get("requires_gates", []) if gate_states.get(gate) != "passed"]
                if waiting:
                    self.state.task_update(row["id"], "blocked", "Gate prerequisite: " + ", ".join(waiting),
                                           retry_at=time.time() + 60)
                    continue
                if any(within(path, active) or within(active, path) for path in spec["paths"] for active in active_paths):
                    continue
                attempts = self.state.rows("SELECT * FROM attempts WHERE task=? ORDER BY number DESC", (row["id"],))
                recovery = bool(self.state.setting(f"correction:{row['id']}"))
                choice = self.route(spec, providers, attempts, recovery)
                if not choice:
                    available = [providers.get(provider, {}).get("cooldown", 0) for provider in spec["providers"]]
                    upcoming = [until for until in available if until > time.time()]
                    self.state.task_update(row["id"], "blocked", "Awaiting a verified CLI/model or provider quota",
                                           retry_at=min([time.time() + 60, *upcoming]))
                    continue
                choice = self.route(spec, {key: value for key, value in providers.items() if key not in busy_providers},
                                    attempts, recovery)
                if not choice:
                    continue
                try:
                    worktree, base = self.worktree(row, spec)
                except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
                    self.state.task_update(row["id"], "blocked", str(error), retry_at=time.time() + 30)
                    continue
                jobs.append((row, spec, attempts, *choice, worktree, base))
                active_paths.extend(spec["paths"])
                busy_providers.add(choice[0]["provider"])
            with ThreadPoolExecutor(max_workers=limit) as pool:
                results = [pool.submit(self.attempt, *job) for job in jobs]
                return sum(result.result() for result in results)

    def attempt(self, row, spec, attempts, record, model, worktree, base):
        provider = record["provider"]
        number = row["attempts"] + 1
        logfile = self.runs / f"{row['id']}-{number}.log"
        last = attempts[0] if attempts else None
        matching = next((past for past in attempts if past["provider"] == provider and past["model"] == model), None)
        can_resume = matching and (matching["status"] in RESUMABLE | {"permission-blocked"}
                                   or (matching["detail"] or "").startswith("No task outputs were written"))
        session = matching["session"] if can_resume and row["worktree"] == str(worktree) else None
        previous = None
        if last:
            previous = f"Attempt {last['number']}: {last['detail'] or last['status']}. Inspect existing edits before continuing."
        correction = self.state.setting(f"correction:{row['id']}") or None
        prompt = generate_prompt(spec, provider, model, adapters.effective_effort(provider, spec["effort"]),
                                 previous=previous, correction=correction)
        effort = adapters.effective_effort(provider, spec["effort"])
        attempt = self.state.start_attempt(row, provider, model, effort, prompt, logfile)
        if attempt is None:
            return 0

        def cancellation():
            mode = self.state.mode()
            if mode != "running":
                return f"Queue {mode}"
            return "Task held" if self.state.held(row["id"]) else None

        code = reason = None
        with logfile.open("wb") as stream:
            stream.write(f"Task {row['id']} · attempt {number} · {provider}/{model}\n".encode())
        try:
            if cancellation():
                code, reason = None, cancellation()
            else:
                self.discard_check_side_effects(worktree, base, spec)
                argv, stdin = adapters.invocation(
                    record, model, effort, session, prompt, spec["timeout"], worktree, spec["paths"]
                )
                with processes.ManagedProcess(argv, worktree, logfile, stdin=stdin) as child:
                    self.state.process(attempt, child.pid, processes.process_identity(child.pid))
                    code, reason = child.wait(spec["timeout"], cancellation)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            reason = str(error)
        session = adapters.session_from_log(provider, logfile) or session
        if reason in {"Queue paused", "Queue stopped", "Task held"}:
            status = reason.split()[1]
            self.fail(row, spec, attempt, status, reason, code, session, 0)
            return 1
        output = read_tail(logfile)
        if adapters.permission_denied(output, DENIAL) and (code != 0 or not self.produced_output(worktree, base, spec)):
            # A denied probe is tolerated only when the worker still produced owned output.
            self.state.control("paused", "automatic")
            self.fail(row, spec, attempt, "permission-blocked", "Official CLI denied a requested operation; queue paused",
                      code, session)
            return 1
        limited = QUOTA.search(output) if code != 0 or "usage_limit_exceeded" in output or "hit your usage limit" in output else None
        if code != 0 or limited:
            rate_limit = limited
            if rate_limit:
                earliest = RESET.search(output)
                dated = adapters.parse_limit_reset(output)
                if dated and dated > time.time():
                    until = dated
                else:
                    until = time.time() + (min(86400, max(60, int(earliest[1]))) if earliest else 15 * 60)
                self.state.cooldown(provider, until)
            status = "quota-limited" if rate_limit else ("timeout" if reason == "Timed out" else "failed")
            detail = reason or (f"{provider} quota/rate limit" if rate_limit else f"Agent process exited with {code}")
            self.fail(row, spec, attempt, status, detail, code, session)
            return 1
        try:
            changed = self.initial_candidate(worktree, base, spec)
            with self.verification_lock:
                passed = self.verify_checks(spec["checks"], worktree, logfile, cancellation)
            self.discard_check_side_effects(worktree, base, spec)
            changed = self.settle_candidate(spec, changed, self.validate(worktree, base, spec, include_ignored=False))
            interrupted = cancellation()
            if interrupted:
                self.fail(row, spec, attempt, interrupted.split()[1], interrupted, code, session, 0)
                return 1
            if not passed:
                self.state.control("paused", "automatic")
                self.fail(row, spec, attempt, "verification-failed", "Verification failed; queue paused", code, session)
                return 1
            self.git(worktree, "add", "--", *changed)
            self.git(worktree, "commit", "-m", f"Automation: {row['id']}")
            candidate = self.head(worktree)
            self.state.end_attempt(attempt, "verified", "Owned changes passed the required checks", code, session)
            self.state.task_update(row["id"], "review", "Verified candidate ready for serialized integration",
                                   candidate=candidate)
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
            self.state.control("paused", "automatic")
            self.fail(row, spec, attempt, "verification-failed", f"{error}; queue paused", code, session)
        return 1

    def discard_check_side_effects(self, worktree, base, spec):
        """Revert files that verification tools rewrote outside the task's paths, such as e2e screenshots.

        The worker's own output was validated before the checks ran, so only check side effects remain here."""
        tracked = self.git(worktree, "diff", "--no-ext-diff", "--name-only", "-z", "--no-renames", base).stdout
        untracked = self.git(worktree, "ls-files", "--others", "-z").stdout
        for name in filter(None, tracked.split("\0")):
            if safe_path(name) and not any(within(name, scope) for scope in spec["paths"]):
                self.git(worktree, "checkout", base, "--", name)
        for name in filter(None, untracked.split("\0")):
            path = worktree / name
            owned = any(within(name, scope) for scope in spec["paths"])
            if safe_path(name) and not name.startswith("node_modules/") and not owned \
                    and path.is_file() and not path.is_symlink():
                path.unlink()

    def initial_candidate(self, worktree, base, spec):
        """Return the committable file set before verification.

        The first scan includes ignored files, so a worker cannot hide out-of-scope output behind .gitignore.
        Ignored files such as __pycache__ are never committed. The returned set therefore excludes them, so it can be
        compared with the set after verification, which also excludes them."""
        self.validate(worktree, base, spec)
        return self.validate(worktree, base, spec, include_ignored=False)

    def settle_candidate(self, spec, before, after):
        """Compare the file set before and after verification.

        Normally verification must not change it. The Blender build is the exception: it generates textures, models
        and manifest updates inside the task's own paths. For those tasks the set may grow, never shrink, and
        validate() has already enforced ownership on every file in `after`."""
        if after == before:
            return before
        if "assets-build" in spec["checks"] and set(before) <= set(after):
            return after
        raise RuntimeError("Verification changed the candidate file set")

    def produced_output(self, worktree, base, spec):
        try:
            return bool(self.validate(worktree, base, spec))
        except RuntimeError:
            return False

    def fail(self, row, spec, attempt, status, detail, code, session, delay=10):
        self.state.end_attempt(attempt, status, detail, code, session)
        task_state = "retry" if row["attempts"] + 1 < spec["max_attempts"] else "failed"
        if task_state == "retry" and self.state.held(row["id"]):
            task_state = "held"
        self.state.task_update(row["id"], task_state, detail, retry_at=time.time() + delay)

    def validate(self, worktree, base, spec, *, include_ignored=True):
        if self.head(worktree) != base:
            raise RuntimeError("Worker changed Git history")
        if self.git(worktree, "diff", "--cached", "--quiet", check=False).returncode:
            raise RuntimeError("Worker staged files outside the handoff contract")
        diff = self.git(worktree, "diff", "--no-ext-diff", "--name-only", "-z", "--no-renames", base).stdout
        args = ["ls-files", "--others", "-z"]
        if not include_ignored:
            args.append("--exclude-standard")
        added = self.git(worktree, *args).stdout
        changed = sorted(set(filter(None, diff.split("\0") + added.split("\0"))))
        if not changed:
            raise RuntimeError("No task outputs were written")
        for name in changed:
            path = worktree / name
            if (not safe_path(name) or not any(within(name, scope) for scope in spec["paths"])
                or not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(worktree.resolve())):
                raise RuntimeError(f"Output violates task ownership or file constraints: {name}")
        return changed

    def npm(self, *args):
        program = adapters.executable("npm")
        if not program:
            raise RuntimeError("npm is missing")
        return adapters.cli_argv(program, *args)

    def check(self, check, cwd, logfile, cancelled):
        if check in {"smoke", "smoke-agy", "review"}:
            return self.local_check(check, cwd, logfile)
        if check == "assets-build":
            return self.assets_build(cwd, logfile, cancelled)
        if check == "foundation":
            if not (cwd / "docs" / "contracts.md").is_file() or not (cwd / "tools" / "validate_assets.py").is_file():
                with logfile.open("ab") as output:
                    output.write(b"Integration contracts or asset validator are missing\n")
                return False
            provided = self.provide_ignored_originals(cwd)
            argv = [sys.executable, "tools/validate_assets.py", "--manifest", "assets/manifest.json", "--root", str(cwd)]
        else:
            provided = None
            argv = self.verification_command(check)
        environment = {"CRICKET_E2E_MANAGED": "1"} if check == "e2e" else None
        try:
            with processes.ManagedProcess(argv, cwd, logfile, extra_env=environment) as child:
                code, reason = child.wait(180, cancelled)
        finally:
            if provided:
                shutil.rmtree(provided, ignore_errors=True)
        if reason:
            with logfile.open("ab") as output:
                output.write(f"{reason}\n".encode())
        return code == 0

    def blender(self):
        configured = os.environ.get("CRICKET_BLENDER")
        found = [configured] if configured else sorted(Path("C:/Program Files/Blender Foundation").glob("Blender */blender.exe"))
        return next((str(path) for path in map(Path, found) if path.is_file()), None) or shutil.which("blender")

    def assets_build(self, cwd, logfile, cancelled):
        """Run the task-owned Blender entrypoint headless, then validate every manifest entry byte-for-byte."""
        entry = cwd / "tools" / "cricket" / "build_all.py"
        program = self.blender()
        note = None if program and entry.is_file() else "Blender or tools/cricket/build_all.py is missing"
        provided = None
        passing = False
        if not note:
            provided = self.provide_ignored_originals(cwd)
            try:
                argv = [program, "--background", "--factory-startup", "--python", str(entry)]
                with processes.ManagedProcess(argv, cwd, logfile) as child:
                    code, reason = child.wait(900, cancelled)
                passing = code == 0 and not reason
                if passing:
                    argv = [sys.executable, "tools/validate_assets.py", "--manifest", "assets/manifest.json", "--root", str(cwd)]
                    with processes.ManagedProcess(argv, cwd, logfile) as child:
                        code, reason = child.wait(180, cancelled)
                    passing = code == 0 and not reason
                note = None if passing else (reason or "Blender build or asset validation failed")
            finally:
                if provided:
                    shutil.rmtree(provided, ignore_errors=True)
        if note:
            with logfile.open("ab") as output:
                output.write((note + "\n").encode())
        return passing

    def provide_ignored_originals(self, cwd):
        """Git worktrees omit ignored source files; validation needs the same originals as the main checkout."""
        source, target = self.root / "assets" / "originals", cwd / "assets" / "originals"
        if cwd.resolve() != self.root.resolve() and source.is_dir() and not target.exists():
            shutil.copytree(source, target, symlinks=False)
            return target
        return None

    def verification_command(self, check):
        commands = {
            "lint": ("run", "lint"), "build": ("run", "build"), "unit": ("test",), "e2e": ("run", "test:e2e"),
            "gameplay": ("test", "--", "tests/cricket.test.ts"), "assets-test": ("test", "--", "tests/assets.test.ts"), "motion": ("test", "--", "tests/motion.test.ts"),
        }
        return [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_automation.py"] \
            if check == "automation" else self.npm(*commands[check])

    def local_check(self, check, cwd, logfile):
        if check in {"smoke", "smoke-agy"}:
            path = cwd / "automation" / "evidence" / ("cli-smoke.txt" if check == "smoke" else "agy-smoke.txt")
            passing = path.is_file() and path.read_text(encoding="utf-8") == "Official CLI worktree smoke completed.\n"
            note = "Exact CLI smoke output matched" if passing else "CLI smoke output is missing or incorrect"
        elif check == "review":
            path = cwd / REVIEW_MARKER
            passing = path.is_file() and all(heading in path.read_text(encoding="utf-8") for heading in
                                             ("## Checked", "## Findings", "## Remaining"))
            note = "Reviewer report format checked; claims require review" if passing else "Reviewer report format is incomplete"
        with logfile.open("ab") as output:
            output.write((note + "\n").encode())
        return passing

    def verify_checks(self, checks, cwd, logfile, cancelled):
        needs_node = any(check in {"lint", "build", "unit", "e2e", "gameplay", "motion", "assets-test"} for check in checks)
        modules = cwd / "node_modules"
        linked = False
        if needs_node and not modules.is_dir() and (self.root / "node_modules").is_dir():
            if os.name == "nt":
                # Windows directory junctions need no elevation. All argument values are controlled paths.
                if any(char in str(modules) + str(self.root) for char in '&|<>^%!"'):
                    raise RuntimeError("Unsupported path for local dependency junction")
                result = subprocess.run(
                    f'cmd.exe /d /c mklink /J "{modules}" "{self.root / "node_modules"}"',
                    cwd=cwd, capture_output=True, timeout=10, check=False,
                )
                if result.returncode:
                    raise RuntimeError("Could not create the local dependency junction")
            else:
                modules.symlink_to(self.root / "node_modules", target_is_directory=True)
            linked = True
        try:
            for check in checks:
                with logfile.open("ab") as output:
                    output.write(f"\nVerification: {check}\n".encode())
                if cancelled() or not self.check(check, cwd, logfile, cancelled):
                    return False
            return True
        finally:
            if linked:
                if os.name == "nt":
                    modules.rmdir()
                else:
                    modules.unlink()

    def verify_gate(self, gate):
        if gate not in GATES or not GATES[gate]:
            raise ValueError("This gate requires human evidence or is deferred")
        logfile = self.runs / f"gate-{gate}-{time.time_ns()}.log"
        initial = self.state.mode()
        with exclusive(self.lock):
            self.recover()
            try:
                checkout = self.head() or "uncommitted repository"
                working = self.git(self.root, "status", "--short", check=False).stdout.strip()
                logfile.write_text(f"Checkout: {checkout}\n"
                                   f"Working tree: {working or 'clean'}\n", encoding="utf-8")
                completed = self.verify_checks(
                    GATES[gate], self.root, logfile,
                    lambda: "Emergency stop" if self.state.mode() == "stopped" and initial != "stopped" else None,
                )
                if completed and gate == "1":
                    source = self.root / "dist"
                    if not (source / "index.html").is_file():
                        raise RuntimeError("Build passed without producing a playable dist/index.html")
                    if any(path.is_symlink() for path in source.rglob("*")):
                        raise RuntimeError("Verified build contains a symlink")
                    destination = self.runs / f"verified-build-{time.time_ns()}"
                    shutil.copytree(source, destination)
                    self.state.save_setting("verified_build", str(destination))
            except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
                with logfile.open("a", encoding="utf-8") as output:
                    output.write(str(error) + "\n")
                completed = False
            status = "partial" if completed and gate == "0" else ("passed" if completed else "failed")
            detail = {
                "partial": "Asset file integrity and structure passed; browser import and real camera evidence remain open",
                "passed": "Automated checks passed on the observed checkout",
                "failed": "A required check failed; inspect the recorded log",
            }[status]
            self.state.gate(gate, status, detail, logfile)
            if not completed and self.state.mode() != "stopped":
                self.state.control("paused", "automatic")
        return completed

    def record_live_gate(self, evidence):
        """Record an explicitly supplied observation from a person who played the real webcam over."""
        document = json.loads(evidence.read_text(encoding="utf-8"))
        if not isinstance(document, dict) or any(
            not isinstance(document.get(key), str) or not document[key].strip()
            for key in ("observer", "observed_at", "device", "swing_and_timing_notes", "tracking_recovery_notes", "camera_exit_notes")
        ) or document.get("real_camera") is not True or document.get("completed_balls") != 6:
            raise ValueError("Supply a human observer, timestamp, device, a real-camera six-ball over, "
                             "and observed swing, recovery and track cleanup evidence")
        observed = datetime.fromisoformat(document["observed_at"])
        if observed.tzinfo is None or observed.timestamp() > time.time():
            raise ValueError("Human validation timestamp must include a timezone and be in the past")
        with exclusive(self.lock):
            logfile = self.runs / f"human-gate-2-{time.time_ns()}.log"
            logfile.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            self.state.gate("2", "passed", f"Recorded live observation from {document['observer']}", logfile)

    def integrate(self, task_id):
        with exclusive(self.lock):
            self.recover()
            row = self.state.task(task_id)
            if row["state"] != "review" or not row["candidate"]:
                raise ValueError("Only a verified candidate can be integrated")
            if self.state.mode() == "stopped":
                raise ValueError("Resume the queue after emergency stop before integrating")
            if self.git(self.root, "status", "--porcelain", "-uno").stdout.strip():
                raise ValueError("Integration requires a clean tracked checkout; worktree retained")
            base = self.head()
            candidate = row["candidate"]
            if self.state.integration_attempts(task_id, candidate) >= MAX_INTEGRATION_ATTEMPTS:
                self.state.task_update(task_id, "conflict", "Integration retry limit reached; candidate preserved")
                raise ValueError("Integration retry limit reached; resolve the conflict and release it")
            if base != row["base"]:
                try:
                    candidate = self.recheck_candidate(row, base)
                except (RuntimeError, ValueError) as error:
                    self.integration_deferred(row, base, error)
                    raise
            if self.head() != base or self.git(self.root, "status", "--porcelain", "-uno").stdout.strip():
                raise ValueError("Checkout changed during integration verification; candidate retained")
            if self.state.mode() == "stopped":
                raise ValueError("Emergency stop interrupted integration")
            self.state.task_update(task_id, "integrating", "Applying immutable verified candidate", candidate=candidate, base=base)
            try:
                self.git(self.root, "merge", "--ff-only", candidate)
            except (RuntimeError, OSError, subprocess.TimeoutExpired):
                self.state.task_update(task_id, "review", "Integration failed; worktree retained")
                raise
            self.state.task_update(task_id, "complete", f"Integrated {candidate}")

    def recheck_candidate(self, row, base):
        if not base:
            raise ValueError("Integration requires a committed base")
        directory = self.runs / "worktrees" / f"integration-{row['id']}-{time.time_ns()}"
        self.git(self.root, "worktree", "add", "--detach", str(directory), base)
        try:
            return self.rebase_and_verify(row, base, directory)
        except BaseException:
            # A failed attempt must not leave a conflicted checkout behind; the candidate itself is preserved by ref.
            self.git(self.root, "worktree", "remove", "--force", str(directory), check=False)
            raise

    def integration_deferred(self, row, base, error):
        """Keep a conflicting candidate reachable and stop retrying it once the bounded budget is spent."""
        candidate = row["candidate"]
        ref = f"refs/automation/preserved/{row['id']}/{candidate[:12]}"
        self.git(self.root, "update-ref", ref, candidate)
        count = self.state.integration_failed(row["id"], candidate, base, ref, str(error))
        if count >= MAX_INTEGRATION_ATTEMPTS:
            self.state.task_update(row["id"], "conflict",
                                   f"Integration failed {count} times; candidate preserved at {ref}", retry_at=0)
        else:
            self.state.task_update(row["id"], "review", f"Integration attempt {count}/{MAX_INTEGRATION_ATTEMPTS} failed; "
                                   "backing off", retry_at=time.time() + 60 * 2 ** (count - 1))

    def rebase_and_verify(self, row, base, directory):
        patch = self.git(self.root, "diff", "--no-ext-diff", "--binary", row["base"], row["candidate"], binary=True).stdout
        # Three-way application reconciles non-overlapping edits to files that moved on the base; true overlaps still fail.
        applied = self.git(directory, "apply", "--3way", "--whitespace=nowarn", "-", stdin=patch, check=False)
        if applied.returncode:
            text = (applied.stderr or applied.stdout).decode("utf-8", "replace").strip()
            raise RuntimeError(f"Candidate conflicts with the current base: {text[:300]}")
        self.git(directory, "reset", "--quiet")
        spec = json.loads(row["spec"])
        changed = self.validate(directory, base, spec)
        logfile = self.runs / f"integration-{row['id']}-{time.time_ns()}.log"
        cancelled = lambda: "Emergency stop" if self.state.mode() == "stopped" else None
        if not self.verify_checks(spec["checks"], directory, logfile, cancelled):
            if not cancelled():
                self.state.control("paused", "automatic")
            raise RuntimeError(f"Integration verification failed; evidence retained at {logfile}")
        self.discard_check_side_effects(directory, base, spec)
        if cancelled():
            raise RuntimeError("Integration verification was interrupted")
        changed = self.settle_candidate(spec, changed, self.validate(directory, base, spec, include_ignored=False))
        self.git(directory, "add", "--", *changed)
        self.git(directory, "commit", "-m", f"Automation: {row['id']}")
        return self.head(directory)

    def snapshot(self):
        tasks = self.state.rows(
            "SELECT id,spec,priority,state,attempts,updated,retry_at,detail,candidate FROM tasks ORDER BY priority DESC,id"
        )
        for task in tasks:
            task["spec"] = json.loads(task["spec"])
        return {
            "mode": self.state.mode(), "tasks": tasks, "providers": self.state.providers(),
            "gates": self.state.rows("SELECT * FROM gates ORDER BY id"),
            "attempts": self.state.rows(
                "SELECT id, task, number, provider, model, effort, started, finished, status, detail, exit_code, session "
                "FROM attempts ORDER BY id DESC LIMIT 100"
            ),
            "events": self.state.rows("SELECT time,message FROM events ORDER BY id DESC LIMIT 40"),
            "supervision": recovery.overview(self),
        }

    def log(self, attempt_id):
        row = self.state.rows("SELECT log FROM attempts WHERE id=?", (attempt_id,))
        if not row:
            raise ValueError("Unknown attempt")
        return self.saved_log(row[0]["log"])

    def saved_log(self, filename):
        path = Path(filename)
        if not path.is_file() or not path.resolve().is_relative_to(self.runs.resolve()):
            return "The recorded log is not available"
        return read_tail(path)


def read_tail(path, maximum=128_000):
    with path.open("rb") as stream:
        stream.seek(0, os.SEEK_END)
        stream.seek(max(0, stream.tell() - maximum))
        return stream.read(maximum).decode("utf-8", "replace")
