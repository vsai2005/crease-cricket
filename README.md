# CREASE · Motion Cricket

A local browser cricket prototype and supervised development control room. The game has a fictional 3D stadium, procedural athletes, seeded six-ball batting, Rapier wicket collision, timing feedback, six assisted shot poses, results/reset, and a local MediaPipe Lite motion pipeline. Production character animation and human motion accuracy remain provisional.

## Start

Windows: double-click **Start-Cricket.bat**. macOS: run `chmod +x Start-Cricket.command` once, then open **Start-Cricket.command**. The launcher opens the local dashboard at **http://127.0.0.1:8765**. Use **Play latest build** after verification. No OS autostart is enabled.

For a fresh checkout, install Node.js, Git and Python 3.12+ from their official sources. Run:

```sh
npm ci
npm run build
python -m automation serve --open --game
```

For development, `npm run dev` serves the game on the local URL printed by Vite. Choose **Step onto the pitch**, select manual input, and start. Press **Space** or tap the pitch to swing. Keys **1–6** select the shot. **Escape** pauses/resumes. Use camera input for air batting; grant permission, hold a steady stance to calibrate, then start. Gentle movement is enough. Camera frames are processed locally. The current camera loop needs human playtesting before Gate 2 can pass.

## Agent controller and recovery

```sh
python -m automation status
python -m automation probe
python -m automation enqueue playable-review
python -m automation resume
python -m automation run --max-tasks 1
python -m automation pause
python -m automation stop
```

SQLite, generated prompts, logs, agent sessions and isolated Git worktrees are retained under **automation/runs/**. Keep that directory to preserve local execution history. Restart with the same launcher after sleep/shutdown; the controller detects interrupted tasks and retains edits. It resumes a saved provider session when supported, or restarts with saved context and remaining retry budget. It does not repeat verified tasks or work while the computer is off. Use dashboard stop/retry controls for failed workers. Integration is serialized and checks permitted paths before applying changes.

Only authenticated official CLIs are used. Exact approved models come from provider evidence. Astro/Astra/Fable/Carbon and detected aliases are denied. Quota information is displayed when exposed; unknown quotas remain unknown. Provider limits pause that provider without paid API fallback. Permissions are scoped; no global permission or sandbox bypass is used. See [automation documentation](docs/automation.md).

## Verify

```sh
npm test
npm run build
python -m unittest discover -s tests -p "test_*.py"
python tools/validate_assets.py
```

Browser tests use installed Chrome. Set `CRICKET_E2E_MANAGED=1` to launch an isolated Vite test server, then run `npm run test:e2e`. For a frozen production server set `CRICKET_E2E_URL` to its loopback URL. `node apps/motion-lab/smoke.mjs` checks real inference with Chrome's synthetic camera (not human movement). See [test report](docs/TEST_REPORT.md) for observed results and open gates.

## Assets and compute

Runtime files are in public/assets; originals stay in assets/originals. Original backups are excluded from ordinary Git; retain them locally or rerun the acquisition script. `tools/build_assets.py` runs in headless Blender with two threads. `tools/asset_pipeline.py` prepares imported assets; `tools/validate_assets.py` validates actual glTF bytes. See [asset manifest](docs/ASSET_MANIFEST.md) and assets/manifest.json for rights, hashes and provisional status. Drag/zoom the actual GLBs with `/?asset=stadium`, `/?asset=athlete`, or `/?asset=equipment`.

Colab is optional and currently unused. The included 200 CU/month is not 200 GPU hours. Unknown balance blocks dispatch; Windows support of the installed official CLI is a documented limitation. No additional spending, training, cloud inference, production deployment or new paid service is enabled. See [GPU budget](docs/GPU_BUDGET.md) and tools/colab_jobs.py.

Architecture and gate requirements: [BLUEPRINT](docs/BLUEPRINT.md). Resume context: [HANDOFF](docs/HANDOFF.md).
