import json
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


if __name__ == "__main__":
    unittest.main()
