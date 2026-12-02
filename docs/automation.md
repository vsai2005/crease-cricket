# Local cricket controller

The Python controller runs the cricket development task queue, localhost dashboard, and verification commands. It uses the standard library, an on-disk SQLite database, one worker, and existing official CLI subscriptions. The game's Vite and Node dependencies live in the main checkout.

## Start

Double-click **Start-Cricket.bat** on Windows or **Start-Cricket.command** on macOS. From a terminal, run `python -m automation serve --open --game`. Python 3.10 or later, Git, Node, and the installed project's npm dependencies are required. The dashboard opens at `http://127.0.0.1:8765/`, and the game runs on `http://127.0.0.1:4173/`. The game launcher uses Vite preview when a built `dist/index.html` exists and starts the local development server when it does not. Run Gate 1 to verify the checkout and produce a production build.

The dashboard shows the backlog, generated prompts, run and gate logs, CLI status and reported quotas, local assets, hardware observations, and game status. Opening it restores the SQLite state. The queue starts paused on first use. Queue one of the registered tasks and choose **Resume** to start. **Pause** interrupts a bounded task and preserves the worktree and any saved CLI session. **Emergency stop** also blocks integration until resumed. The Windows launcher and macOS launcher leave OS sign-in startup unconfigured.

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

The dashboard runs queued work while it is open and resumed. The terminal `run` command is useful with the dashboard closed. Task definitions live in `automation/tasks.json`. Each defines a permitted path boundary, objective, inputs, dependencies, provider preference, effort, timeout, priority, attempt cap, and verification checks. The controller selects the highest-priority eligible task. Dependents wait for a completed predecessor. A failed check pauses the queue. A failed process can retry with another eligible provider. Each provider's cooldown covers its entire set of models and persists across probes or restarts. A paused or interrupted attempt resumes the matching saved CLI session when the logs expose one. Otherwise, the next attempt receives the previous failure details and inspects the retained worktree.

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

Worker tasks require a committed baseline. The controller creates a detached Git worktree per task, checks that no worker-created commits, staged files, deletions, links or out-of-scope files enter the candidate, and runs fixed verification commands. Candidate commits remain available for review and integration. Integration is serialized, requires a clean tracked checkout at the candidate's base, and uses a fast-forward. A stale or conflicting candidate remains in its worktree. The controller never changes another checkout to resolve a conflict. Worktrees, prompt snapshots, combined subprocess logs, test output, events, provider observations, and quality-gate records stay local in `automation/runs/`. The controller recovers interrupted bookkeeping on the next worker or verification action. Treat the output and any worker edits as code requiring normal review.

## Quality gates

- `python -m automation verify 0` checks the contracts and readable asset manifest. Its result remains partial until asset import and camera evidence exist.
- `python -m automation verify 1` runs the build, unit suite, and browser suite. The gate log gives the first failing command or the passing output.
- Gate 2 needs a person to play one real camera-controlled six-ball over, observe tracking recovery, and confirm camera exit cleanup. Record the result from actual observation with `python -m automation record-live-camera <evidence.json>`. The JSON requires `observer`, `observed_at` (ISO timestamp with timezone), `device`, `real_camera: true`, `completed_balls: 6`, `swing_and_timing_notes`, `tracking_recovery_notes`, and `camera_exit_notes`. This command preserves the supplied record and attributes the gate to the observer.
- Gates 3 and 4 remain deferred. Their exit evidence includes real device play, measured performance, and an approved scope for expansion.

Run `python -m unittest discover -s tests -p test_automation.py` for the focused controller suite. The suite drives real temporary Git worktrees and a loopback server with a deterministic subprocess fixture. Real model runs appear separately in the dashboard history.
