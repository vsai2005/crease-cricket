# Resume context

Development is now direct Claude Code work, not the multi-agent queue. The queue is paused, the watchdog is not started by Start-Cricket.bat, and the dashboard/supervisor only dispatch agents when `CREASE_ENABLE_AGENTS=1`. Automation code, DB, logs and worktrees (automation/runs/) are preserved.

Read AGENTS.md, docs/BLUEPRINT.md, docs/CHECKLIST.md (live status), docs/TEST_REPORT.md (measured results), docs/HUMAN_TEST.md (pending human gate).

Rebuild characters: `blender --background --python-expr ...build_all.run_all(['animations','lod'])` (see tools/cricket/build_all.py). Runtime animation is procedural IK in apps/web/src/rig.ts and poses.ts; GLB clips in batter/bowler/fielder.glb are no longer used at runtime. Dev-only inspection: `window.__arena.debug` plus tools/shoot*.mjs and tools/perf*.mjs against `npm run dev` on port 45173.

Zero additional spending; no Colab sessions used. OS autostart stays disabled.
