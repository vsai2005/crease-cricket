# Camera batting · head and shoulder tracking

Generated landmarks only. The player starts facing the camera at 2.6 m. Both ears disappear from 2.25 to 2.75 seconds while the eyes and nose stay visible. At 3 seconds the player starts a 36 cm step, 28 cm crouch, 40° shoulder turn and 20° nod over 300 ms.

| Samples per second | False nod near 2.5 s before | After | Nod at 4 s before | After |
|---:|---:|---:|---:|---:|
| 8 | 39° | 0° | 2° | 18° |
| 10 | 44° | 0° | 6° | 18° |
| 15 | 50° | 0° | 18° | 18° |
| 30 | 50° | 0° | 18° | 18° |
| 60 | 50° | 0° | 18° | 18° |

The baseline was ad13191. Values are rounded to whole degrees at the first sample at or after each timestamp. After the change, all five rates gave a 35 cm step, 27 cm crouch and 38° shoulder turn at 4 seconds. These are settled measurements. They do not measure latency, frame rate or accuracy with a live player.

Eye and nose positions can steer turns and tilts but cannot reliably reproduce the pitch measured from ears and nose. The tracker holds the last pitch for a second during ear loss, then relaxes it. Initial neutral learning is limited to 15 samples within half a second of the first reliable reference.

## Repeating the checks

- Run `npm test -- tests/cameraMirror.test.ts` for the generated sequence, missing hips, prolonged ear loss and both batting hands on the shipped skeleton.
- Run `npm run build`, start a local Vite preview on port 4173 and run `node tools/cameraMirror.mjs` with Chrome installed. Set PORT to use another preview port. The browser blocks camera capture and drives the stadium pose and gaze functions directly. Each state settles for 35 simulated frames. The head must match the requested turn within 0.001 radians when tracked, briefly estimated or recovered. During loss it must turn away from that pose by at least 0.1 radians toward an automatic target.

The Chrome check passed between balls and during a simulated delivery with a fixed ball position. The measured error was zero after settling in tracked, estimated and recovered states. With tracking lost, the pose changed by 0.403 radians between balls and 0.323 radians during delivery. This isolates the animation passes from camera inference and game timing.
