# Free-Style mode (phone as bat): research and plan

Status: research done 2026-12-06; phases 1-2 implemented as a LAN prototype (see "Implemented" at the end).
Needs human validation with a real phone. Nothing here is measured on a phone yet.

## 1. Verdict on the proposal

The proposal is sound in direction, with three corrections from an engineering and game-design view:

1. **Biggest early win is timing, not position.** The phone's gyroscope reports rotation rate ~60-100 times a second
   with tens of ms of latency, against the camera's ~10 poses/s at ~120 ms. A swing's *moment* (peak angular speed)
   is therefore far more precise from the phone than from the camera. That directly attacks the problem players hit
   today ("I swing on time but it is late"). Bat *direction* is the second win; bat *position* stays the camera's job.
2. **Do not integrate accelerometers for position.** Double-integrating phone acceleration drifts by decimetres within
   a swing (golf IMU studies report 30-60 cm trajectory errors, ~17 cm only with strong constraints). Position comes
   from the camera wrist/grip (MediaPipe); the phone gives orientation and timing. This is the correct split.
3. **Phases 4-5 of the proposal (free physics, IK) are mostly already built here.** The engine already has live
   swept bat-ball contact, an impact model, IK for the batter's hands/arms, and Easy/Beginner assists. Free-Style
   reuses them; the new work is the phone link, orientation mapping, fusion and calibration UX.

Difficulty ratings in the proposal are reasonable. Revised effort for *this* codebase:

| Version | Effort |
|---|---|
| Phone link + bat follows phone rotation + phone swing timing (phases 1-2) | 1-2 days (done as prototype) |
| Camera grip + phone orientation fusion, bat-face angle, polished pairing (phase 3) | 3-5 days |
| Free-form shot physics tuned for phone input (phase 4) | 1-2 weeks |
| Character follows the phone bat convincingly (phase 5) | 1-2 weeks |
| Internet play (phone and laptop on different networks), store-quality UX | 2-4+ weeks |

## 2. Technology choices (with reasons)

| Need | Choice | Why |
|---|---|---|
| Phone rotation | `deviceorientation` (alpha/beta/gamma -> quaternion) | Works on Android Chrome and iOS Safari. iOS 13+ needs HTTPS and `DeviceOrientationEvent.requestPermission()` from a tap (MDN). Call it directly in the tap handler (WebKit bug 269706: a worker round-trip loses the gesture). |
| Swing speed / timing | `devicemotion` `rotationRate` (gyro, deg/s) | Raw gyro, high rate, no fusion lag. Same permission (`DeviceMotionEvent.requestPermission`). |
| Later upgrade | Generic Sensor `RelativeOrientationSensor({frequency: 60})` on Chrome Android | Quaternion directly, no magnetometer (no compass jumps near laptops/speakers). Feature-detect; fall back to deviceorientation. |
| Phone -> laptop link | WebSocket relay on the LAN preview server (no dependency, ~100 lines) | Simplest robust option; Roll It / WebGyro-style projects use WebSocket. LAN round trip is a few ms. WebRTC data channel (unordered, no retransmit) is the upgrade if needed; it also removes the relay hop. |
| Clock alignment | NTP-style ping/pong over the link, minimum-RTT sample | Phone timestamps -> game clock, so every sample is placed at its true capture time (same latency compensation the camera uses). |
| Physics, rendering, IK | Existing engine (swept contact), Three.js, existing IK | Already built and tested. Rapier is already a dependency if a rigid-body bat is ever needed. |
| Unity | Not now | The web stack covers the prototype; revisit only for a native premium app. |

## 3. Coordinate mapping (the part that is easy to get wrong)

- deviceorientation gives the phone's rotation in an Earth frame (east, north, up): R = Rz(alpha) Rx(beta) Ry(gamma).
- **Bat axis = phone +Y** (top of the phone = toward the blade when gripped like a handle).
- **Calibration pose**: hold the phone like a bat and point it at the screen (= toward the bowler: the game camera
  sits behind the batter, looking down the pitch). That fixes the heading: screen-forward -> game -z,
  room-right -> game +x, up -> game +y. A proper rotation (checked: right x up = -forward), so no mirroring, and
  left-handers need no special case.
- Phone roll about its long axis = bat-face angle (phase 3), not used for direction.
- Drift: deviceorientation's alpha can drift or jump (magnetometer). Recalibrate on demand (button / phone tap) and,
  later, re-anchor heading automatically whenever the bat is at rest in the stance.

## 4. Phases (for this codebase)

1. **Phone controller (done)**: `phone.html` page, permission flow, 60 Hz orientation + gyro stream over a LAN
   WebSocket relay with a 4-digit room code, clock sync, validation and rate limits.
2. **Virtual bat (done)**: in camera play with a linked phone, the bat's direction follows the phone, its grip
   follows the camera (fallback: the neutral stance grip); bat samples feed the existing live contact and render
   path at the phone's rate; swings detected from the gyro feed swing-to-hit (Beginner/Easy) with phone timing.
3. **Sensor fusion**: complementary filter between camera bat direction (absolute, slow, noisy) and phone direction
   (fast, drifts in heading) to remove heading drift; bat-face angle from phone roll; latency-aligned camera grip
   (interpolate the grip at each phone sample's capture time instead of using the latest).
4. **Free-form shot physics**: drive the impact model with phone bat speed (angular speed x lever arm) and bat-face
   normal for direction, edges from face angle + contact offset; tune with recorded swings.
5. **Character**: IK targets from the fused bat (hands on the handle, elbows from the camera), keep the existing
   animation layer for feet/body.
6. **Integration and polish**: QR pairing, reconnect, battery/screen-wake lock (`navigator.wakeLock`), haptic on
   contact (`navigator.vibrate`, Android), internet play via WebRTC + a signalling service.

## 5. Risks and how they are handled

| Risk | Mitigation |
|---|---|
| iOS permission denied / not asked | Ask from the Start tap; explain; retry button. |
| Compass jumps (alpha) near metal/speakers | Gyro-based swing timing does not use the compass; recalibrate button; phase 3 heading fusion. |
| Phone drops / sleeps | Wake lock; game falls back to camera-only bat when no phone sample for 300 ms. |
| Untrusted network input | Relay accepts only small text frames, per-socket rate limit, rooms are isolated; the game validates every number and clamps. LAN-only (dev/preview server); the static Render site has no relay. |
| Phone slipping from the hand | UX: wrist strap advice; Beginner keeps working with small swings. |
| Latency budget | Phone sample ~10-30 ms + LAN ~5 ms vs camera ~120 ms: phone timing is the primary swing signal when linked. |

## 6. Resources

No model training, GPU, paid API or extra hardware. Needs a phone on the same Wi-Fi as the laptop and the LAN HTTPS
preview (`npm run mobile`). Physical testing is the real cost.

## Sources

- MDN: DeviceOrientationEvent.requestPermission(), DeviceMotionEvent.requestPermission(), Device orientation events
- WebKit bug 269706 (permission lost after a worker round-trip)
- caniuse: DeviceOrientationEvent.requestPermission (iOS Safari 14.5+)
- W3C Orientation Sensor (RelativeOrientationSensor, quaternion order [x, y, z, w]); Chrome "Sensors for the web"
- web.dev "Roll It"; WebGyro; Syncopath (WebSocket setup + WebRTC data); BlogGeek "WebRTC in gaming"
- arXiv 2508.01110 (native cross-device motion, ~70 ms one-way); golf swing IMU studies (Nature Sci. Rep. 2024,
  arXiv 2606.22876): 30-60 cm drift, ~17 cm with constraints

## Implemented (phases 1-2 prototype)

See the "Free-Style" section of docs/HANDOFF.md for files, tests and how to try it.
