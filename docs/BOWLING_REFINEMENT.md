# Bowling refinement (Stage 5.1)

## Reported problems
- The bowler comes too fast.
- The player does not have enough time to prepare.

## Causes (measured at tag `stage5.1-baseline`)
| Finding | Measurement |
|---|---|
| No run-up | The bowler stood at the bowling crease. Release came `RELEASE_TIME` = 0.72 s after `start()`, so there was nothing to read before the ball left the hand. |
| Short gap between balls | The next ball auto-started 1.6 s after 'ready'. The shortest gap between deliveries was 2.6 s. |
| Quick-match pace versus camera timing | Club (fast-medium) bowled 88–129 km/h, which gave 0.50–0.75 s from release to the batting zone. Pro gave 0.44–0.66 s. Camera→pose is about 110 ms and pose samples arrive about 140 ms apart (`PERFORMANCE_REPORT.md`). |
| Ball physics | **Not a cause.** The speeds and flight times match their km/h labels; the release → batting-zone times above are the physics. |

## Changes
Ball physics, line and length solving, variations, spin and seam are **unchanged**. Each part of a delivery now has its own control. There is no global speed multiplier.

| Control | Where | Value |
|---|---|---|
| Run-up distance, top speed | `RUN_UPS` (`packages/cricket/bowling.ts`) | Pace: 11 m at 6.2 m/s. Machine (practice): 7 m at 4.6 m/s. Finger spin: 4.5 m at 3.6 m/s. Wrist spin: 5.5 m at 3.9 m/s. |
| Run-up profile | `bowlerApproach` | x = D·u^1.6: progressive acceleration, reaching top speed at the stride |
| Delivery stride / action | `ACTION_TIME` = 0.72 s (the clip's release marker) | Covers topSpeed·0.72/2 m, slowing linearly to the release, so speed stays continuous |
| Release time | `bowlingTimeline().release` = run-up + action, with the run-up rounded to whole 1/120 s steps | Club / pro 3.56 s, offspin 2.72 s, legspin 2.98 s, practice 3.15 s |
| Walk back | `walkBack` = distance from the follow-through to the mark ÷ jog speed | Pace 3.3 s, spin 2.3–2.6 s, machine 2.7 s |
| Settle before the next automatic ball | Setting **Time between balls** (`crease.ballGap`) | Quick 0.8 s / **Normal 1.8 s** / Relaxed 3.5 s |
| Readable pace (Easy camera mode) | Engine option `readablePace` | Pace bowlers use the next slower band. Club median 118 → 100 km/h (0.57–0.89 s to react); Pro 125 → 110 km/h. Spin is unchanged. |

Because the run-up is rounded to whole physics steps, release falls at the same point within a step as before. The ball's path after release is therefore **bit-identical** to the pre-5.1 timeline (checked to 1e-14 m), and existing ball fixtures stay valid.

### Animation (stadium.ts)
- **At the mark:** the bowler stands still, facing the batter. Before the first ball it already stands there; after a ball it jogs back over `walkBack`. The progress comes from a single timer in `main.tsx`, the same one that gates the next ball. It does not advance during replays or pauses, and resuming continues the walk instead of restarting it.
- **Run-up:** the running pose's stride cadence is driven by the distance actually covered (about 1.8 m per cycle), so the feet do not slide.
- **Action:** the root decelerates along the stride, and the bowling clip maps the action onto its release marker. The bowling hand reaches the engine's release point at release.
- **Follow-through:** blended into the engine's fielding agent over 0.7 s, then handed over without a jump. Measured in the browser: largest bowler step between samples about 0.6 m (samples about 80 ms apart). The earlier version had 1.26 m and 3.3 m snaps.
- **Ball:** stays attached to the hand until release. The physical release is a single event, stamped with its true time.

### Preparation and start rules (main.tsx)
- An automatic delivery needs all of these:
  - the camera is ready, calibrated and not paused (existing `canBowl`)
  - the bowler is back at the mark
  - the settle time has passed
- Space or tap cannot start a ball before the bowler reaches the mark (no teleport).
- The first ball also gets the settle time. It is no longer bowled the instant play starts.
- The HUD shows "Bowler walking back" and "Next ball in X s".
- The stop-bowler gesture, button and **H** key are unchanged. The commitment rule (0.25 s before release) is unchanged, so with the run-up the stop window is now about 2.5–3.3 s instead of 0.47 s.

### Diagnostics (`?physdiag=1`)
The panel shows:
- the bowler and style, difficulty, run-up and action duration, and release time
- variation, length, release speed and the release→batting-zone time
- predicted and actual bounce
- the last cancellation reason, from the gesture, button or key, including rejected late cancellations

## Tests
`tests/bowling51.test.ts`: 17 tests, written by Codex from the §21 contract. They cover:
- timeline quantisation and preparation time
- run-up continuity (no teleport, progressive acceleration, continuous speed into the stride)
- exactly one release per ball
- physics independent of the run-up (1e-6 m)
- speed ordering by difficulty, readable pace, pace vs spin, and yorker / bouncer / slower ball
- valid and late cancellations with no score change
- pause and resume, variable frame rate, the pitch marker, full-toss suppression, and next-delivery scheduling

The suite found 3 disagreements:
- the release time before the first `start()` (fixed)
- the release event was stamped with the tick time (fixed)
- the stage flag can lag the release by up to one 1/120 s step

The third is inherent to the fixed-step engine and harmless, since the ball is advanced from the true release time. The test now allows one step and records why.

## Limitations
- The run-up and action reuse the procedural running pose and the existing bowling clip. A real bowling action with a jump and gather needs Blender or motion-capture assets (out of scope).
- All values are preliminary. Human testing should tune the run-up, walk-back, settle times and readable pace.
- There is about 3.3 s of walk-back per pace delivery. With Normal settle, an over takes longer than before; that is the cost of readable pacing.
