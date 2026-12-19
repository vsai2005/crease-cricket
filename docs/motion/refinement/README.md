# Automated batting checks · 20 December 2026

All tests here use generated motion or rendered footage of the game's own player. No real camera, phone, player or vibration hardware was used. The primary metric is one correct label per generated stroke. A label alone cannot establish whether the ball hit the bat.

## Recognition

The detector now learns idle speed only below its trigger, keeps more history when frames arrive slowly and distinguishes short flicks from pulls using travel. In assisted modes it can label a controlled forward press without granting a hit. Natural mode keeps physical defense. When one wrist is hidden, assisted shots need enough visible travel. After a high finish the detector waits for the hands to settle before accepting another swing, with a timeout for changes of stance.

| Landmark replay | Exact matches | Missing | Wrong | Multiple |
|---|---:|---:|---:|---:|
| [Original Easy replay before](../reliability.jsonl) | 61/72 | 11 | 0 | 0 |
| [Original Easy replay after](motionBaseline.jsonl) | 72/72 | 0 | 0 | 0 |
| [Stress set before](stress-before.jsonl) | 691/864 | 156 | 17 | 0 |
| [Stress set after](motionStress.jsonl) | 827/864 | 29 | 8 | 0 |
| [Additional variations](holdout.jsonl) | 793/864 | 39 | 32 | 0 |

The stress set spans 12, 24, 30 and 50 poses/s. Additional variations use 8, 10, 20 and 45 poses/s, different seeds, speeds and amplitudes. Both use both batting hands and three landmark noise levels. Each includes 720 seconds of scripted drift and walking. Neither final set triggered a shot in the idle sequences. These are variations of the same twelve motion templates.

At 30 poses/s the original replay's median interval from measured speed peak to shot label fell from 500 to 300 ms. The set of labelled strokes changed. This metric includes the follow-through and excludes inference and rendering.

## Browser and relay

The generated 640 × 480 clip runs at 30 fps. It includes a lateral move, a camera dolly, a straight stroke at about 8.5–9.5 seconds and reverse playback of the stroke to return to stance. The clip loops. The [first run](first-run.jsonl) and [second run](inference.jsonl) use Chromium, CPU inference and the live controller. Luma gains of 0.42 and 1.55 approximate dim and bright images. The smaller input uses 240 pixels instead of 320. This does not simulate sensor noise, optical blur or automatic exposure.

All four cases reached ready on both runs. Throughput varied from 5.6 to 15.5 trusted samples/s. Median trusted sample age varied from 84 to 143 ms. Machine load and clip phase varied across runs. The [separate inference benchmark](posebench.json) excludes game rendering.

On the second run an intermediate detector reported 15 labels across four windows. Inspection found labels during a side step, depth jumps with one visible wrist and the return movement. [Replaying those same four landmark traces](cameraReplay.jsonl) after correction produced one label per trace in the stroke interval. Three labels were straight. The dim variant was classified as a loft. This is a regression check on traces used during tuning. Fresh captures can differ.

In [free practice](play.json) a simulated phone held the bat down, stopped sending samples, then resumed at an upward angle. Camera tracking continued and the bat changed direction on reconnection. This test checks the relay and rendering. It does not simulate a ball delivery or measure physical haptic delay.

## Reproduction

Use Node 24 and a dedicated local development server on port 45286. Run the first command in a separate terminal. All generated media and local traces stay under ignored test-results.

```sh
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 45286 --strictPort
```

```sh
export CRICKET_E2E_URL=http://127.0.0.1:45286
mkdir -p test-results/motion
REUSE_STILLS=1 node tools/makeavatarvideo.mjs test-results/motion/avatar.y4m
node tools/posebench.mjs "$PWD/test-results/motion/avatar.y4m" 'model=lite&delegate=cpu&input=320&secs=12&load=0'
SYNTHETIC_TRACE=1 node tools/cameraMatrix.mjs
node tools/cameraPlay.mjs
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/cameraReplay.ts
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionBaseline.ts
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionStress.ts
node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionStress.ts --holdout
```
