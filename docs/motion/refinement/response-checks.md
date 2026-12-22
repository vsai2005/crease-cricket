# Batting response checks · 22 December 2026

## What changed

- The camera reach solver reuses shoulder positions for the translation-only iterations. The batter updates the root transform without walking the whole skeleton before every solve.
- Desktop camera play can try a 60 Hz cap after four consecutive good measurement windows. It needs 24 trusted poses/s, 95th percentile sample age up to 110 ms and at least 28 draws, with 90% within the cost and gap limits. A failed trial reverts to 30 Hz and waits 30 seconds before trying again. The existing 24 Hz tier, phone limit, battery saver and fixed measurement overrides still apply. The high cap has a unit test and requires hardware headroom.
- A ready image can start processing on the pose worker while the game consumes the previous result. A test checks that results stay ordered. Main-thread tracking still runs serially.
- A second check of two-handed forward movement can recover noisy defensive blocks. A short, low flick with both hands visible can qualify on clear sideways travel. Natural mode retains its thresholds. A physical-only block still needs bat contact.
- The renderer smooths torso turns, lean and crouch between measurements. Corrections are bounded and take the shorter angular path. The head, feet, hand targets and collision samples stay current.
- When both hands disappear, the tracker drops old motion and keeps calibration. The last displayed bat can hold for up to 150 ms. Contact stops immediately. The next visible pose starts a fresh velocity history.

## Replays

The same four synthetic matrices as [the previous checks](camera-load.md) were run with the camera off. Each includes 864 attempts. A separate fifth matrix was added after tuning and run with the same script on the tracking code from commit `de06276` and the updated code. It uses 10, 13, 21 and 33 Hz.

| Set | Missed before | Missed after | Wrong after | Correct after |
|---|---:|---:|---:|---:|
| Standard | 9 | 5 | 0 | 859 |
| Alternate rates | 27 | 20 | 0 | 844 |
| Varied amplitude | 13 | 10 | 0 | 854 |
| Extra | 17 | 17 | 2 | 845 |
| First four combined | 66 | 52 | 2 | 3,402 |
| Additional check | 26 | 23 | 0 | 841 |

There were no duplicate labels or idle swings in the five updated sets. All four stored avatar traces still returned a single straight drive. These results describe generated movements. A shot label alone cannot establish contact quality or real-player accuracy.

```sh
for variant in '' --holdout --variation --extra --check
do
  node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionStress.ts $variant
done
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/cameraReplay.ts
```

## Verification before the final rendering change

The production build and lint passed. Vitest passed 1,127 tests and skipped 9. The production rig check reproduced a 5 cm step, 3.5 cm lift and less than 1 mm drift at the planted foot. A development session switched from simulated phone control to generated camera tracking and back with no page errors.

Using the same [generated match procedure](camera-load.md), each row covers three deliveries in headless Chrome. Draw and pose rates use total counts divided by total delivery time. The final column gives the median age in each delivery, measured at pose receipt. This excludes display latency.

| Run | Seconds | Scene draws/s | Trusted poses/s | Max draw gap | Median ages in ms |
|---|---:|---:|---:|---:|---|
| Earlier CPU slowdown | 4.282 | 20.1 | 13.1 | 96 ms | 158, 137, 133 |
| Updated CPU slowdown | 4.573 | 18.2 | 12.7 | 253 ms | 142, 126, 163 |
| Earlier normal speed | 3.818 | 27.2 | 12.3 | 69 ms | 109, 128, 109 |
| Updated normal speed | 3.841 | 26.6 | 11.7 | 84 ms | 127, 113, 145 |

The updated runs fell short of the targets. The samples are short, video timing varies, and the host was under changing load. Although the worker scheduling test confirms earlier dispatch of queued work, there was no measured overall speedup. The browser did not demonstrate sustained 60 Hz rendering.

## Final build

The desktop camera Performance tier now uses the existing mobile stadium mesh for distant stands. The renderer combines distant surfaces and omits individual seat plastics and thin steelwork. The pitch, turf, scoreboard, striker and nearby players retain their detailed rendering. The original stands return outside this mode. The rendering test checks that transition.

| Final run | Seconds | Scene draws/s | Trusted poses/s | Max draw gap | Median ages in ms |
|---|---:|---:|---:|---:|---|
| CPU slowdown | 3.932 | 22.1 | 16.0 | 101 ms | 113, 113, 115 |
| Normal speed | 3.762 | 29.2 | 16.0 | 75 ms | 86, 92, 99 |

All six delivery windows reached 14 trusted poses/s. None reported stale results. These runs improved on the earlier samples. Chrome completed 110 scene draws and 60 trusted poses during the three normal-speed deliveries. The rendering target of sustained 30–60 FPS remains unverified. The measurements do not establish the delay a real player feels. The build, lint and suite passed again with 1,127 tests passed and 9 skipped. The rendered first-step check also passed again.
The final phone handoff retained body and bat tracking through both switches with no page errors.

## Follow-up on continuous defensive presses

The press detector now evaluates the uninterrupted two-hand movement after a gap longer than 170 ms, a hidden wrist or a speed spike above 3.5 torso lengths/s. It still needs five samples spanning at least 350 ms, forward travel of 0.4 torso lengths and a settled finish. The swing cooldown and identity checks are unchanged. These defensive labels require physical bat contact in the simulation.

Repeating all five sets above recovered two labels in Extra and two in Check. Across 4,320 generated strokes there were 4,247 correct labels, 71 misses, two wrong labels and no duplicates. There were no idle shots in 60 simulated minutes. The four avatar traces still produced one straight drive each. These are regression results on known inputs.

The two movement replays below produced zero accidental swings. In the tilted portrait view, 16 diagonal steps lacked a trusted endpoint at the closer starting distance. Increasing the simulated starting distance from 2.6 m to 3.1 m gave 192 of 192 measurable steps. Actual framing depends on the player and camera.

```sh
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/movementReplay.ts --directions
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/movementReplay.ts --directions --step-back
```

Tracked body poses now defer full skeleton updates during reset and pelvis adjustment. The renderer still propagates the final pose. The camera mirror check compares all world matrices in a settled stance against the previous eager updates.

The maximum absolute matrix element difference was 0.00000387 or less. Over 30 poses the head received 60 fewer recursive updates. This verifies that two traversals per pose were avoided in this stance. It does not measure the effect on overall frame time.

Build and lint passed. Vitest passed 1,131 tests with 9 skipped. Phone to camera to phone simulation kept body and bat tracking with no page errors. The production delivery checks gave lower rates than the earlier runs above.

| Three deliveries | Seconds | Scene draws/s | Trusted poses/s | Max draw gap | Median ages in ms |
|---|---:|---:|---:|---:|---|
| CPU slowdown | 8.752 | 9.3 | 8.5 | 275 ms | 227, 211, 240 |
| Normal speed | 4.175 | 21.8 | 9.3 | 124 ms | 164, 134, 155 |

Both runs fell short of 30 draws/s and 14 trusted poses/s. Host load and model processing times varied. The separate runs do not establish the cause of the difference.

A separate development free-practice comparison used four 10-second windows in one Chrome session. The first and last forced eager reset and pelvis updates. The middle two used the new code. The adaptive tier stayed at minimal. Draw rates rose in order (18.7, 19.3, 20.1, 21.8 per second) as host load fell (18.0, 16.1, 15.4, 14.1). The new code averaged 19.7 draws/s versus 20.3 with eager updates. Gaps over 100 ms numbered 16 versus 22. This mixed result provides no clear evidence of an overall speedup.
