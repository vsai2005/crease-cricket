# Source requirements

Source: all 21 pages of `Cricket_Game_Master_Blueprint_v4.2.pdf`, extracted in `blueprint.txt`. The user's master execution instructions supersede assumptions about existing media, assets, recordings and training. No image/video production workstream. Zero additional spending. No deployment or automatic OS startup without approval.

## Product and presentation (pages 1–5)
Browser-first solo batting; six legal deliveries and practice. Single device first. Launch → setup → camera permission → handedness/movement → calibration → over → results/retry. Air batting by default. Compact/seated and full-body modes. Stable third-person view. Manual input isolates physics. Navy #0B1426, royal blue #1649B8, orange #FF7A18, gold #FFCA65, ice #F4F7FA, graphite #182129. Fictional stadium, team and athletes. High contrast; distance-readable HUD; text plus color; keyboard menus; audio toggle; reduced motion and text sizing. No touch shot controls required in camera play.

## Assets and animation (pages 6–9, 19–20)
Acquire one legal shared character rig and equipment kit; create missing cricket objects procedurally. Exact licenses and original files must be retained. Inspect topology, metre scale, orientation, UVs, rig, textures and triangle counts. GLB export and measured runtime costs. Originals separate from optimized runtime. Shared bone/node naming. Ready, backlift, downswing, impact, follow-through, reset first; six shot clips only after reliable core. Procedural animation is permitted by current instructions; no external recordings required. Promotion is not animation evidence. Placeholders remain provisional.

## Package boundaries (pages 10–14)
`apps/web`: React/TypeScript/Vite/Three.js game. `apps/motion-lab`: calibration, replay and diagnostics. `packages/motion-sdk`: typed timestamped events and capabilities. `packages/pose-engine`: MediaPipe Lite adapter, capture, worker and frame freshness. `packages/motion-core`: calibration, smoothing, confidence, tracking and kinematics without cricket dependencies. `packages/cricket-motion`: intentional swing and shot rules. `packages/cricket`: Rapier collision plus custom deterministic fixed-step ball/scoring authority. `packages/animation`: contact/release markers and shared pose sampler. `packages/ui`, `packages/telemetry`: shared controls/local diagnostics. IndexedDB persistence and versioned PWA cache. No training initially; no ordinary webcam uploads. One model active. Inferred depth/power are arcade estimates, not physical measurements.

Input pipeline: camera → pose adapter → motion core → cricket recognition → typed events → authoritative game. Drop stale frames. Check confidence, ordering and expiry. State machine: idle → ready → backlift → downswing → impact → follow-through/cooldown. Tracking loss safely pauses unresolved delivery. Stop camera tracks on exit/background/error. Explicit ready check before resume.

## Gameplay (page 12)
Metre scale; 20.12 m pitch. Seeded line/length/speed. Fixed step gravity, restitution/friction, swept wicket collision. Virtual timing window determines miss/edge/good/perfect. Motion supplies intent; it cannot mutate the ball directly. One score mutation per delivery. Simplified runs, boundaries and wickets documented; not full cricket law simulation. Six balls then results/reset. Deterministic delivery and swing replay within numeric tolerance. Animation impact and bowler release markers align with engine events.

## Milestone dependencies (pages 15–18, 21)
Gate 0: contracts, controller, authenticated agents, lawful kit, actual stadium/hero GLB imports and camera spike. Gate 1: repeatable manual six-ball over, physics/scoring/reset and automated tests. Gate 2: calibration, reliable intentional swing, actual live-camera over and recovery. Gate 3: six shots, animation quality, premium scene/HUD/audio, profiling and representative device checks. Gate 4 only after core evidence: first person, extra grounds, pairing/networking and optional ML. Gate completion requires evidence, not implementation claims.

## Proposed performance targets — unachieved until measured
Swing F1 ≥95%; six-shot macro F1 ≥90%; direction ≥95%; pose processing ≤35ms; camera-to-display ≤115ms at 30FPS (aspirational 75ms at 60FPS); render ≥30FPS; calibration <15s; false triggers <1/5min ordinary movement; 30min thermal/stability run. Participant-held-out evaluation and real movement required. Synthetic fixtures verify software only. Cloud GPUs do not establish consumer gameplay performance. Initial hardware: i5-10210U, Intel UHD, ~7.84 GiB usable RAM. Conservative parallelism; GPU work only when justified.

## Later/conditional
MediaPipe Full or MoveNet only after failures measured. Causal TCN/GRU/LSTM and ONNX only after approved training need, consent and held-out data. Supabase, WebRTC, Trystero, TURN, phone pairing deferred. No paid APIs or infrastructure. GPU allowance 200 compute units/month, not hours. Local orchestration cannot run while powered off.
