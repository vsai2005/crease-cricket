# Camera batting under load · 22 December 2026

## Changes

1. The swing ring follows the last drawn ball. Skipped refreshes no longer trigger its projection, layout reads and size updates. During camera bowling on a tier without shadows, the scoreboard refresh interval is 160 ms. Phase and stage transitions still update immediately. Ball simulation and contact have their own clock.
2. Callbacks older than 450 ms skip image allocation. When bitmap copies finish out of order, the worker takes the newer completed image with its own timestamp. A pending copy cannot block a usable image that is already available.
3. Framing hints check wrists and fingertips with more room in portrait. When fingers are clipped near the edge and the wrist is visible, tracking retains a bounded wrist-to-grip offset for 80 ms and fades it over another 80 ms. Missing wrists and rejected body frames clear the finger offsets.
4. Cover drives use the downward motion after the backlift, the rise into the finish and forward travel. Short low flicks use the whole lateral path. A high hook finish needs a second indication of raised hands when the average path is ambiguous.

## Generated strokes

Run each variant with Node 24. Each covers 864 swings and 12 simulated idle minutes. The first three sets were used during development. The fourth adds rates of 11, 17, 26 and 41 Hz. These are regression cases, with no measurement of live human accuracy.

```sh
for variant in '' --holdout --variation --extra
do
  node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionStress.ts $variant
done
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/cameraReplay.ts
```

| Variant | Wrong before | Wrong after | Missing after | Correct after |
|---|---:|---:|---:|---:|
| Standard | 3 | 0 | 9 | 855 |
| Alternate rates | 4 | 0 | 27 | 837 |
| Varied amplitude | 11 | 0 | 13 | 851 |
| Extra | 7 | 2 | 17 | 845 |
| Total | 25 | 2 | 66 | 3,388 |

The before counts were measured before changing classification. The missing count stayed at 66. No duplicates or idle shots occurred. All four saved avatar traces produced one straight drive. A correct label alone does not prove contact.

## Browser checks

Use the [generated fixture](README.md) and a production preview on loopback. The pressure flag requests a twofold Chrome CPU slowdown on the game page. It leaves the host system and other applications alone. This is a synthetic workload. OS scheduling, GPU contention and video phase can still vary. Draws count completed scene draws. Trusted poses count usable results within each delivery.

```sh
export CRICKET_E2E_URL=http://127.0.0.1:45288
node tools/cameraPerformance.mjs --match --three --cpu-pressure
node tools/cameraPerformance.mjs --match --three
```

| Three delivery windows | Total seconds | Scene draws/s | Trusted poses/s | Worst draw gap | Stale poses |
|---|---:|---:|---:|---:|---:|
| CPU slowdown before | 4.347 | 16.1 | 11.3 | 300 ms | 3 |
| CPU slowdown after | 4.282 | 20.1 | 13.1 | 96 ms | 0 |
| Normal browser speed after | 3.818 | 27.2 | 12.3 | 69 ms | 0 |

Each rate uses the total count divided by total delivery time. The pressure runs were in separate sessions with different host loads. The slowdown test improved on these samples, but a repeatable speedup is unconfirmed. The normal run also drew more frames while accepting fewer poses per second. Neither run met 14 trusted poses/s. More work remains to establish consistent performance.

The production build and lint passed. Vitest passed 1,120 tests with 9 skipped. All four generated stroke sets and the saved camera replay reproduced identical outputs on a second run. No physical camera or phone was used.
