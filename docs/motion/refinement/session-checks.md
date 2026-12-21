# Delivery and device checks · 21 December 2026

All camera input came from generated images or landmarks. Browser phone profiles used injected orientation and motion events. The thermal monitor reads the Mac running Chrome. It has no access to a physical phone.

## Delivery rendering

During desktop camera bowling with shadows off, outfielders beyond 16 m in ready, walk-in or split poses use their animated head and feet without additional gaze and foot corrections. The full position and split jump still run. Keepers, the bowler, the batter and fielders making plays retain their corrections. The distance check uses horizontal distance to the game camera. This change is confined to rendering.

## Movement

The expanded replay crosses two hands, two camera setups, two landmark sources, four frame rates (8, 12, 24, 30 Hz) and six movements. The steps are 30 cm to either side, 50 cm forward, 40 cm back and two diagonal steps combining forward and lateral motion. Errors use the largest absolute difference along either horizontal axis after settling, rounded to centimetres. The replay measures body and grip displacement. It does not measure real motion latency or ball contact accuracy.

| Simulated starting distance | Usable steps | Largest body error | Largest grip error | False swings |
|---|---:|---:|---:|---:|
| 2.6 m | 176/192 | 2 cm | 3 cm | 0 |
| 3.1 m | 192/192 | 2 cm | 4 cm | 0 |

At 2.6 m all 16 failures were forward diagonal steps in the tilted portrait setup. They are excluded from the error columns. Moving the simulated player half a metre farther back recovered all 16. This is a comparison for these lenses and proportions. Real players should check both hands remain in frame through a diagonal step before batting.

```sh
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/movementReplay.ts --directions
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/movementReplay.ts --directions --step-back
```

## Browser setup

Use the [generated avatar fixture](README.md). Run the first two checks on a production preview and the others on a development server, one at a time. Substitute the actual loopback ports as needed.

```sh
CRICKET_E2E_URL=http://127.0.0.1:45288 node tools/cameraPerformance.mjs --match --three
PORT=45288 node tools/cameraMirror.mjs
export CRICKET_E2E_URL=http://127.0.0.1:45293
node tools/iphoneprobe.mjs
node tools/cameraPlay.mjs
SUSTAIN_WINDOWS=30 SAMPLE_SECONDS=30 node tools/cameraPerformance.mjs
```

## Results

The production build and lint passed. The full suite reported 1,112 passing tests and 9 skipped. The rendered rig reproduced a 5 cm step and 3.5 cm lift with less than 1 mm drift in the planted foot.

| Delivery | Draws/s | Trusted poses/s | Largest draw gap | Stale results | Median model time | Median trusted age |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 30.0 | 15.6 | 62 ms | 0/36 | 51 ms | 98 ms |
| 2 | 14.4 | 4.8 | 182 ms | 6/17 | 88 ms | 197 ms |
| 3 | 23.0 | 10.7 | 63 ms | 0/15 | 73 ms | 128 ms |

Across the three windows, 132 draws and 61 trusted poses in 5.905 seconds give 22.4 draws/s and 10.3 trusted poses/s. Only one window met the 14 poses/s target. During the second delivery, median frame age at inference submission rose from 40 ms to 82 ms and median worker overhead outside inference rose from 6 ms to 34 ms. The model also took longer. Timing variation affects more than the rendering pass. These samples do not establish a net speedup over the [earlier run](recognition-performance.md).

Both phone profiles passed pairing and recalibration after reload. Six pitch targets per profile reached the receiver within 0.1 degree of the generated input after calibration, over the local relay. This is a conversion and delivery test on steady angles. It cannot measure a physical sensor's noise, drift or response delay. The simulated Android vibration handler received a 35 ms contact pulse and a 14/22/18 ms edge pattern. Both profiles showed contact and edge feedback. Switching between simulated phone, camera and phone again preserved the generated batter and bat with no page errors.

## Sustained practice

The [Mac practice samples](mac-practice.csv) cover 900.16 measured seconds in a single development session. Each 30-second window followed a three-second warm-up. The host reported fair thermal pressure before the first window and after each of the 30 windows. This is a system-wide macOS reading. Temperatures in degrees, between-window peaks and phone heating were not measured.

| Windows | Mean draws/s | Mean trusted poses/s | Draw gaps over 100 ms | Mean system load |
|---|---:|---:|---:|---:|
| 1–10 | 23.86 | 17.88 | 33 | 8.60 |
| 11–20 | 29.85 | 20.44 | 3 | 6.20 |
| 21–30 | 29.89 | 19.17 | 5 | 4.74 |

Practice averaged 27.87 draws/s and 19.16 trusted poses/s. All 30 windows exceeded 14 trusted poses/s, with 41 draw gaps above 100 ms in total. The falling background load is a confounding factor. Free practice does not reproduce the match workload.

## Three deliveries after the practice session

The unchanged production build was rechecked after stopping the practice server. System load ranged from 4.0 to 4.7 compared with 13.5 to 16.5 in the first match. The three delivery windows lasted 3.746 seconds in total, with 110 draws and 49 trusted poses. All 49 completed samples were fresh.

| Delivery | Draws/s | Trusted poses/s | Largest draw gap | Median model time | Median trusted age |
|---|---:|---:|---:|---:|---:|
| 1 | 29.6 | 12.4 | 66 ms | 64 ms | 117 ms |
| 2 | 29.1 | 13.4 | 65 ms | 59 ms | 112 ms |
| 3 | 29.4 | 13.5 | 42 ms | 64 ms | 115 ms |

Drawing was more consistent in this run. Tracking still fell short of 14 poses/s on each delivery. These are completed scene draws in headless Chrome, not measured display refreshes. No real-player or hardware phone checks were performed.
