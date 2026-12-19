# Camera batting and optional phone controller

This branch starts at 6a0da15. Keep the primary device stationary. A second phone can supply rotation and impact feedback. Camera-only play must remain independent.

## Phase 0 measurements

Open Camera → Diag. Fresh counts completed frames under the age limit. Trusted counts only grips accepted by the tracker, before gameplay rejection. Both rates use the previous two seconds, including setup. The download includes visibility counts by MediaPipe landmark index (visibility ≥0.5), missing and low-confidence grips, the last trusted sample age, phone packet rate, round trip and estimated one-way age. Age percentiles use up to 600 recent samples. Unsynchronised packets have no age. The estimate uses the phone's send timestamp and a symmetric-link assumption. Negative ages indicate clock uncertainty. Motion-to-display on the overlay is an estimate only.

No image data is retained by these counters. Landmark recording remains opt-in. Keep logs on the device.

Reproduce the deterministic [baseline](baseline.jsonl) using Node 24 at the phase 0 commit.

```sh
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionBaseline.ts
```

One generated swing per shot and hand per rate, Easy, full movement, full-body tracking. 61 of 72 labels matched, 11 missing, no doubles. Peak-to-label delay includes follow-through. It does not measure inference or input-to-display. The phone fixture injects a known clock difference and 10 ms delay. A 260°/s movement emitted a start despite failing final confirmation.

## Physical validation pending

On each supported host run camera-only first and repeat with the controller. Test both hands. Check 30 seconds still, a 30 cm side step, a 50 cm advance and return, stationary lean, crouch, stride during a drive, rear-foot pull, releasing one hand, blocking, deliberate misses and idle waggles. Repeat in compact framing. Record missing grips and per-joint visibility separately from hit rate. Check cold pairing, controller refresh, connection loss during a delivery and recovery. Measure sudden onset, reversal and impact with a high-speed reference video of the player and display only with consent. Keep all footage local. Synthetic tests cannot close this gate.

## Phase 1 reliability

[Replay results](reliability.jsonl) retain the same camera classifications. The 260°/s phone waggle now produces zero shot starts. The 600°/s swing produces one start and one confirmation. Phone contact requires a trusted camera grip within 300 ms. Phone samples are checked for sequence, timestamp and, when synchronised, age. Old packets remain visible once in diagnostics. A page refresh invalidates calibration and resets the phone clock. Session identifiers separate messages across reloads and do not authenticate a player.

Automatic play waits for the timing test and for fresh motion if a phone was requested. Disconnect to continue camera-only. Camera and controller use the same 84 cm bat. The browser probe uses generated events and an iPhone browser profile to exercise the polling transport. Run it against a private local Vite server with CRICKET_E2E_URL set to its origin.

## Phase 2 first pass on movement

Full body and Easy are the camera defaults. At standard sensitivity, relative hand motion has the same gain on Beginner, Easy and Natural. Existing reach limits and the nominal 50 cm torso scale still apply. Compact retains its amplification. The depth estimator compares torso shape over at least 33 ms when available to reduce false motion from noisy 60 Hz landmarks. Wrists now contribute to framing warnings.

Reproduce the [step replay](steps.jsonl) with Node 24.

```sh
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/movementReplay.ts
```

A generated player moves 30 cm across and 50 cm toward the camera with hands stationary relative to the shoulders. Each pair reports lateral and depth travel in world centimetres after settling. Twelve landscape trials use a level 16∶9 camera. Twelve portrait trials use a 9∶16 camera pitched 12°. Each group covers both hands, 15/30/60 Hz and both availability states of 3D landmarks.

In four level 60 Hz cases the previous estimator reported zero forward travel. The revised estimator reports 50–51 cm. In 18 trials with a visible grip the largest error in the rounded results was 3 cm per axis. In the other six the left-handed pose moved both wrists beyond the portrait crop (projected horizontal positions around 105% and 106%). The tracker withheld the grip. None of the 24 trials triggered a swing. These are simulated projections and exclude inference, rendering and human variation.

Browser checks exercise polling and WebSocket pairing using synthetic events in Chromium. The phone relay runs in development and LAN preview. A static deployment needs separate relay infrastructure.
