# Local cricket controller

The Python controller runs the cricket development task queue, localhost dashboard, and verification commands. It uses the standard library, an on-disk SQLite database, and existing official CLI subscriptions. The game's Vite and Node dependencies live in the main checkout.

## Start

Double-click **Start-Cricket.bat** on Windows or **Start-Cricket.command** on macOS. From a terminal, run `python -m automation serve --open --game`. Python 3.11 or later, Git, Node, and the installed project's npm dependencies are required. The dashboard opens at `http://127.0.0.1:8765/` and serves the latest verified build on `http://127.0.0.1:4173/`. Run Gate 1 when no verified build exists. Passing Gate 1 preserves a separate copy of the build, so work in the current checkout cannot replace the game being served.

The dashboard shows the backlog, generated prompts, run and gate logs, CLI status and reported quotas, local assets, hardware observations, and game status. Opening it restores the SQLite state. The queue starts paused on first use. Queue one of the registered tasks and choose **Resume** to start. **Pause** interrupts a bounded task and preserves the worktree and any saved CLI session. **Emergency stop** also blocks integration until resumed. `automation/launchers/` contains disabled Task Scheduler and launchd examples. OS sign-in startup remains unconfigured and can be configured separately after approval.

## Queue and evidence

```sh
python -m automation status
python -m automation probe
python -m automation prompt automation-smoke
python -m automation enqueue automation-smoke
python -m automation resume
python -m automation run --max-tasks 1
python -m automation log 1
python -m automation integrate automation-smoke
python -m automation pause
```

The dashboard runs queued work while it is open and resumed. The terminal `run` command is useful with the dashboard closed. Task definitions live in `automation/tasks.json`. Each defines permitted paths, inputs, dependencies, provider preference, effort, timeout, priority, attempt cap, and verification. The highest-priority eligible task starts first. Dependents wait for a completed predecessor. Two independent tasks can run concurrently when they have disjoint file scopes, use separate providers, and the machine reports at least 3 GiB of available RAM and four logical CPU cores. Otherwise the controller runs one task at a time. Verification and integration are serialized.

A failed check or official CLI permission denial pauses the queue. **Stop task** and **Restart task** work at task level and preserve the attempt limit. A failed process can retry with another eligible provider. Each provider's cooldown covers its entire set of models and persists across probes or restarts. A paused or interrupted attempt resumes the matching saved CLI session when the logs expose one. Otherwise, the next attempt receives the previous failure details and inspects the retained worktree.

The controller checks the installed official executables and account-backed model evidence. Codex uses the local CLI catalog with ChatGPT sign-in. Antigravity checks `agy models` and `agy usage`. Claude checks `claude auth status` for a Claude subscription. If the CLI does not expose a catalog, the local operator can record an exact Claude Sonnet, Haiku, or Opus model confirmed through their signed-in picker in `automation/runs/claude-models.json`:

```json
[
  {
    "model": "<exact ID shown in the signed-in picker>",
    "display": "<picker label>",
    "account_picker_evidence": "<local evidence reference and observation date>"
  }
]
```

Model routing requires a provider-specific allowlist, a verified account model, and compatible effort. Astro, Astra, Fable, Carbon, and labels containing them are excluded. API-key credentials and common alternate provider routing variables are omitted from the child environment. The controller uses official subscription CLI invocations, with no direct model API calls. Actual provider quota appears only where an official probe reports it. Treat unknown quota and Intel GPU utilization as unknown.

The controller passes scoped permissions for each invocation without editing the user's saved CLI settings. Codex receives a named worktree permission profile with read-only access outside the task's allowed paths and disabled command networking. On Windows it prefers the native MXC sandbox. Claude receives restricted file tools and permits edits only to its assigned paths. Antigravity receives explicit write permissions for those paths, preserves saved Ask and Deny rules, and permits only the exact read-only Git status commands it needs. The shared repository instructions live in `AGENTS.md`. [Codex permission profiles](https://learn.chatgpt.com/docs/permissions) · [Claude CLI permission rules](https://code.claude.com/docs/en/permissions) · [Antigravity CLI permissions](https://antigravity.google/docs/permissions?tab=cli) · [Antigravity workspace rules](https://antigravity.google/docs/rules/)

Worker tasks require a committed baseline. The controller creates a detached Git worktree per task, checks ownership and file constraints, and runs fixed verification commands. Candidate commits remain available for review and integration. Integration requires a clean tracked checkout and uses a fast-forward. If the checkout advanced since the worker started, the controller applies and rechecks the candidate in a separate integration worktree. A conflict leaves the candidate and evidence in their worktrees. Worktrees, prompt snapshots, combined subprocess logs, test output, events, provider observations, and quality-gate records stay local in `automation/runs/`. The controller recovers interrupted bookkeeping on the next worker or verification action. Treat the output and any worker edits as code requiring normal review.

## Quality gates

- `python -m automation verify 0` checks the contracts, manifest file hashes and sizes, and glTF/GLB structure. Browser import and real camera observation remain separate evidence.
- `python -m automation verify 1` runs lint, the unit suite, the build, and the browser suite. The gate log preserves each completed check and identifies the first failure.
- Gate 2 needs a person to play one real camera-controlled six-ball over, observe tracking recovery, and confirm camera exit cleanup. Record the result from actual observation with `python -m automation record-live-camera <evidence.json>`. The JSON requires `observer`, `observed_at` (ISO timestamp with timezone), `device`, `real_camera: true`, `completed_balls: 6`, `swing_and_timing_notes`, `tracking_recovery_notes`, and `camera_exit_notes`. This command preserves the supplied record and attributes the gate to the observer.
- Gates 3 and 4 remain deferred. Their exit evidence includes real device play, measured performance, and an approved scope for expansion.

Run `python -m unittest discover -s tests -p test_automation.py` for the focused controller suite. The suite drives real temporary Git worktrees and a loopback server with a deterministic subprocess fixture. Real model runs appear separately in the dashboard history.

## Recovery supervisor, allowance routing and watchdog

- `automation/recovery.py` classifies each failure (network, auth, quota, timeout, stale worktree, Git conflict, Blender, ownership, verification, permission). Infrastructure failures wait for the cause to clear. Code failures get an ASD-STE100-style correction prompt and a retry, with Claude preferred when its allowance permits. Each distinct failure gets three automatic attempts with backoff. Evidence is saved in `automation/runs/recovery/`. A permission denial is never retried automatically: the task is held for a human.
- `automation/quota.py` routes by provider-reported allowance only. At or below the 10% reserve in any applicable window, a provider gets no new tasks until its allowance recovers. A provider that reports nothing shows **Unknown**, ranks after verified providers and has a bounded hourly budget. Antigravity runs Orchestrator Neon (or Neon/Hydrogen Medium) at medium effort.
- `automation/watchdog.py` (`python -m automation watchdog`) is a separate process. It restarts a dead controller with backoff and an hourly limit, never while a worker is active and never after an emergency stop. `python -m automation checkpoint` tags a known-good state after the regression suite passes. `activate_repair` verifies a repair in an isolated worktree before a fast-forward.
- `automation/permissions.json` is the project-scoped permission policy. Workers keep sandboxed write access to their task paths and a short list of exact read-only commands. Dependency installs, free asset downloads and Colab are recorded as blockers.
- Manual pause and emergency stop stay authoritative: the supervisor resumes only pauses that the automation itself made.
