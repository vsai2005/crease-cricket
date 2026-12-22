# Camera batting verification · 20–21 December 2026

All measurements used generated data on the development Mac. The second phone is optional. No physical camera or motion sensors were used.

## Rendering and contact

- At 275b158 the reach solver rebuilt the whole skeleton 784 times for 144 poses, up to 13 times for one pose. After f2a481a the same sequence needed 288 rebuilds, at most two per pose. The largest difference in any measured coordinate across pelvis, head, feet and hands was below 1e-12 m. This compares calls to poseBatterBody, which can run twice for grounding in a single draw.
- The reach comparison alternated right and left hands with angle nπ/18 for n from 0 to 143. Grip coordinates were (±0.7 sin a, 1.1 + 0.65 cos a, 0.45 + 0.55 sin a) and blade direction was normalized (0.1, −cos a, sin a). The regression test in tests/cameraReach.test.ts exercises all 36 angles on each hand.
- The display now blends angular corrections while keeping an 84 cm blade. At 120 Hz the first sample of the generated reversal previously measured 45.5 cm. Tests cover 24, 30, 60 and 120 Hz. Collision still uses the measured trajectory.
- At 90 ms before a committed hit, the test with a ball four metres away previously moved the grip 2.027 m. The visual correction now moves it 21 cm in that scenario. Maximum displacement is 42 cm before blending. A distant ball may consequently remain visibly separate from the bat. A glancing impact uses the closest part of the blade. These are tuning choices for live review.
- The previous delivery's impact and hit pause are cleared when a ball starts. A soft block has a shorter pause and a lighter vibration request than a drive. Reduced motion also suppresses the edge wobble.

## Phone

The final assisted swing estimate adds measured camera hand travel to the gyro direction only when the samples are fresh and trusted. The contribution is capped at 15% of rotational speed and 2 m/s. It cannot initiate a shot. Natural mode still needs physical contact. Changing controller or recalibrating clears the previous collision segment.

Chrome profiles for iPhone 13 and Pixel 5 passed pairing, reload, recalibration and impact messages. The Android profile checks the requested pulse sequence with a stub. The iPhone profile checks the visible fallback. A separate generated player test switched from a phone angle to camera control and back. Trusted samples continued from 31 to 39 to 51 with no page errors. Browser emulation cannot establish vibration strength, actual Safari compatibility or sensor accuracy.

## Performance limits

One generated delivery per build, Performance setting, 1280 × 720 headless Chrome, GPU delegate. The earlier browser closed after the delivery timing was logged and before the over history check completed. The later run completed that check at a one-minute load average of 36.4. The runs were on different days under different loads. They do not establish a reliable improvement.

| Build | Trusted poses/s | Scene draws/s | Median trusted age | Longest draw gap |
|---|---:|---:|---:|---:|
| 275b158 | 8.1 | 22.2 | 209.8 ms | 144 ms |
| c06a080 | 9.7 | 18.1 | 168.9 ms | 157 ms |

The 14 trusted poses/s target remains open. A draw measures renderer execution, not actual display presentation. Compare multiple deliveries on an idle machine before changing device defaults. For physical acceptance, check right and left handed strokes in both camera modes on a propped phone, laptop and desktop. Include late cuts, blocks, full drives, foot lift, camera occlusion, phone disconnection, impact feel and sustained play on battery.

## Repeat locally

Use the generated avatar fixture described in README.md. On a local Vite development server run tools/iphoneprobe.mjs and tools/cameraPlay.mjs with Node, one at a time. On the built preview run tools/cameraMirror.mjs with PORT set to the preview port. For a three-ball measurement run `node tools/cameraPerformance.mjs --match --three`. Set CRICKET_E2E_URL to the relevant loopback URL for the pairing, play and delivery checks.

## Follow-up checks

The Chrome stadium check now includes the first frame of a generated 5 cm sideways step with 3.5 cm of lift. The stadium's second foot lock originally kept both displacements below 0.001 mm. Deferring to the camera tracker's existing lock restored the full 5 cm and 3.5 cm, with less than 0.001 mm of drift on the planted side. The ordinary animation lock still handles feet outside camera tracking.

The frame pacer follows sustained refresh changes in camera mode. Tests exercise 30→60, 60→120, 120→90, 90→60 and 60→144 Hz. Each synthetic case produced 60 scheduled draws over two seconds at a 30 Hz cap after settling. That measures scheduling only.

## Delivery measurements at 4c28e3c

Trials ran serially in the order shown. All used the same 640 × 480 generated clip and match seed. The 320 and 240 settings refer to model input width. Sample timing within the loop and background load varied. Values in each cell are in ball order. The load column reports the one-minute load average near each ball's end.

| Trial | Trusted poses/s | Draws/s | Median trusted age (ms) | Median model (ms) | Max gap (ms) | Load |
|---|---|---|---|---|---|---|
| GPU 320 | 6.2, 6.9, 9.1 | 19.3, 20.8, 22.8 | 172.8, 189.5, 180 | 79.2, 96.5, 71 | 235, 170, 83 | 21.8, 24.2, 22.8 |
| CPU 320 | 5.5, 5.3, 8.8 | 26.6, 22.6, 24 | 219.8, 204.2, 147 | 131.7, 150.8, 101.2 | 94, 90, 52 | 22.1, 20.3, 27.3 |
| GPU 240 | 10.6, 9.4, 10 | 28.7, 18.8, 23.7 | 151.4, 131.6, 143 | 80.6, 63.9, 86.1 | 68, 242, 72 | 17.1, 15.6, 14.2 |
| GPU 320 repeat | 9.1, 10.1, 10.9 | 28.9, 28.7, 28.7 | 135.9, 134.1, 140.6 | 71.4, 86.7, 84.7 | 65, 48, 50 | 14.2, 12.4, 11.1 |

Append `--cpu` or `--small` to the three-ball command for the alternative configurations. The 320-pixel GPU repeat matched or exceeded the smaller input on two deliveries and showed shorter maximum draw gaps on all three. The load fell over the experiment. The default remains GPU at 320 pixels on this evidence. None of the 12 deliveries met the target of 14 trusted poses/s.

## Setup and recognition

The browser check in `tools/cameraHost.mjs` uses the generated video on a local production preview. The iPhone 13 profile showed the existing portrait rotation notice, then entered camera-only practice in landscape at 750 × 342. The Pixel 5 landscape profile entered at 802 × 293. Both showed a live body and bat without a linked controller, had zero horizontal page overflow and ended the video track on exit. These were Chromium profiles at device scale factor one. The game screen still requires landscape on narrow phones. The phone controller is separate.

The framing message now directs movement relative to the mirrored preview. Setup can show the warning before play starts. In the synthetic movement replay 18 of 24 cases retained visible hands. The six remaining left-handed portrait scenarios lost hand visibility during a diagonal step. The tracker withheld those poses and no movement test triggered a swing.

The camera replay, baseline, stress and holdout outputs matched the saved fixtures exactly. The baseline labelled 72/72 correctly. The stress and holdout results were 827/864 and 793/864. Dim footage still produced a loft label on a straight stroke. These label counts do not establish ball contact accuracy. The final isolated suite passed 1,106 tests with 9 skipped. Build and lint passed.
