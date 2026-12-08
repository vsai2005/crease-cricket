import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

from automation import adapters
from automation.config import ROOT, generate_prompt, load_tasks
from automation.controller import Controller
from automation.dashboard import Dashboard
from automation.state import BusyError, exclusive


class AutomationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / "automation").mkdir()
        (self.root / "docs").mkdir()
        for name in ("tasks.json", "dashboard.html", "dashboard.js", "dashboard.css"):
            shutil.copyfile(ROOT / "automation" / name, self.root / "automation" / name)
        (self.root / "AGENTS.md").write_text("Test sandbox\n", encoding="utf-8")
        (self.root / "blueprint.txt").write_text("Test objective\n", encoding="utf-8")
        (self.root / "package.json").write_text("{}\n", encoding="utf-8")
        (self.root / "docs" / "contracts.md").write_text("Test contract\n", encoding="utf-8")
        (self.root / ".gitignore").write_text("automation/runs/\n", encoding="utf-8")
        self.controller = Controller(self.root)

    def git(self, *args):
        result = subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True, text=True)
        return result.stdout.strip()

    def commit_baseline(self):
        self.git("init", "-q")
        self.git("config", "user.name", "Controller test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("add", ".")
        self.git("commit", "-qm", "Test baseline")

    def record_provider(self, provider):
        model = {"codex": "gpt-6.2-sol", "antigravity": "gemini-4-hydrogen-medium"}[provider]
        self.controller.state.save_provider(dict(provider=provider, status="ready", models=[model], quota=None))

    def enqueue_smoke(self):
        self.controller.state.enqueue("automation-smoke")
        self.controller.state.control("running")
        self.record_provider("codex")
        self.record_provider("antigravity")
        self.controller.state.save_provider(dict(provider="claude", status="blocked", models=[], quota=None))

    def test_prompt_exact_headings_and_model_allowlist(self):
        spec = load_tasks()["automation-smoke"]
        prompt = generate_prompt(spec, "codex", "gpt-6.2-sol")
        self.assertEqual(re.findall(r"^## (.+)$", prompt, re.M), [
            "TASK ID", "OBJECTIVE", "ASSIGNED AGENT", "SELECTED MODEL", "REASONING EFFORT",
            "RELEVANT PROJECT CONTEXT", "DEPENDENCIES", "INPUT FILES", "PERMITTED FILES", "PROCEDURE",
            "CONSTRAINTS", "REQUIRED OUTPUTS", "ACCEPTANCE CRITERIA", "REQUIRED TESTS", "HANDOFF INSTRUCTIONS",
        ])
        self.assertTrue(adapters.model_allowed("codex", "gpt-6.2-sol"))
        self.assertFalse(adapters.model_allowed("codex", "gpt-6.2-astra"))
        self.assertFalse(adapters.model_allowed("claude", "claude-fable-5"))
        self.assertFalse(adapters.model_allowed("antigravity", "gemini-4-hydrogen-medium", "Carbon"))
        self.assertFalse(adapters.model_allowed("antigravity", "gemini-pro-orchestrator"))
        self.assertFalse(adapters.model_allowed("claude", "sonnet"))

    def test_dependencies_priorities_and_retry_limit(self):
        state = self.controller.state
        for task in ("motion-recovery-audit", "playable-review", "automation-smoke"):
            state.enqueue(task)
        self.assertEqual([row["id"] for row in state.eligible()], ["automation-smoke", "playable-review"])
        state.task_update("playable-review", "complete", "Test predecessor")
        self.assertEqual([row["id"] for row in state.eligible()], ["automation-smoke", "motion-recovery-audit"])
        self.assertEqual(Controller(self.root).state.task("playable-review")["state"], "complete")
        self.assertTrue(all(spec["max_attempts"] <= 3 for spec in self.controller.specs.values()))

    def test_provider_cooldown_survives_reprobe(self):
        self.enqueue_smoke()
        state = self.controller.state
        state.cooldown("codex", time.time() + 60)
        self.record_provider("codex")
        choice = self.controller.route(self.controller.specs["automation-smoke"], state.providers(), [])
        self.assertEqual(choice[0]["provider"], "antigravity")

    def test_routing_prefers_antigravity_then_claude_and_skips_quota_limited_codex(self):
        self.enqueue_smoke()
        state = self.controller.state
        state.save_provider(dict(provider="claude", status="ready", models=["claude-sonnet-5-5"], quota=None))
        spec = {**self.controller.specs["automation-smoke"], "providers": ["codex", "claude", "antigravity"]}
        self.assertEqual(self.controller.route(spec, state.providers(), [])[0]["provider"], "antigravity")
        state.cooldown("antigravity", time.time() + 600)
        state.cooldown("codex", time.time() + 600)
        self.assertEqual(self.controller.route(spec, state.providers(), [])[0]["provider"], "claude")

    def test_cooldown_provider_reports_quota_limited_not_ready(self):
        self.record_provider("codex")
        self.controller.state.cooldown("codex", time.time() + 600)
        self.assertEqual(self.controller.state.providers()["codex"]["status"], "quota-limited")
        self.assertIsNone(adapters.select_model(self.controller.state.providers()["codex"], "medium"))

    def test_usage_limit_reset_parsing_and_codex_session_scan(self):
        text = "try again at Dec 3rd, 2026 1:42 AM."
        self.assertEqual(adapters.parse_limit_reset(text), time.mktime((2026, 12, 3, 1, 42, 0, 0, 0, -1)))
        self.assertIsNone(adapters.parse_limit_reset("no date here"))
        home = self.root / "codex-home" / "sessions" / "2026" / "12"
        home.mkdir(parents=True)
        line = json.dumps({"error": {"message": "You’ve hit your usage limit. " + text,
                                     "codex_error_info": "usage_limit_exceeded"}})
        (home / "rollout-test.jsonl").write_text(line + "\n", encoding="utf-8")
        before = time.mktime((2026, 12, 2, 12, 0, 0, 0, 0, -1))
        after = time.mktime((2026, 12, 3, 2, 0, 0, 0, 0, -1))
        self.assertEqual(adapters.codex_limit_reset(before, self.root / "codex-home"),
                         time.mktime((2026, 12, 3, 1, 42, 0, 0, 0, -1)))
        self.assertIsNone(adapters.codex_limit_reset(after, self.root / "codex-home"))

    def test_probe_retries_timeouts_only(self):
        calls = []

        def fake(*args, **kwargs):
            calls.append(1)
            if len(calls) == 1:
                raise subprocess.TimeoutExpired("agy", 1)
            return subprocess.CompletedProcess(args, 0, "1.5.22\n")

        with patch("automation.adapters.subprocess.run", fake), patch("automation.adapters.cli_argv", lambda *a: list(a)):
            self.assertEqual(adapters.probe_output("agy", "--version", attempts=2), (0, "1.5.22\n"))

    def test_claude_write_rules_are_absolute_and_scoped(self):
        tree = self.root / "tree"
        (tree / "out").mkdir(parents=True)
        rules = json.loads(adapters.claude_permissions(tree, ["out/a.txt", "out/dir/"]))["permissions"]["allow"]
        self.assertEqual(len(rules), 2)
        for rule in rules:
            self.assertTrue(rule.startswith("Edit(//"), rule)
        self.assertTrue(rules[0].endswith("/tree/out/a.txt)"))
        self.assertTrue(rules[1].endswith("/tree/out/dir/**)"))

    def test_foundation_check_copies_ignored_originals_into_worktree(self):
        (self.root / "assets" / "originals").mkdir(parents=True)
        (self.root / "assets" / "originals" / "a.blend").write_bytes(b"x")
        tree = self.root / "tree"
        tree.mkdir()
        copied = self.controller.provide_ignored_originals(tree)
        self.assertEqual((tree / "assets" / "originals" / "a.blend").read_bytes(), b"x")

    def test_reopen_grants_one_attempt_only_to_failed_tasks(self):
        state = self.controller.state
        with self.assertRaises(ValueError):
            state.reopen("automation-smoke", "test")
        state.task_update("automation-smoke", "failed", "x")
        with state.connect() as db:
            db.execute("UPDATE tasks SET attempts=3 WHERE id='automation-smoke'")
        state.reopen("automation-smoke", "test")
        row = state.task("automation-smoke")
        self.assertEqual((row["state"], json.loads(row["spec"])["max_attempts"]), ("queued", 4))

    def test_antigravity_uses_orchestrator_neon_then_neon_and_hydrogen_medium(self):
        record = dict(provider="antigravity", status="ready", executable="agy",
                      models=["gemini-4-hydrogen-medium", "gemini-4-neon-medium", "gemini-pro-orchestrator-neon"])
        for effort in ("low", "medium", "high"):
            self.assertEqual(adapters.select_model(record, effort), "gemini-pro-orchestrator-neon")
        record["models"].remove("gemini-pro-orchestrator-neon")
        self.assertEqual(adapters.select_model(record, "medium"), "gemini-4-neon-medium")
        self.assertIn("invoke_subagent(*)", adapters.agy_permissions(self.root, ["a.txt"]))
        for model in ("gemini-4-neon-high", "gemini-4-hydrogen-low", "gemini-pro-orchestrator", "gemini-pro-orchestrator-argon",
                      "gemini-4-carbon-medium"):
            self.assertFalse(adapters.model_allowed("antigravity", model))

    def test_permission_denial_ignores_file_text_the_worker_read(self):
        from automation.controller import DENIAL
        read = json.dumps({"type": "user", "message": {"content": [
            {"type": "tool_result", "content": "return 'Camera permission was denied.'"}]}})
        denied = json.dumps({"type": "user", "message": {"content": [
            {"type": "tool_result", "content": "Permission to use Write has been denied because of don't ask mode."}]}})
        self.assertFalse(adapters.permission_denied(read, DENIAL))
        self.assertTrue(adapters.permission_denied(denied, DENIAL))
        self.assertTrue(adapters.permission_denied("ERROR rejected: blocked by policy", DENIAL))

    def test_git_pipes_bytes_without_newline_translation(self):
        import hashlib
        self.commit_baseline()
        data = b"one\ntwo\r\nthree\n"
        result = self.controller.git(self.root, "hash-object", "--stdin", stdin=data)
        self.assertEqual(result.stdout.decode().strip(), hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest())

    def test_check_side_effects_outside_task_paths_are_discarded(self):
        (self.root / "docs" / "evidence").mkdir()
        (self.root / "docs" / "evidence" / "shot.png").write_text("old", encoding="utf-8")
        self.commit_baseline()
        base = self.controller.head()
        (self.root / "docs" / "evidence" / "shot.png").write_text("new", encoding="utf-8")
        (self.root / "stray.txt").write_text("x", encoding="utf-8")
        (self.root / "owned.txt").write_text("keep", encoding="utf-8")
        self.controller.discard_check_side_effects(self.root, base, {"paths": ["owned.txt"]})
        self.assertEqual((self.root / "docs" / "evidence" / "shot.png").read_text(encoding="utf-8"), "old")
        self.assertFalse((self.root / "stray.txt").exists())
        self.assertTrue((self.root / "owned.txt").exists())

    def test_assets_build_check_fails_closed_without_entrypoint(self):
        logfile = self.root / "check.log"
        tree = self.root / "tree"
        tree.mkdir()
        self.assertFalse(self.controller.assets_build(tree, logfile, lambda: None))
        self.assertIn("missing", logfile.read_text(encoding="utf-8"))

    def test_blueprint_queue_is_acyclic_owned_and_antigravity_led(self):
        tasks = load_tasks()
        for needed in ("asset-build-harness", "cricket-animation-clips", "six-shots-physics", "motion-shot-classifier",
                       "web-character-integration", "ui-accessibility-pass"):
            self.assertIn(needed, tasks)
        self.assertTrue(all(task["providers"][0] == "antigravity" for task in tasks.values() if task["id"] in
                            ("asset-build-harness", "web-stadium-environment", "ui-match-hud-results")))

    def test_dashboard_integrates_verified_candidates_in_order_and_stops_on_error(self):
        state = self.controller.state
        for name in ("automation-smoke", "playable-review"):
            state.task_update(name, "review", "Verified")
            with state.connect() as db:
                db.execute("UPDATE tasks SET candidate='abc' WHERE id=?", (name,))
        state.control("running")
        seen = []

        def fake(task):
            seen.append(task)
            if task == "automation-smoke":
                raise ValueError("Integration requires a clean tracked checkout")

        with patch.object(self.controller, "integrate", side_effect=fake):
            dashboard = Dashboard(self.controller, 8799)
            dashboard.integrate_ready()
        self.assertEqual(len(seen), 1)

    def test_candidate_set_may_grow_only_for_blender_build_tasks(self):
        build = {"checks": ["assets-build", "assets-test"]}
        plain = {"checks": ["build", "e2e"]}
        before = ["tools/cricket/a.py"]
        grown = ["public/assets/textures/g.png", "tools/cricket/a.py"]
        self.assertEqual(self.controller.settle_candidate(build, before, grown), grown)
        self.assertEqual(self.controller.settle_candidate(plain, before, before), before)
        with self.assertRaises(RuntimeError):
            self.controller.settle_candidate(plain, before, grown)
        with self.assertRaises(RuntimeError):
            self.controller.settle_candidate(build, grown, before)
        with self.assertRaises(RuntimeError):
            self.controller.settle_candidate(build, before, ["tools/cricket/b.py"])

    def test_blender_candidate_with_ignored_pycache_settles_like_the_real_failure(self):
        # Reproduces the stadium-surfaces-textures failure: ignored .pyc files in an owned path, then generated textures.
        (self.root / ".gitignore").write_text("automation/runs/\n__pycache__/\n*.pyc\n", encoding="utf-8")
        (self.root / "tools" / "cricket").mkdir(parents=True)
        (self.root / "tools" / "cricket" / "build_all.py").write_text("BUILD_STEPS = []\n", encoding="utf-8")
        (self.root / "assets").mkdir()
        (self.root / "assets" / "manifest.json").write_text("[]\n", encoding="utf-8")
        self.commit_baseline()
        base = self.controller.head()
        tree = self.root / "wt-tree"
        self.controller.git(self.root, "worktree", "add", "--detach", str(tree), base)
        spec = {"paths": ["tools/cricket/", "public/assets/textures/", "public/assets/stadium.glb",
                          "assets/manifest.json", "tests/assets.test.ts"], "checks": ["assets-build", "assets-test"]}
        cricket = tree / "tools" / "cricket"
        (cricket / "surfaces.py").write_text("# worker output\n", encoding="utf-8")
        (cricket / "__pycache__").mkdir()
        (cricket / "__pycache__" / "common.cpython-313.pyc").write_bytes(b"stale")
        before = self.controller.initial_candidate(tree, base, spec)
        self.assertEqual(before, ["tools/cricket/surfaces.py"])
        (tree / "public" / "assets" / "textures").mkdir(parents=True)
        (tree / "public" / "assets" / "textures" / "stadium_grass_color.png").write_bytes(b"png")
        (tree / "public" / "assets" / "stadium.glb").write_bytes(b"glb")
        (tree / "assets" / "manifest.json").write_text("[1]\n", encoding="utf-8")
        after = self.controller.validate(tree, base, spec, include_ignored=False)
        self.assertEqual(self.controller.settle_candidate(spec, before, after), after)
        self.assertFalse(any(name.endswith(".pyc") for name in after))
        # Ownership still applies to ignored files: a hidden file outside the owned paths is rejected.
        (tree / "hidden.pyc").write_bytes(b"x")
        with self.assertRaises(RuntimeError):
            self.controller.initial_candidate(tree, base, spec)

    def test_controller_uses_one_exclusive_workspace_lock(self):
        with exclusive(self.controller.lock):
            with self.assertRaises(BusyError):
                self.controller.run()

    def test_individual_stop_and_restart_preserve_attempt_budget(self):
        self.enqueue_smoke()
        state = self.controller.state
        state.hold("automation-smoke")
        self.assertEqual(state.task("automation-smoke")["state"], "held")
        self.assertEqual(state.eligible(), [])
        state.restart("automation-smoke")
        self.assertEqual(state.eligible()[0]["id"], "automation-smoke")
        self.assertEqual(state.task("automation-smoke")["attempts"], 0)

    def test_real_worktree_validation_and_fast_forward(self):
        self.commit_baseline()
        self.enqueue_smoke()
        initial = self.git("rev-parse", "HEAD")
        code = (
            "from pathlib import Path\n"
            "p = Path('automation/evidence/cli-smoke.txt')\n"
            "p.parent.mkdir(exist_ok=True)\n"
            "p.write_text('Official CLI worktree smoke completed.\\n')\n"
        )
        # This fixture exercises Git, subprocess handling and the queue without an external model call.
        with patch.object(adapters, "invocation", return_value=([sys.executable, "-c", code], None)):
            self.assertEqual(self.controller.run(), 1)
        row = self.controller.state.task("automation-smoke")
        self.assertEqual(row["state"], "review", row["detail"])
        self.assertEqual(self.git("rev-parse", "HEAD"), initial)
        self.assertFalse((self.root / "automation/evidence/cli-smoke.txt").exists())
        self.controller.integrate("automation-smoke")
        self.assertEqual(self.git("rev-parse", "HEAD"), row["candidate"])
        self.assertEqual(self.controller.state.task("automation-smoke")["state"], "complete")

    def test_conflicting_candidate_is_preserved_and_retries_are_bounded(self):
        from automation.controller import MAX_INTEGRATION_ATTEMPTS
        evidence = self.root / "automation/evidence/cli-smoke.txt"
        evidence.parent.mkdir(exist_ok=True)
        evidence.write_text("a\n", encoding="utf-8")
        self.commit_baseline()
        old_base = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "-b", "candidate")
        evidence.write_text("candidate\n", encoding="utf-8")
        self.git("commit", "-qam", "Candidate")
        candidate = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "-")
        evidence.write_text("moved on\n", encoding="utf-8")
        self.git("commit", "-qam", "Newer development work")
        head = self.git("rev-parse", "HEAD")
        state = self.controller.state
        state.enqueue("automation-smoke")
        state.control("running")
        state.task_update("automation-smoke", "review", "Verified", candidate=candidate, base=old_base)
        for _ in range(MAX_INTEGRATION_ATTEMPTS):
            with self.assertRaises(RuntimeError):
                self.controller.integrate("automation-smoke")
        row = state.task("automation-smoke")
        self.assertEqual(row["state"], "conflict")
        self.assertEqual(state.integration_attempts("automation-smoke", candidate), MAX_INTEGRATION_ATTEMPTS)
        self.assertEqual(self.git("rev-parse", f"refs/automation/preserved/automation-smoke/{candidate[:12]}"), candidate)
        self.assertEqual(self.git("rev-parse", "HEAD"), head)
        self.assertEqual(evidence.read_text(encoding="utf-8"), "moved on\n")
        self.assertNotIn("integration-", self.git("worktree", "list"))
        with self.assertRaises(ValueError):
            self.controller.integrate("automation-smoke")
        self.assertEqual(state.integration_attempts("automation-smoke", candidate), MAX_INTEGRATION_ATTEMPTS)

    def test_non_overlapping_drift_is_reverified_and_integrated(self):
        self.commit_baseline()
        self.enqueue_smoke()
        code = (
            "from pathlib import Path\n"
            "p = Path('automation/evidence/cli-smoke.txt'); p.parent.mkdir(exist_ok=True)\n"
            "p.write_text('Official CLI worktree smoke completed.\\n')\n"
        )
        with patch.object(adapters, "invocation", return_value=([sys.executable, "-c", code], None)):
            self.assertEqual(self.controller.run(), 1)
        (self.root / "docs" / "other.md").write_text("unrelated\n", encoding="utf-8")
        self.git("add", "docs/other.md")
        self.git("commit", "-qm", "Unrelated development work")
        self.controller.integrate("automation-smoke")
        self.assertEqual(self.controller.state.task("automation-smoke")["state"], "complete")
        self.assertTrue((self.root / "docs/other.md").is_file())
        self.assertTrue((self.root / "automation/evidence/cli-smoke.txt").is_file())

    def test_unowned_output_pauses_queue_and_never_integrates(self):
        self.commit_baseline()
        self.enqueue_smoke()
        code = "from pathlib import Path; Path('unexpected.txt').write_text('out of scope')"
        with patch.object(adapters, "invocation", return_value=([sys.executable, "-c", code], None)):
            self.assertEqual(self.controller.run(), 1)
        row = self.controller.state.task("automation-smoke")
        self.assertEqual(row["state"], "retry")
        self.assertIn("violates task ownership", row["detail"])
        self.assertEqual(self.controller.state.mode(), "paused")
        self.assertFalse((self.root / "unexpected.txt").exists())

    def test_independent_tasks_overlap_and_integrate_in_sequence(self):
        self.commit_baseline()
        self.enqueue_smoke()
        state = self.controller.state
        state.enqueue("playable-review")

        def fixture(record, *_):
            name, contents = (
                ("cli-smoke.txt", "Official CLI worktree smoke completed.\n") if record["provider"] == "antigravity" else
                ("playable-review.md", "## Checked\n\n## Findings\n\n## Remaining\n")
            )
            code = (
                "from pathlib import Path; import time; time.sleep(1); "
                f"p = Path('automation/evidence/{name}'); p.parent.mkdir(exist_ok=True); p.write_text({contents!r})"
            )
            return [sys.executable, "-c", code], None

        with patch("automation.processes.worker_limit", return_value=2), patch.object(adapters, "invocation", side_effect=fixture):
            self.assertEqual(self.controller.run(2), 2)
        attempts = state.rows("SELECT started,finished FROM attempts ORDER BY started")
        self.assertLess(attempts[1]["started"], attempts[0]["finished"])
        self.controller.integrate("automation-smoke")
        self.controller.integrate("playable-review")
        self.assertEqual(state.task("playable-review")["state"], "complete")

    def test_recovery_keeps_camera_gate_human_only(self):
        self.commit_baseline()
        self.enqueue_smoke()
        state = self.controller.state
        task = state.task("automation-smoke")
        state.start_attempt(task, "codex", "gpt-6.2-sol", "medium", "fixture", state.directory / "missing.log")
        self.controller.recover()
        self.assertEqual(state.task("automation-smoke")["state"], "retry")
        self.assertEqual(state.rows("SELECT status FROM attempts")[0]["status"], "interrupted")
        with self.assertRaises(ValueError):
            self.controller.verify_gate("2")
        self.assertEqual(state.rows("SELECT state FROM gates WHERE id='2'")[0]["state"], "human-required")

    def test_dashboard_loopback_control(self):
        dashboard = Dashboard(self.controller, 0)
        thread = threading.Thread(target=dashboard.server.serve_forever)
        thread.start()
        self.addCleanup(thread.join, 3)
        self.addCleanup(dashboard.server.server_close)
        self.addCleanup(dashboard.server.shutdown)
        address = dashboard.address
        with urllib.request.urlopen(f"{address}/api/status", timeout=5) as response:
            self.assertEqual(json.load(response)["mode"], "paused")
        request = urllib.request.Request(
            f"{address}/api/action", b'{"action":"resume"}', headers={"Content-Type": "application/json"},
        )
        with self.assertRaises(urllib.error.HTTPError) as denied:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(denied.exception.code, 403)
        request.add_header("Origin", address)
        request.add_header("X-Control-Key", dashboard.key)
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertTrue(json.load(response)["accepted"])
        self.assertEqual(self.controller.state.mode(), "running")


READY = {"codex": ["gpt-6.2-sol"], "claude": ["claude-sonnet-5-5"], "antigravity": ["gemini-pro-orchestrator-neon"]}


def window(name, remaining, reset=None):
    return dict(pool="Gemini Models", window=name, remaining=remaining, reset=reset)


class RecoveryTests(unittest.TestCase):
    """Recovery supervisor, allowance-aware routing, network handling and controller restart."""

    def setUp(self):
        AutomationTests.setUp(self)
        self.state = self.controller.state
        self.now = [1_000_000.0]

    def git(self, *args):
        return AutomationTests.git(self, *args)

    def records(self, antigravity=None, claude=None, codex=None, cooldowns=None):
        found = {}
        for name, rows in (("antigravity", antigravity), ("claude", claude), ("codex", codex)):
            found[name] = dict(provider=name, status="ready", models=READY[name], quota=rows,
                               cooldown=(cooldowns or {}).get(name, 0), executable=name)
        return found

    def spec(self, effort="medium"):
        return {**load_tasks()["playable-review"], "effort": effort, "providers": ["codex", "claude", "antigravity"]}

    def supervisor(self, network=True):
        from automation.recovery import Supervisor
        return Supervisor(self.controller, network_check=lambda: network, clock=lambda: self.now[0])

    def fail_task(self, task="playable-review", detail="Verification failed; evidence retained at x.log", state="failed"):
        with self.state.connect() as db:
            db.execute("UPDATE tasks SET state='registered' WHERE id=?", (task,))
        self.state.enqueue(task)
        self.state.task_update(task, state, detail)

    # -- allowance and routing ---------------------------------------------------------------------------------

    def test_antigravity_leads_while_allowance_is_above_reserve(self):
        records = self.records(antigravity=[window("Weekly Limit Remaining", 57), window("Five Hour Limit Remaining", 11)])
        self.assertEqual(self.controller.route(self.spec(), records, [])[0]["provider"], "antigravity")

    def test_allowance_at_or_below_ten_percent_stops_new_assignments_until_reset(self):
        from automation.quota import assess
        for five_hour, weekly in ((10, 90), (3, 90), (80, 10), (80, 0)):
            records = self.records(antigravity=[window("Weekly Limit Remaining", weekly),
                                                window("Five Hour Limit Remaining", five_hour)])
            self.assertFalse(assess(records["antigravity"], self.now[0])["sufficient"], (five_hour, weekly))
            self.assertNotEqual(self.controller.route(self.spec(), records, [])[0]["provider"], "antigravity")
        recovered = self.records(antigravity=[window("Weekly Limit Remaining", 80), window("Five Hour Limit Remaining", 90)])
        self.assertEqual(self.controller.route(self.spec(), recovered, [])[0]["provider"], "antigravity")

    def test_other_pools_do_not_block_gemini_models(self):
        rows = [window("Five Hour Limit Remaining", 60),
                dict(pool="Claude and GPT models", window="Five Hour Limit Remaining", remaining=0, reset=None)]
        self.assertEqual(self.controller.route(self.spec(), self.records(antigravity=rows), [])[0]["provider"],
                         "antigravity")

    def test_unavailable_quota_is_unknown_and_never_unlimited(self):
        from automation.quota import UNKNOWN_ASSIGNMENTS_PER_HOUR, assess, label
        records = self.records()
        verdict = assess(records["claude"], self.now[0])
        self.assertFalse(verdict["known"])
        self.assertEqual(label(verdict), "Unknown")
        self.assertIsNone(verdict["lowest"])
        # A provider with unknown allowance still routes, but only inside a bounded hourly budget.
        self.assertIsNotNone(self.controller.route(self.spec(), records, []))
        now = time.time()
        with self.state.connect() as db:
            for provider in ("antigravity", "claude", "codex"):
                for index in range(UNKNOWN_ASSIGNMENTS_PER_HOUR):
                    task = f"t-{provider}-{index}"
                    db.execute("INSERT INTO tasks(id,spec,priority,state,updated) VALUES (?,?,?,?,?)",
                               (task, "{}", 1, "complete", now))
                    db.execute("INSERT INTO attempts(task,number,provider,model,effort,started,status,prompt,log) "
                               "VALUES (?,?,?,?,?,?,?,?,?)", (task, 1, provider, "m", "low", now, "verified", "p", "l"))
        self.assertIsNone(self.controller.route(self.spec(), records, []))

    def test_known_sufficient_provider_ranks_ahead_of_unknown(self):
        known = [dict(pool="x", window="Five Hour Limit Remaining", remaining=50, reset=None)]
        records = self.records(antigravity=None, claude=known)
        self.assertEqual(self.controller.route(self.spec(), records, [])[0]["provider"], "claude")

    def test_recovery_prefers_claude_then_falls_back_when_claude_is_cooling_down(self):
        high = [window("Five Hour Limit Remaining", 60)]
        self.assertEqual(self.controller.route(self.spec(), self.records(antigravity=high), [], recovery=True)[0]["provider"],
                         "claude")
        cooling = self.records(antigravity=high, cooldowns={"claude": time.time() + 600})
        self.assertEqual(self.controller.route(self.spec(), cooling, [], recovery=True)[0]["provider"], "antigravity")
        both = self.records(antigravity=[window("Five Hour Limit Remaining", 5)], cooldowns={"claude": time.time() + 600})
        self.assertEqual(self.controller.route(self.spec(), both, [], recovery=True)[0]["provider"], "codex")

    def test_antigravity_always_runs_orchestrator_neon_at_medium_effort(self):
        self.assertEqual(adapters.effective_effort("antigravity", "high"), "medium")
        self.assertEqual(adapters.effective_effort("claude", "high"), "high")
        record = self.records()["antigravity"]
        self.assertEqual(adapters.select_model(record, "medium"), "gemini-pro-orchestrator-neon")
        argv, _ = adapters.invocation(record, "gemini-pro-orchestrator-neon", "medium", None, "p", 60, self.root, ["a.txt"])
        self.assertNotIn("--effort", argv)
        record["models"] = ["gemini-4-neon-medium", "gemini-4-hydrogen-medium"]
        self.assertEqual(adapters.select_model(record, "high"), "gemini-4-neon-medium")
        argv, _ = adapters.invocation(record, "gemini-4-neon-medium", "medium", None, "p", 60, self.root, ["a.txt"])
        self.assertEqual(argv[argv.index("--effort") + 1], "medium")

    def test_prohibited_models_are_never_routed(self):
        records = self.records()
        records["antigravity"]["models"] = ["gemini-pro-orchestrator", "gemini-4-carbon-medium"]
        records["claude"]["models"] = ["claude-fable-5"]
        records["codex"]["models"] = ["gpt-6.2-astra"]
        self.assertIsNone(self.controller.route(self.spec(), records, []))

    # -- error recovery ----------------------------------------------------------------------------------------

    def test_classification_separates_infrastructure_from_code(self):
        from automation.recovery import CATEGORY, classify
        cases = {
            "getaddrinfo ENOTFOUND api.anthropic.com": ("network", "infrastructure"),
            "Not logged in. Please run login": ("auth", "infrastructure"),
            "You have hit your usage limit": ("quota", "infrastructure"),
            "Agent process timed out after 240s": ("timeout", "infrastructure"),
            "fatal: '/x/integration-1' already exists": ("stale-worktree", "infrastructure"),
            "Candidate conflicts with the current base": ("git-conflict", "code"),
            "Blender build or asset validation failed": ("blender", "code"),
            "Output violates task ownership: dist/index.html": ("ownership", "code"),
            "Verification failed; queue paused": ("verification", "code"),
            "Official CLI denied a requested operation": ("permission", "security"),
        }
        for text, (kind, category) in cases.items():
            self.assertEqual(classify(text), kind, text)
            self.assertEqual(CATEGORY[kind], category, text)

    def test_code_failure_gets_a_correction_prompt_and_is_retried(self):
        self.fail_task()
        outcome = self.supervisor().tick()
        self.assertEqual(outcome["actions"][0], ("playable-review", "recovering"))
        self.assertEqual(self.state.task("playable-review")["state"], "queued")
        correction = self.state.setting("correction:playable-review")
        self.assertIn("Do these steps:", correction)
        self.assertIn("Do not weaken a test", correction)
        spec = load_tasks()["playable-review"]
        self.assertIn("## CORRECTION INSTRUCTIONS", generate_prompt(spec, "claude", "claude-sonnet-5-5", correction=correction))
        self.assertNotIn("## CORRECTION INSTRUCTIONS", generate_prompt(spec))
        record = self.state.rows("SELECT * FROM recoveries")[0]
        self.assertEqual((record["kind"], record["category"], record["attempts"]), ("verification", "code", 1))
        self.assertTrue(Path(record["evidence"]).is_file())

    def test_correction_text_uses_short_sentences(self):
        from automation.recovery import correction_text
        text = correction_text("verification", load_tasks()["playable-review"], "evidence").split("EVIDENCE")[0]
        for sentence in re.split(r"(?<=[.:])\s+|\n", text):
            self.assertLessEqual(len(sentence.split()), 25, sentence)

    def test_recovery_is_bounded_to_three_attempts_with_backoff_and_keeps_evidence(self):
        from automation.recovery import CODE_BACKOFF, MAX_RECOVERY_ATTEMPTS
        supervisor = self.supervisor()
        for _ in range(MAX_RECOVERY_ATTEMPTS):
            self.fail_task()
            self.assertEqual(supervisor.tick()["actions"][0][1], "recovering")
            self.fail_task()
            self.assertEqual(supervisor.tick()["actions"][0][1], "backoff")
            self.now[0] += CODE_BACKOFF[-1] + 1
        self.fail_task()
        self.assertEqual(supervisor.tick()["actions"][0][1], "exhausted")
        self.assertEqual(self.state.task("playable-review")["state"], "failed")
        record = self.state.rows("SELECT * FROM recoveries")[0]
        self.assertEqual((record["state"], record["attempts"]), ("exhausted", 3))
        self.assertTrue(Path(record["evidence"]).is_file())
        self.now[0] += 10_000
        self.assertEqual(supervisor.tick()["actions"][0][1], "exhausted")
        self.assertEqual(self.state.rows("SELECT attempts FROM recoveries")[0]["attempts"], 3)

    def test_permission_denial_is_never_recovered_automatically(self):
        self.fail_task(detail="Official CLI denied a requested operation; queue paused", state="retry")
        self.assertEqual(self.supervisor().tick()["actions"][0][1], "blocked-human")
        self.assertEqual(self.state.task("playable-review")["state"], "held")
        self.assertFalse(self.state.setting("correction:playable-review"))
        self.assertEqual(json.loads(self.state.setting("supervisor"))["blockers"][0]["state"], "blocked-human")

    def test_conflicting_candidate_is_rebuilt_from_current_head_and_preserved(self):
        AutomationTests.commit_baseline(self)
        candidate = self.git("rev-parse", "HEAD")
        self.git("update-ref", "refs/automation/preserved/playable-review/x", candidate)
        self.fail_task(detail="Integration failed 3 times; candidate preserved at x", state="conflict")
        with self.state.connect() as db:
            db.execute("UPDATE tasks SET candidate=?, base=? WHERE id='playable-review'", (candidate, candidate))
        self.assertEqual(self.supervisor().tick()["actions"][0][1], "recovering")
        row = self.state.task("playable-review")
        self.assertEqual((row["state"], row["candidate"], row["base"]), ("queued", None, None))
        self.assertEqual(self.git("rev-parse", "refs/automation/preserved/playable-review/x"), candidate)

    def test_infrastructure_failure_waits_without_consuming_an_attempt(self):
        self.fail_task(detail="getaddrinfo ENOTFOUND api.anthropic.com", state="failed")
        self.assertEqual(self.supervisor(network=False).tick()["actions"][0][1], "waiting")
        self.assertEqual(self.state.task("playable-review")["state"], "failed")
        self.assertEqual(self.state.rows("SELECT attempts FROM recoveries")[0]["attempts"], 0)

    def test_completed_correction_resolves_the_recovery(self):
        self.fail_task()
        supervisor = self.supervisor()
        supervisor.tick()
        self.state.task_update("playable-review", "review", "Verified candidate ready for serialized integration")
        supervisor.tick()
        self.assertEqual(self.state.rows("SELECT state FROM recoveries")[0]["state"], "resolved")
        self.assertFalse(self.state.setting("correction:playable-review"))

    # -- manual control stays authoritative --------------------------------------------------------------------

    def test_manual_pause_and_emergency_stop_are_never_overridden(self):
        self.fail_task()
        self.state.control("paused")
        self.supervisor().tick()
        self.assertEqual(self.state.mode(), "paused")
        self.state.control("stopped")
        outcome = self.supervisor().tick()
        self.assertEqual(self.state.mode(), "stopped")
        self.assertIn("emergency stop", outcome["status"])

    def test_automatic_pause_is_resumed_but_resumes_are_bounded(self):
        from automation.recovery import AUTO_RESUMES_PER_HOUR
        supervisor = self.supervisor()
        self.fail_task()
        self.state.control("paused", "automatic")
        supervisor.tick()
        self.assertEqual(self.state.mode(), "running")
        for _ in range(AUTO_RESUMES_PER_HOUR + 2):
            self.state.control("paused", "automatic")
            supervisor.tick()
        self.assertEqual(self.state.mode(), "paused")

    # -- network interruption ----------------------------------------------------------------------------------

    def test_network_interruption_holds_dispatch_backs_off_and_rechecks_sign_in(self):
        from automation.recovery import NETWORK_BACKOFF, Supervisor
        self.state.enqueue("playable-review")
        self.state.control("running")
        status = {"up": False}
        supervisor = Supervisor(self.controller, network_check=lambda: status["up"], clock=lambda: self.now[0])
        supervisor.tick()
        self.assertEqual(self.state.setting("network"), "down")
        with patch.object(adapters, "invocation") as launched:
            self.assertEqual(self.controller.run(), 0)
            launched.assert_not_called()
        first = float(self.state.setting("network_next_check")) - self.now[0]
        self.assertEqual(first, NETWORK_BACKOFF[0])
        self.now[0] += first + 1
        supervisor.tick()
        second = float(self.state.setting("network_next_check")) - self.now[0]
        self.assertEqual(second, NETWORK_BACKOFF[1])
        self.assertLessEqual(max(NETWORK_BACKOFF), 300)
        status["up"] = True
        self.now[0] += second + 1
        with patch.object(self.controller, "probe", return_value={}) as probe:
            supervisor.tick()
            probe.assert_called_once()
        self.assertEqual(self.state.setting("network"), "up")

    def test_authentication_failure_waits_for_a_ready_provider(self):
        self.fail_task(detail="Not logged in. Please run login", state="failed")
        blocked = {name: dict(provider=name, status="blocked", models=[], quota=None)
                   for name in ("codex", "claude", "antigravity")}
        with patch.object(self.controller, "probe", return_value=blocked):
            self.assertEqual(self.supervisor().tick()["actions"][0][1], "waiting")
        ready = self.records()
        self.now[0] += 10_000
        with patch.object(self.controller, "probe", return_value=ready), patch.object(self.state, "providers", return_value=ready):
            self.assertEqual(self.supervisor().tick()["actions"][0][1], "recovering")

    # -- controller restart ------------------------------------------------------------------------------------

    def watchdog(self, alive):
        from automation.watchdog import Watchdog
        spawned = []
        dog = Watchdog(self.root, self.controller.runs, spawn=lambda *_: spawned.append(1) or 4242,
                       clock=lambda: self.now[0], alive=lambda _: alive)
        dog.spawned = spawned
        return dog

    def test_watchdog_restarts_a_dead_controller_and_records_history(self):
        self.state.control("running")
        dog = self.watchdog(alive=False)
        self.assertIn("restarted", dog.check())
        self.assertEqual(len(dog.spawned), 1)
        self.assertEqual(self.state.rows("SELECT pid FROM controller_restarts")[0]["pid"], 4242)
        self.assertEqual(dog.check(), "backoff")
        self.assertEqual(len(dog.spawned), 1)

    def test_watchdog_limits_restarts_per_hour(self):
        from automation.watchdog import RESTARTS_PER_HOUR
        self.state.control("running")
        dog = self.watchdog(alive=False)
        with self.state.connect() as db:
            for index in range(RESTARTS_PER_HOUR):
                db.execute("INSERT INTO controller_restarts(time,reason,pid) VALUES (?,?,?)",
                           (self.now[0] - 60 * (index + 1), "test", 1))
        self.assertEqual(dog.check(), "blocked: restart limit reached")
        self.assertEqual(dog.spawned, [])

    def test_watchdog_waits_for_an_active_worker_and_respects_emergency_stop(self):
        self.state.control("running")
        dog = self.watchdog(alive=False)
        with patch("automation.watchdog.worker_active", return_value=True):
            self.assertTrue(dog.check().startswith("deferred"))
        self.assertEqual(dog.spawned, [])
        self.state.control("stopped")
        self.assertIn("emergency stop", dog.check())
        self.assertEqual(dog.spawned, [])

    def test_watchdog_leaves_a_healthy_controller_alone_and_refuses_unverified_kill(self):
        self.state.control("running")
        self.state.save_setting("controller_heartbeat", str(self.now[0]))
        self.assertEqual(self.watchdog(alive=True).check(), "healthy")
        self.now[0] += 500
        dog = self.watchdog(alive=True)
        self.assertTrue(dog.check().startswith("blocked"))
        self.assertEqual(dog.spawned, [])

    def test_controller_heartbeat_comes_from_its_own_thread_not_the_worker_loop(self):
        dashboard = Dashboard(self.controller, 0)
        self.addCleanup(dashboard.server.server_close)
        self.assertIsNot(dashboard.watcher, dashboard.background)
        self.assertEqual(dashboard.watcher._target.__name__, "watch")
        dashboard.beat()
        self.assertGreater(float(self.state.setting("controller_heartbeat")), 0)
        self.assertEqual(int(self.state.setting("controller_pid")), os.getpid())

    def test_only_one_controller_instance_can_hold_the_lock(self):
        from automation.watchdog import controller_alive
        lock = self.controller.runs / "dashboard.lock"
        with exclusive(lock):
            with self.assertRaises(BusyError):
                with exclusive(lock):
                    pass
        self.assertFalse(controller_alive(self.controller.runs))
        with exclusive(lock):
            self.assertTrue(controller_alive(self.controller.runs))

    def test_repair_is_activated_only_after_regression_tests_and_keeps_a_rollback_checkpoint(self):
        from automation.watchdog import activate_repair, known_good_tags, rollback
        AutomationTests.commit_baseline(self)
        good = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "-b", "repair")
        (self.root / "automation" / "marker.txt").write_text("repair\n", encoding="utf-8")
        self.git("add", "automation/marker.txt")
        self.git("commit", "-qm", "Repair")
        repair = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "-")
        self.assertEqual(activate_repair(self.controller, repair, regression=lambda _: (False, "red"))[0], "rejected")
        self.assertEqual(self.git("rev-parse", "HEAD"), good)
        with patch("automation.watchdog.worker_active", return_value=True):
            self.assertEqual(activate_repair(self.controller, repair, regression=lambda _: (True, "ok"))[0], "deferred")
        self.assertEqual(self.git("rev-parse", "HEAD"), good)
        self.assertEqual(activate_repair(self.controller, repair, regression=lambda _: (True, "ok"))[0], "activated")
        self.assertEqual(self.git("rev-parse", "HEAD"), repair)
        self.assertEqual(self.git("rev-parse", known_good_tags(self.controller)[0]), good)
        self.assertEqual(self.state.setting("restart_requested"), "1")
        rollback(self.controller)
        self.assertFalse((self.root / "automation" / "marker.txt").exists())

    def test_snapshot_reports_supervision_without_inventing_allowance(self):
        self.state.save_provider(dict(provider="claude", status="ready", models=["claude-sonnet-5-5"], quota=None))
        self.supervisor().tick()
        view = self.controller.snapshot()["supervision"]
        self.assertEqual(view["reserve"], 10)
        self.assertEqual(view["allowance"]["claude"]["label"], "Unknown")
        self.assertEqual(view["supervisor"]["status"], "watching")

class PolicyTests(unittest.TestCase):
    """Project-scoped permissions: routine work needs no prompt, and nothing unsafe is pre-authorized."""

    def test_shipped_policy_is_valid_and_records_blockers(self):
        from automation import policy
        document = policy.load()
        blocked = " ".join(entry["operation"] for entry in document["blockers"]).lower()
        for needle in ("dependencies", "asset", "colab"):
            self.assertIn(needle, blocked)
        self.assertTrue(all(entry["status"] == "blocked" for entry in document["blockers"]))
        self.assertIn("200 compute-unit", json.dumps(document))

    def test_unsafe_commands_are_never_pre_authorized(self):
        from automation import policy
        base = policy.load()
        unsafe = ["git push", "git push origin main", "git reset --hard", "git clean -fd", "rm -rf node_modules",
                  "curl https://example.invalid/x", "npm install left-pad", "npm publish", "vercel deploy --prod",
                  "git status --short; rm -rf .", "git status --short && curl x", "cat ~/.ssh/id_rsa", "type .env",
                  "python tools/validate_assets.py --root ..", "colab pay", "git diff --stat > ../x"]
        for command in unsafe:
            with self.assertRaises(ValueError, msg=command):
                policy.validate({**base, "worker_commands": [command]})

    def test_policy_cannot_drop_a_required_restriction_or_unblock_a_blocker(self):
        from automation import policy
        base = policy.load()
        with self.assertRaises(ValueError):
            policy.validate({**base, "deny": ["paths outside the project folder"]})
        with self.assertRaises(ValueError):
            policy.validate({**base, "blockers": [{**base["blockers"][0], "status": "authorized"}]})

    def test_invalid_policy_grants_nothing(self):
        from automation import policy
        policy.worker_commands.cache_clear()
        with patch.object(policy, "load", side_effect=ValueError("bad")):
            self.assertEqual(policy.worker_commands(), ())
        policy.worker_commands.cache_clear()

    def test_each_agent_gets_native_permissions_with_no_prompts_and_no_wider_scope(self):
        from automation import policy
        commands = policy.worker_commands()
        self.assertTrue(commands)
        tree = Path(tempfile.gettempdir()) / "cricket-tree"
        claude = adapters.invocation(dict(provider="claude", executable="claude", models=["claude-sonnet-5-5"]),
                                     "claude-sonnet-5-5", "medium", None, "p", 60, tree, ["a.txt"])[0]
        settings = json.loads(claude[claude.index("--settings") + 1])["permissions"]
        self.assertEqual([r for r in settings["allow"] if r.startswith("Bash(")], policy.claude_rules(commands))
        self.assertTrue(settings["denyInsteadOfPrompting"] and settings["blockWritesOutsideWorkingDirectories"])
        self.assertIn("dontAsk", claude)
        self.assertIn("--restricted", claude)
        self.assertEqual(claude[claude.index("--tools") + 1], "Read,Glob,Grep,Edit,Write,Bash")
        agy = adapters.invocation(dict(provider="antigravity", executable="agy", models=["gemini-pro-orchestrator-neon"]),
                                  "gemini-pro-orchestrator-neon", "medium", None, "p", 60, tree, ["a.txt"])[0]
        permissions = json.loads(agy[agy.index("--settings") + 1])
        self.assertIn("--sandbox", agy)
        self.assertFalse(permissions["allowNonWorkspaceAccess"])
        for rule in policy.agy_rules(commands):
            self.assertIn(rule, permissions["permissions"]["allow"])
        for denied in ("read_url(*)", "invoke_subagent(*)", "mcp(*)"):
            self.assertIn(denied, permissions["permissions"]["deny"])
        codex = adapters.invocation(dict(provider="codex", executable="codex", models=["gpt-6.2-sol"]),
                                    "gpt-6.2-sol", "medium", None, "p", 60, tree, ["a.txt"])[0]
        self.assertEqual(codex[codex.index("-a") + 1], "never")
        self.assertIn("network={enabled=false}", " ".join(codex))

    def test_prompt_states_the_exact_shell_allowance(self):
        from automation import policy
        text = generate_prompt(load_tasks()["playable-review"])
        for command in policy.worker_commands():
            self.assertIn(command, text)
        self.assertIn("denied except these exact read-only commands", text)


if __name__ == "__main__":
    unittest.main()
