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

## Phase 2 joint tracking

Visible 3D shoulder, elbow and wrist landmarks guide the arm bends. Hip, knee and ankle landmarks guide the legs. Each bend comes from the joint's offset from the line between its two neighbours. A 45 ms smoothing constant limits jitter. Low visibility, an almost straight limb, missing 3D data or a large reversal leaves the anatomical solver in control. The hands and planted feet keep their existing targets.

## Phase 3 grip

The top hand owns the bat when the hands separate by an estimated 32 cm. The lower hand returns below 23 cm. These are provisional thresholds derived from the existing animation release distance. When the top hand disappears during release the tracker withholds the bat. Both hands are tested. A camera still estimates blade angle from forearm and hand direction.

## Phase 4 pairing

Choose Camera in Quick match. Enable the camera to play alone. To pair a controller, use the optional phone button on the camera screen, scan the room link from a second phone on the same network and grant motion access. The game must acknowledge actual sensor samples before the phone allows calibration. Hold the phone level, pointing its top toward the game screen. Use gentle movements in a clear space. A static site needs a separate relay. Use a trusted secure origin accessible from both devices.

## Phase 5 sensor timing

The bat uses the camera grip and phone rotation. The grip and crease use the same capture-time history. Each interval starts at the previous interpolated position so a frame-rate change keeps the handle continuous. Camera smoothing can add up to one previous frame interval. A break in trusted tracking clears the history. Clock synchronisation assumes roughly symmetric network delay. A single camera and rotational sensors cannot directly measure precise bat position.

## Phase 6 impact

A delayed phone swing uses the engine's timeline for its predicted peak. Natural mode still relies on physical contact. The phone shows Contact or Edge and, where supported and enabled, requests a single pulse or two shorter pulses. Expired or repeated impact messages are ignored. A successful request to a browser vibration API cannot establish physical response.

## Phase 7 verification

Use a dedicated Vite development server for the phone probe. The probe attaches a test hook to the browser's sender to trigger impact messages without needing a delivery. These commands use synthetic sensor events and a fake webcam.

```sh
export CRICKET_E2E_URL=http://127.0.0.1:45184
node tools/iphoneprobe.mjs
node_modules/.bin/playwright test tests/e2e/cameraUsage.spec.ts --workers=1 --reporter=list
```

The human acceptance checks above remain open. Record each run by host, browser, camera aspect, frame rate, batting hand, room lighting and controller. Check camera-only and paired mode separately. Include an extra pass after a screen lock and after disabling vibration. On portrait hosts, check that both hands are visible at the end of a stride. Record exactly which shots the game missed and compare the player's intended timing with the verdict.

### Local verification on 19 December 2026

- Lint and production build passed. Vite flagged large bundles.
- The single-worker Vitest run with a 30 s default timeout recorded 1,019 passing, nine skipped and one failing. The existing 30-over performance check measured 0.268 ms per step against a 0.25 ms limit during concurrent checks. The same test passed alone with its original threshold.
- Five Playwright camera lifecycle checks passed. Manual play requested no camera resources. Leaving through the lobby, settings, hidden tab and pagehide ended the simulated camera track.
- The Chromium iPhone 13 and Pixel 5 profiles passed pairing, refresh, recalibration, visual edge and contact cues, and disconnect. A mock vibration API received the two expected patterns on the Pixel profile. Physical vibration remains unverified.
- Replaying the steps produced the same results as steps.jsonl. The synthetic swing replay still matched 61 of 72 labels, with 11 missing and zero duplicate labels. A missing label does not establish whether the physical collision model registered a hit.

## Follow-up checks

See the [20 December automated refinement report](refinement/README.md) for the latest tracker changes, limitations and measurements.
