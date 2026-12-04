# Root tracking (Motion V3)

`packages/body-tracking/root.ts` (`RootEstimator`) estimates where the player stands in the room, from one ordinary camera. It is independent of the V2 bat coordinates, which stay body-relative.

## Camera model

Image units are image heights, with x multiplied by the aspect ratio. A body at distance Z appears at **s = f / Z** image units per metre, where f = 0.5 / tan(vfov / 2) and vfov = 50° by default.

## Cues

| Quantity | Estimate | Not fooled by |
|---|---|---|
| Lateral X | (hip-mid x − image centre) / s. Exact for a pinhole camera at any distance. | Distance changes |
| Depth Z (torso) | f · 0.5 m / torso image length. The torso vector is rebuilt in perspective from the shoulder–hip relative z (a point dz nearer looks (1 + dz/f)× further from the centre), then a median of 5 rejects spikes. | Turning, knee-bend crouching, leaning toward or away from the camera |
| Depth Z (ground) | Planted ankle image height follows y = yh + K / Z. The horizon yh and constant K are learned online by regressing planted-ankle y on 1/Z_torso over calm, upright frames. The fit is trusted after 20 samples spanning at least 0.25 m of depth. Blended 65 % ground and 35 % torso. | Leaning, crouching |
| Height Y | −(hip-mid y − yh) / s relative to the reference. The reference is recomputed with the **current** horizon, so learning the horizon cannot shift the height. | Stepping (once the horizon is learned) |
| Shoulder offset (for the bat) | Pelvis plus the perspective-corrected torso vector | – |

`toCamera(point)` maps any landmark of the same frame through the same raw model. The feet use it, so the feet and the root share one frame without filter lag.

## Output and mapping

Offsets from the reference, in camera-frame metres: `pelvis`, `shoulders`, the `distance`, `scale` / `stableScale`, the `confidence` and state, the `cue` used, the `horizon`, and the edge warning (left / right / top / bottom / near / far).

`toWorld` (`body-tracking/index.ts`) is the single mapping into the game: world x = −camera x, world z = +camera z. The pelvis is clamped to `PLAY_SPACE` (x ±1.0, z −1.3…+0.45 m, crouch 0…0.55 m), and the physical-to-game scale is 1:1. The bat offset is the clamped root plus the bounded shoulder-minus-pelvis displacement. The engine receives the striker body position (pads and LBW) and, while the striker is set, the crease position: the rearmost tracked foot, or the pelvis + 0.3 m. That means stepping out of the crease makes stumping possible under the existing rules.

## Measured (synthetic 3D person + pinhole camera, `tests/rootTracking.test.ts`)

| Movement | Estimate |
|---|---|
| 0.5 m forward / back | −0.47 / +0.48 m (deadband lag about 2–3 cm) |
| 0.4 m lateral | 0.39 m |
| 0.25 m crouch | y −0.24 m, depth 0.007 m |
| Turn from side-on to facing the camera | < 1 cm translation |
| 30° lean toward the camera (facing it) | pelvis 0.00 m; shoulders z about −0.15 m (the true shift is −0.25 m; relative z is down-weighted to 0.6) |
| Mirrored feed after unmirror | identical to the raw feed |
| A one-frame jump of 1.8 m | moved < 15 cm (slew limit) |
| 62° vfov camera, 0.5 m step | about −0.6 m (scale error, direction kept) |

Real MediaPipe output from a rendered avatar (`tools/v3trace.mjs`):
- Raw distance on a still body ranged 3.03–3.38 m (about ±5 %).
- During a swing it ranged 2.73–3.70 m, because the torso leans and shortens, and MediaPipe's relative z only partly corrects for that.
- After a median of 5 and a **sticky** 10 cm deadband, a still body's bat offset showed 0 cm sideways and 0.9 cm vertical spread. Depth re-settled twice in 16 s by up to about 13 cm.
- The bat offset is built as pelvis + a separately filtered lean vector. Filtering the shoulders and pelvis independently had produced 25 cm of depth spread on the bat.
- These depth figures are the reason Full body is opt-in (beta).

## Limitations

The metric scale relies on the assumed torso length and field of view. The ground cue needs visible, planted ankles and some depth movement to learn. MediaPipe depth is weak. A different camera height or tilt changes the ground fit, which relearns online. No real-human figure exists yet.
