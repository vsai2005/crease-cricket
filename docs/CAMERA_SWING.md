# Webcam play: "Swing"

The default way to bat in front of a camera. The camera only finds out **when** the player swings, **which way** and **how
hard**. The batter in the game then plays the same strokes as with the buttons. The older ways, in which the bat copies the
player's hands, are still there as "Mirror" (beginner, easy, natural).

## How a swing becomes a stroke
1. `packages/bat-tracking/strike.ts` watches the hands for one thing: they come down, or straight across the body, fast. It
   reports at the bottom of the swing, not after the follow-through. Hands going up are never a stroke.
2. Direction: how far the hands went sideways while they came down. Hands above the shoulders before a hard swing: the ball
   goes in the air. Hands lowered gently: a defensive bat.
3. A camera shows a movement about a sixth of a second late, so the ball waits near the bat (a tenth of its speed, 0.65 s at
   most) while a stroke may be coming (`swingWait` in `apps/web/src/assistTime.ts`). The timing of the stroke is judged
   against the ball as it ran before the wait.
4. `cameraShot` in `apps/web/src/input/motionShot.ts` turns it into a stroke and forgives half of a timing error. The
   game learns what is left of the camera's delay from the player's own swings.

## What was measured (23 December 2026)
Two free videos of real golf swings from Wikimedia Commons, played at real speed as the webcam picture and started so that
the club would meet the ball. The videos are not in this repository.

| | The old recognition (4 balls) | "Swing" (12 balls in a row, "Club") |
|---|---|---|
| Swing reported after the ball should be hit | 1.0-1.4 s, once 2.6 s | 0.09-0.38 s |
| Swing found while the ball could still be hit | 0 of 4 | 12 of 12 |

The laptop (Intel HD 6000) reached 12-16 poses a second with a sample age of about 85-105 ms at 24-30 pictures a second.

Webcam play on Auto now draws with the Performance setting (`autoPicture` in `apps/web/src/render/graphics.ts`). Same laptop,
same video, two balls per run, taken in turns:

| Graphics | Poses a second | Age of a pose (median) |
|---|---|---|
| Balanced, two runs | 8.5 and 9.4 | 138 and 127 ms |
| Performance, three runs | 15.8, 16.3 and 17.0 | 84, 81 and 80 ms |
| Auto after the change, one run | 18.9 | 73 ms |

**Human gate: open.** No person has yet played this in front of a real webcam. A video of a golf swing is not a cricket
player reacting to a ball.
