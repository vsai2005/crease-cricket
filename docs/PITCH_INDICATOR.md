# Pitch indicator

## Purpose

The pitch indicator is a visual aid. It shows only the predicted first bounce.
The display has no trajectory, path, trail, or arrows.

## Prediction

- `CricketGame.release()` computes `pitchPrediction` once per release.
- The engine first advances any remaining fraction of the release step.
- `predictFirstBounce` copies the live ball into a separate scratch ball.
- The game reuses that scratch ball across releases.
- The copy uses the authoritative `advanceBall` integrator and the engine's
  fixed step schedule. The next step and each following step are `1/120` s.
- The copy uses the same ball radius, physics, and surfaces as the live ball.
  This includes gravity, drag, swing, spin, and seam forces.
- Prediction leaves the live ball untouched and neither reads nor changes the
  random state. The indicator has no effect on scoring.
- The step budget is 400. If no qualifying bounce is found, the prediction
  is empty.

## Full tosses

The cutoff is `PITCH_MARKER_MAX_Z = WICKET_Z - 0.25`, or 9.81 m.
A ball that reaches that z without pitching produces no marker.
A first bounce must be strictly before the cutoff to qualify.

## Marker lifetime

`pitchMarker` exposes the prediction for rendering during the live delivery.
It is empty before release and between deliveries.

- The marker disappears at the first bounce, bat contact, or body contact.
- It also disappears when the ball is held or the delivery ends.
- A successful `holdBowler()` cancels the run-up before release. The marker
  stays hidden.
- The renderer hides the marker during replays and when visibility is disabled.
- The engine computes `pitchPrediction` for diagnostics even when the marker
  is disabled.

## Settings

- **Auto** enables the marker in Easy and hides it in Natural.
- **Always on** enables the marker in both modes.
- **Off** hides the marker in both modes.
- **Bright** uses a larger, more opaque ring than **Subtle**.
- `localStorage` stores the mode under `crease.pitchMarker` and the visibility
  style under `crease.pitchMarkerStyle`.

## Rendering

The flat ring has a base inner radius of 0.16 m and outer radius of 0.24 m, with a soft fill at opacity 0.32. It was enlarged in Stage 5.2 after camera-mode screenshots at the 0.7 render scale and on a landscape phone.
A soft, translucent fill sits inside it. The style scales the ring and fill.
The marker sits 3.2 cm above the turf, above the crease paint.
It casts no shadows.

## Recorded checks

The simulation check measured 0 m of error between the predicted and actual
first bounce across 238 pitched deliveries from five bowlers.

- 30 yorkers.
- 54 full deliveries.
- 119 good-length deliveries.
- 28 short deliveries.
- 7 bouncers.

Two full tosses showed no marker.
`tests/pitchIndicator.test.ts` contains 19 tests and documents a 0.05 m
tolerance for horizontal bounce error.
On the dev laptop in Node, prediction cost was 0.13 ms median and 0.24 ms p95
per release.
The `tools/shootmarker.mjs` browser check saw the ring after release and no
ring at the result.

## Limitations

The measured accuracy applies only to simulated deliveries.
The classic keyboard stroke can split a step when the ball is out of reach.
That miss path can shift the bounce by a fraction of a millimetre.
The marker is unavailable before release.
