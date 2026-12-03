# Phone motion-tracking acceptance test

Server (HTTPS, LAN only, not public): `npm run mobile` (production build + preview; recommended, no live-reload socket) or `npm run dev:mobile` (dev server) → https://192.168.29.200:45174/
(The IP is this PC's Wi-Fi address at the time of writing; if it changes, regenerate `certs/` with the new IP in `certs/openssl.cnf` and restart. The self-signed cert is valid 30 days and is git-ignored.)

## Open on the phone
1. Phone on the **same Wi-Fi** as the PC (not mobile data, not a guest network with client isolation).
2. Open `https://192.168.29.200:45174/` in Chrome (Android) or Safari (iOS).
3. A certificate warning is expected (self-signed). Android Chrome: *Advanced → Proceed*. iOS Safari: *Show Details → visit this website*.
4. Tap **Quick match**, set **Control mode = Camera · air batting**, pick batting hand and movement mode (Compact is easiest on a phone), tap **Set up camera**, **Enable camera**, allow the permission prompt.

## Calibration
1. Prop the phone upright or in landscape against something steady, front camera facing you, at about chest height.
2. Stand 2–3 m away so shoulders, hips and both hands are in frame (ankles too for Full body).
3. Hold your hands together at waist height and stand still until the calibration bar reaches 100% (target < 15 s). Then tap **Face the first ball**.
4. Swing smoothly through the ball line. Do not move the phone.

## Diagnostics and recording
- Tap the **Diagnostics** button on the right edge. It shows: tracking state and confidence, last recognised shot (with power and direction), game FPS and pose FPS, inference ms, frame age, latency estimate (frame age + inference; target ≤ 115 ms), dropped frames.
- Choose **Intended shot** before a swing; the panel tallies recognised-vs-intended (`Match x/y`). Leave it on `none` to skip the tally.
- Every swing, status change and a 5-second summary are saved **on the phone only** (browser localStorage; nothing is uploaded). **Download log** saves a JSON file to the phone's downloads; **Clear** empties it.
- Hide the panel with `?diag=0` on the URL.

## Pass criteria
See `docs/HUMAN_TEST.md` (calibration < 15 s, ≥ 90 % shot match, ≥ 95 % direction, tracking-loss pause/resume, latency ≤ 115 ms, ≥ 30 FPS, false triggers < 1 per 5 min).

## What has and has not been verified
- Verified: HTTPS on the LAN IP serves the app; in desktop Chrome phone emulation (Pixel 7 landscape, iPhone 13 portrait and landscape) the page is a secure context, getUserMedia, WebAssembly, Workers and WebGL2 exist, the pose model loads and the diagnostics panel renders.
- Not verified: real iOS Safari or real Android Chrome, a real person on a phone camera, real phone performance. The latency/FPS numbers seen in emulation (e.g. inference ~176 ms) came from software rendering on the PC and say nothing about phone speed.

## If the model will not load on the phone
The camera card now shows the loading stage and a seconds counter (e.g. `Loading the pose model (background worker). 7 s`). If the worker fails (typical on iOS Safari with a self-signed cert) the message says `Worker unavailable (...)` and loads on the main thread instead. Tap **Diagnostics** to see the engine (`worker` / `main-thread`) and the last status message. Send me that text if it still fails.

## Position guide and auto-start
On the camera screen a large banner says where to stand (`Move back a little`, `Move a little closer`, `Step a little to your left/right`, `Move back so your feet are in view`, `Bring both hands together…`, `Too dark…`) and speaks it aloud if sound is on. When you are in place it turns green (`Perfect. Hold still…`); when calibration finishes the game counts 3-2-1 and bowls the first ball. Untick **Start automatically when I am in position** to use the button instead. Thresholds live in `GUIDE_LIMITS` (apps/web/src/guideRules.ts) and are unvalidated starting values: tell me if it asks you to move when you are already fine.

## Motion SDK V2 (current)
No stance needed: stand comfortably anywhere in view, facing any way, hands visible; ready in ~1-2 s after the model loads. Setup: **Bat control** Easy (default, forgiving) or Natural (your real bat path only), **Session** Free bat (no deliveries) to practise. The camera preview shows your tracked skeleton and the estimated bat (orange). Settings: Motion sensitivity. Test: move the bat up/down/sideways/scoop and stop halfway; the 3D bat should follow immediately; then play deliveries.
