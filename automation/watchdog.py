"""Controller watchdog, rollback checkpoints and regression-gated repair activation.

The watchdog is a separate process. It reads only the durable state database and the dashboard lock, so it keeps working
when the controller process has died or hung.
"""

import os
import subprocess
import sys
import time
from pathlib import Path

from . import adapters, processes
from .state import BusyError, State, exclusive

HEARTBEAT_STALE_SECONDS = 90
RESTARTS_PER_HOUR = 5
RESTART_BACKOFF = (15, 60, 180, 600, 1800)
KNOWN_GOOD = "automation-known-good"
REGRESSION = [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_automation.py"]


def controller_alive(runs):
    """The dashboard holds an exclusive lock for its whole life. A free lock means there is no controller."""
    try:
        with exclusive(Path(runs) / "dashboard.lock"):
            return False
    except BusyError:
        return True


def worker_active(state):
    """True when an agent process from a recorded running attempt is alive. Restarts must wait for it."""
    for attempt in state.rows("SELECT pid,identity FROM attempts WHERE status='running'"):
        if attempt["pid"] and attempt["identity"] and processes.process_identity(attempt["pid"]) == attempt["identity"]:
            return True
    return False


def spawn_controller(root, runs, port=8765):
    flags = 0
    if os.name == "nt":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    log = open(Path(runs) / "controller.log", "ab")
    child = subprocess.Popen([sys.executable, "-m", "automation", "serve", "--port", str(port)], cwd=root,
                             stdout=log, stderr=log, stdin=subprocess.DEVNULL, creationflags=flags,
                             env=adapters.environment())
    log.close()
    return child.pid


class Watchdog:
    def __init__(self, root, runs, spawn=spawn_controller, clock=time.time, alive=controller_alive):
        self.root, self.runs = Path(root), Path(runs)
        self.state = State(self.runs)
        self.spawn, self.clock, self.alive = spawn, clock, alive

    def beat(self):
        self.state.save_setting("watchdog_heartbeat", str(self.clock()))

    def recent_restarts(self, now):
        return self.state.rows("SELECT time FROM controller_restarts WHERE time > ? ORDER BY time DESC", (now - 3600,))

    def terminate_hung(self):
        """End a hung controller only after its recorded process identity still matches."""
        pid = int(self.state.setting("controller_pid") or 0)
        identity = self.state.setting("controller_identity")
        if pid and identity and processes.process_identity(pid) == identity:
            processes.terminate_group(pid)
            return True
        return False

    def check(self):
        now = self.clock()
        self.beat()
        mode = self.state.mode()
        if mode == "stopped":
            return "emergency stop is authoritative; controller left stopped"
        beat = float(self.state.setting("controller_heartbeat") or 0)
        alive = self.alive(self.runs)
        requested = self.state.setting("restart_requested") == "1"
        if alive and now - beat < HEARTBEAT_STALE_SECONDS and not requested:
            return "healthy"
        if worker_active(self.state):
            return "deferred: a worker is active and may be writing files"
        reason = "controller restart requested after an activated repair" if requested else (
            "controller heartbeat is stale" if alive else "controller process ended unexpectedly")
        if alive and not self.terminate_hung():
            return "blocked: controller is unresponsive and its identity cannot be confirmed"
        history = self.recent_restarts(now)
        if len(history) >= RESTARTS_PER_HOUR:
            self.state.event("Watchdog stopped restarting the controller: restart limit reached this hour")
            return "blocked: restart limit reached"
        wait = RESTART_BACKOFF[min(len(history), len(RESTART_BACKOFF) - 1)]
        if history and now - history[0]["time"] < wait:
            return "backoff"
        pid = self.spawn(self.root, self.runs)
        self.state.restart_recorded(reason, pid)
        self.state.save_setting("restart_requested", "0")
        return f"restarted: {reason}"

    def run(self, interval=15, stop=lambda: False):
        while not stop():
            try:
                self.check()
            except Exception as error:  # noqa: BLE001 - the watchdog must outlive any single failure
                self.state.event(f"Watchdog error: {error}")
            time.sleep(interval)


# -- rollback checkpoints and gated repairs ---------------------------------------------------------------------------

def run_regression(directory, timeout=900):
    result = subprocess.run(REGRESSION, cwd=directory, capture_output=True, text=True, timeout=timeout,
                            env=adapters.environment(), check=False)
    return result.returncode == 0, (result.stdout + result.stderr)[-4000:]


def known_good_tags(controller):
    out = controller.git(controller.root, "tag", "--list", f"{KNOWN_GOOD}/*", "--sort=-creatordate").stdout
    return [line for line in out.splitlines() if line]


def checkpoint(controller, name=None):
    """Tag the current head as a rollback target. The caller must have just passed the regression suite."""
    tag = f"{KNOWN_GOOD}/{name or time.strftime('%Y%m%d-%H%M%S')}"
    controller.git(controller.root, "tag", "-f", tag, controller.head())
    controller.state.event(f"Known-good checkpoint {tag}")
    return tag


def activate_repair(controller, commit, regression=run_regression):
    """Verify a controller repair in an isolated worktree and activate it by fast-forward only if it passes.

    The rollback checkpoint is tagged first. Activation never happens while a worker is writing files, and it asks the
    watchdog for a restart instead of killing anything itself."""
    state = controller.state
    if worker_active(state):
        return "deferred", "A worker is active; retry after it finishes"
    directory = controller.runs / "worktrees" / f"repair-{time.time_ns()}"
    controller.git(controller.root, "worktree", "add", "--detach", str(directory), commit)
    try:
        passed, output = regression(directory)
    finally:
        controller.git(controller.root, "worktree", "remove", "--force", str(directory), check=False)
    log = controller.runs / "recovery" / f"repair-{commit[:12]}.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    log.write_text(output, encoding="utf-8")
    if not passed:
        state.event(f"Repair {commit[:12]} rejected by regression tests; evidence at {log}")
        return "rejected", str(log)
    tag = checkpoint(controller)
    controller.git(controller.root, "merge", "--ff-only", commit)
    state.save_setting("restart_requested", "1")
    state.event(f"Repair {commit[:12]} activated; rollback checkpoint {tag}")
    return "activated", tag


def rollback(controller):
    """Restore the automation files from the newest known-good checkpoint as a new commit. History is preserved."""
    tags = known_good_tags(controller)
    if not tags:
        raise ValueError("No known-good checkpoint exists")
    if worker_active(controller.state):
        raise ValueError("A worker is active; roll back after it finishes")
    paths = ["automation"]
    if controller.git(controller.root, "cat-file", "-e", f"{tags[0]}:tests/test_automation.py", check=False).returncode == 0:
        paths.append("tests/test_automation.py")
    controller.git(controller.root, "restore", f"--source={tags[0]}", "--staged", "--worktree", "--", *paths)
    controller.git(controller.root, "commit", "-m", f"Roll back automation to {tags[0]}")
    controller.state.save_setting("restart_requested", "1")
    return tags[0]
