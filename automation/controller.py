"""Bounded scheduling, isolated verification, and serialized integration."""

import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import adapters, processes
from .config import GATES, PROVIDERS, ROOT, RUNS, generate_prompt, load_tasks, safe_path, within
from .state import State, exclusive

QUOTA = re.compile(r"rate.limit|usage.limit|quota.exceeded|too many requests|insufficient.quota|status.?429", re.I)
RESET = re.compile(r"retry.after.{0,10}?(\d{1,6})\b", re.I)
REVIEW_MARKER = "automation/evidence/playable-review.md"


class Controller:
    def __init__(self, root=ROOT, runs=None):
        self.root = root
        self.runs = runs or (RUNS if root == ROOT else root / "automation" / "runs")
        self.state = State(self.runs)
        self.specs = load_tasks(root)
        self.state.register(self.specs)
        self.lock = self.runs / "worker.lock"

    def probe(self):
        with ThreadPoolExecutor(max_workers=3) as pool:
            records = pool.map(lambda provider: adapters.discover(provider, self.runs), PROVIDERS)
            for record in records:
                self.state.save_provider(record)
                for quota in record.get("quota") or []:
                    if quota["pool"] == "Gemini Models" and quota["remaining"] == 0 and quota["reset"]:
                        self.state.cooldown(record["provider"], quota["reset"])
        return self.state.providers()

    def git(self, directory, *args, check=True):
        program = adapters.executable("git")
        if not program:
            raise RuntimeError("Git is missing")
        command = [program, "-c", f"core.hooksPath={self.runs / 'absent-hooks'}", "-C", str(directory), *args]
        result = subprocess.run(command, capture_output=True, timeout=30, env=adapters.environment(),
                                encoding="utf-8", errors="replace", check=False)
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
            status = "retry" if row["attempts"] < spec["max_attempts"] else "failed"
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

    def route(self, spec, records, attempts):
        now = time.time()
        # Prefer another provider after a hard failure. The same provider may resume an interrupted session.
        last = attempts[0] if attempts else None
        order = spec["providers"].copy()
        if last and last["provider"] in order and last["status"] not in {"interrupted", "paused"}:
            order.remove(last["provider"])
            order.append(last["provider"])
        elif last and last["provider"] in order and last["session"]:
            order.remove(last["provider"])
            order.insert(0, last["provider"])
        for provider in order:
            record = records.get(provider, {})
            if record.get("cooldown", 0) > now:
                continue
            model = adapters.select_model(record, spec["effort"])
            if model:
                return record, model
        return None

    def worktree(self, row, spec):
        attempts = row["attempts"]
        existing = Path(row["worktree"]) if row["worktree"] else None
        if existing and existing.is_dir() and self.head(existing) == row["base"]:
            return existing, row["base"]
        base = self.head()
        if base is None:
            raise RuntimeError("A committed baseline is required before a worker can launch")
        directory = self.runs / "worktrees" / f"{row['id']}-{attempts + 1}-{time.time_ns()}"
        directory.parent.mkdir(exist_ok=True)
        self.git(self.root, "worktree", "add", "--detach", str(directory), base)
        missing = [path for path in spec["inputs"] if not (directory / path).is_file()]
        if missing:
            raise RuntimeError("Committed baseline lacks task inputs: " + ", ".join(missing))
        self.state.task_update(row["id"], row["state"], "Prepared isolated worktree", worktree=str(directory), base=base)
        return directory, base

    def run(self, max_tasks=1):
        count = 0
        with exclusive(self.lock):
            self.recover()
            if self.state.mode() != "running" or not self.state.eligible():
                return count
            providers = self.state.providers()
            if any(time.time() - providers.get(provider, {}).get("checked", 0) > 15 * 60 for provider in PROVIDERS):
                providers = self.probe()
            for row in self.state.eligible():
                if self.state.mode() != "running" or count >= max_tasks:
                    break
                spec = json.loads(row["spec"])
                gate_states = {gate["id"]: gate["state"] for gate in self.state.rows("SELECT id,state FROM gates")}
                waiting = [gate for gate in spec.get("requires_gates", []) if gate_states.get(gate) != "passed"]
                if waiting:
                    self.state.task_update(row["id"], "blocked", "Gate prerequisite: " + ", ".join(waiting),
                                           retry_at=time.time() + 60)
                    continue
                attempts = self.state.rows("SELECT * FROM attempts WHERE task=? ORDER BY number DESC", (row["id"],))
                choice = self.route(spec, providers, attempts)
                if not choice:
                    available = [providers.get(provider, {}).get("cooldown", 0) for provider in spec["providers"]]
                    upcoming = [until for until in available if until > time.time()]
                    self.state.task_update(row["id"], "blocked", "Awaiting a verified CLI/model or provider quota",
                                           retry_at=min([time.time() + 60, *upcoming]))
                    continue
                try:
                    worktree, base = self.worktree(row, spec)
                except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
                    self.state.task_update(row["id"], "blocked", str(error), retry_at=time.time() + 30)
                    continue
                self.attempt(row, spec, attempts, *choice, worktree, base)
                count += 1
                providers = self.state.providers()
        return count

    def attempt(self, row, spec, attempts, record, model, worktree, base):
        provider = record["provider"]
        number = row["attempts"] + 1
        logfile = self.runs / f"{row['id']}-{number}.log"
        last = attempts[0] if attempts else None
        session = None
        if last and last["provider"] == provider and last["model"] == model and row["worktree"] == str(worktree):
            if last["status"] in {"interrupted", "paused", "stopped", "timeout"}:
                session = last["session"]
        previous = None
        if last:
            previous = f"Attempt {last['number']}: {last['detail'] or last['status']}. Inspect existing edits before continuing."
        prompt = generate_prompt(spec, provider, model, previous=previous)
        attempt = self.state.start_attempt(row, provider, model, spec["effort"], prompt, logfile)

        def cancellation():
            mode = self.state.mode()
            return f"Queue {mode}" if mode != "running" else None

        code = reason = None
        with logfile.open("wb") as stream:
            stream.write(f"Task {row['id']} · attempt {number} · {provider}/{model}\n".encode())
        try:
            if cancellation():
                code, reason = None, cancellation()
            else:
                argv, stdin = adapters.invocation(record, model, spec["effort"], session, prompt, spec["timeout"])
                with processes.ManagedProcess(argv, worktree, logfile, stdin=stdin) as child:
                    self.state.process(attempt, child.pid, processes.process_identity(child.pid))
                    code, reason = child.wait(spec["timeout"], cancellation)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            reason = str(error)
        session = adapters.session_from_log(provider, logfile) or session
        if reason in {"Queue paused", "Queue stopped"}:
            status = reason.split()[1]
            self.fail(row, spec, attempt, status, reason, code, session, 0)
            return
        if code != 0:
            output = read_tail(logfile)
            rate_limit = QUOTA.search(output)
            if rate_limit:
                earliest = RESET.search(output)
                delay = min(86400, max(60, int(earliest[1]))) if earliest else 15 * 60
                self.state.cooldown(provider, time.time() + delay)
            status = "quota-limited" if rate_limit else ("timeout" if reason == "Timed out" else "failed")
            detail = reason or (f"{provider} quota/rate limit" if rate_limit else f"Agent process exited with {code}")
            self.fail(row, spec, attempt, status, detail, code, session)
            return
        try:
            changed = self.validate(worktree, base, spec)
            passed = self.verify_checks(spec["checks"], worktree, logfile, cancellation)
            if self.validate(worktree, base, spec, include_ignored=False) != changed:
                raise RuntimeError("Verification changed the candidate file set")
            if cancellation():
                mode = self.state.mode()
                self.fail(row, spec, attempt, mode, f"Queue {mode}", code, session, 0)
                return
            if not passed:
                self.state.control("paused")
                self.fail(row, spec, attempt, "verification-failed", "Verification failed; queue paused", code, session)
                return
            self.git(worktree, "add", "--", *changed)
            self.git(worktree, "commit", "-m", f"Automation: {row['id']}")
            candidate = self.head(worktree)
            self.state.end_attempt(attempt, "verified", "Owned changes passed the required checks", code, session)
            self.state.task_update(row["id"], "review", "Verified candidate ready for serialized integration",
                                   candidate=candidate)
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
            self.state.control("paused")
            self.fail(row, spec, attempt, "verification-failed", f"{error}; queue paused", code, session)

    def fail(self, row, spec, attempt, status, detail, code, session, delay=10):
        self.state.end_attempt(attempt, status, detail, code, session)
        task_state = "retry" if row["attempts"] + 1 < spec["max_attempts"] else "failed"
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
        if check in {"foundation", "smoke", "review"}:
            return self.local_check(check, cwd, logfile)
        commands = {
            "build": ("run", "build"), "unit": ("test",), "e2e": ("run", "test:e2e"),
            "gameplay": ("test", "--", "tests/cricket.test.ts"), "motion": ("test", "--", "tests/motion.test.ts"),
        }
        argv = [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_automation.py"] \
            if check == "automation" else self.npm(*commands[check])
        with processes.ManagedProcess(argv, cwd, logfile) as child:
            code, reason = child.wait(180, cancelled)
        if reason:
            with logfile.open("ab") as output:
                output.write(f"{reason}\n".encode())
        return code == 0

    def local_check(self, check, cwd, logfile):
        if check == "smoke":
            path = cwd / "automation" / "evidence" / "cli-smoke.txt"
            passing = path.is_file() and path.read_text(encoding="utf-8") == "Official CLI worktree smoke completed.\n"
            note = "Exact CLI smoke output matched" if passing else "CLI smoke output is missing or incorrect"
        elif check == "review":
            path = cwd / REVIEW_MARKER
            passing = path.is_file() and all(heading in path.read_text(encoding="utf-8") for heading in
                                             ("## Checked", "## Findings", "## Remaining"))
            note = "Reviewer report format checked; claims require review" if passing else "Reviewer report format is incomplete"
        else:
            manifest = cwd / "assets" / "manifest.json"
            data = adapters.decode_json(manifest.read_text(encoding="utf-8"), {}) if manifest.is_file() else {}
            passing = bool(data) and isinstance(data, (dict, list)) and (cwd / "docs" / "contracts.md").is_file()
            note = ("Contracts and asset manifest are present. Imported geometry and camera evidence remain separate."
                    if passing else "Foundation contracts or asset manifest are missing")
        with logfile.open("ab") as output:
            output.write((note + "\n").encode())
        return passing

    def verify_checks(self, checks, cwd, logfile, cancelled):
        needs_node = any(check in {"build", "unit", "e2e", "gameplay", "motion"} for check in checks)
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
                completed = self.verify_checks(
                    GATES[gate], self.root, logfile,
                    lambda: "Emergency stop" if self.state.mode() == "stopped" and initial != "stopped" else None,
                )
            except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
                logfile.write_text(str(error) + "\n", encoding="utf-8")
                completed = False
            status = "partial" if completed and gate == "0" else ("passed" if completed else "failed")
            detail = {
                "partial": "Repository and manifest checks passed; asset import and live pose evidence still required",
                "passed": "Automated checks passed on the observed checkout",
                "failed": "A required check failed; inspect the recorded log",
            }[status]
            self.state.gate(gate, status, detail, logfile)
            if not completed and self.state.mode() != "stopped":
                self.state.control("paused")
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
        import datetime
        observed = datetime.datetime.fromisoformat(document["observed_at"])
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
            if self.head() != row["base"]:
                raise ValueError("Integration is blocked because the main checkout advanced; worktree retained")
            if self.git(self.root, "status", "--porcelain", "-uno").stdout.strip():
                raise ValueError("Integration requires a clean tracked checkout; worktree retained")
            self.state.task_update(task_id, "integrating", "Applying immutable verified candidate")
            try:
                self.git(self.root, "merge", "--ff-only", row["candidate"])
            except (RuntimeError, OSError, subprocess.TimeoutExpired):
                self.state.task_update(task_id, "review", "Integration failed; worktree retained")
                raise
            self.state.task_update(task_id, "complete", f"Integrated {row['candidate']}")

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
