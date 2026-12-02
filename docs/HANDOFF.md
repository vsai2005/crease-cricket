# Resume context

Read AGENTS.md, docs/BLUEPRINT.md, docs/DECISIONS.md and controller state. Do not repeat verified work. Run `python -m automation status`. Start with Start-Cricket.bat on Windows or Start-Cricket.command on macOS. Saved database, prompts, logs and worktrees are in automation/runs/. The controller recovers interrupted tasks and preserves unintegrated work. Use an official saved agent session when available; otherwise regenerate a correction prompt from retained context. Local work stops during shutdown. Restarting does not require the master prompt.

Current implementation: React game in apps/web, Three scene loads original Blender GLBs. Game engine and motion packages run independently. Full requirements are recorded in docs/BLUEPRINT.md. Read docs/TEST_REPORT.md for actual validation. Never infer milestone acceptance from the existence of code. Zero additional spending and zero project Colab sessions. OS automatic startup remains disabled.
