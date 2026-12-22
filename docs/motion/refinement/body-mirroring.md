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

## Foot placement and balance

The baseline for this pass was 2b503ce. Use `npm test -- tests/stanceTransfer.test.ts tests/stepTiming.test.ts` for ankle and rig cases. The browser check above also shifts support in a fixed stance.

- In a 28 cm sideways, 18 cm upward step, the first missing observation previously advanced the displayed ankle from 6.5 cm to 18.7 cm sideways. It now holds the last displayed position. After 250 ms without evidence, the foot fades toward the default stance until 1 second. Recovery takes 180 ms and resumes from the current blend if interrupted.
- The release blend changed from 150 to 100 ms. Two reliable samples are still required to release a planted foot. At 8, 10, 15, 30 and 60 samples per second, the first sample at least 100 ms after confirmation showed more than 18 cm of a 24 cm step and more than 12 cm of a 16 cm lift. Detection and sampling time precede this interval.
- The delivered left-handed rig missed a wide ankle target by 87.4 mm before the change. The revised stance lowers the pelvis by up to 16 cm to accommodate leg reach. The original 5 mm target proved too tight after the hands reached for the bat. The measured residual was 8.9 mm. The regression limit is 10 mm on both rigs. Extreme reaches may still pull a foot off target.
- Weight is a geometric estimate from the pelvis and foot contacts. The animation adds up to 3 cm of balance correction. In Chrome, the centered stance moved 3 cm each way with less than 1 mm of planted ankle displacement and no change in bat position. A generated 16 cm left lift, return, right lift and return at all five rates produced right-side support estimates of 100%, 50%, 0% and 50% respectively after each one-second interval, rounded to whole percentages.

These checks use generated inputs. They do not establish real foot pressure, end-to-end latency or game performance on physical devices.
