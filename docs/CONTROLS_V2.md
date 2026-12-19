# Controls v2 (2026-12-19)

Sai: "improve the game controls and game play, based on how the top-end cricket games do it."

## What the top games do (research)

| Pattern | Seen in | Before this change |
|---|---|---|
| Timing rating on every shot (too early / early / good / perfect / late) | Real Cricket, World Cricket Championship 3 (timing meter), Big Ant Cricket 24 | Already here: Early / Good / Perfect / Late flash, phone buzz, screen glow, hit-stop, commentary |
| One-swipe batting: swipe in the shot's direction as the ball arrives | World Cricket Championship 3 | Missing: a swipe only set the direction |
| Arcade scheme: direction + timing, the game picks the footwork | Big Ant Arcade / Standard / Pro schemes; mobile one-tap games | Missing: a tap always played a front-foot shot, even to a bouncer |
| Loft governed by a meter (confidence / loft meter) | World Cricket Championship 3 (loft meter), Big Ant (confidence changes timing and shot cones) | Confidence existed but its bar (over the batter) was just removed |
| Pitch marker and ball marker to read length | Big Ant, Real Cricket | Already here: pitch marker ring and the ball aid |
| Direction preview while aiming | Practice / tutorial views in the top games | Missing |

Sources: realsport101 Cricket 24 controls guide; Gaming on Phone and LevelWinner WCC3 guides; Red Bull WCC batting
and bowling tips; BlueStacks Real Cricket guide.

## What changed

- **Auto footwork** (`packages/cricket/manualStroke.ts` `autoFoot`): a tap on the pitch area or a swipe shot plays
  back foot to a short ball (pitching 6.9 m or more before the stumps: pull, cut, back defence) and front foot
  otherwise. The Front Foot / Back Foot buttons still force a foot (the "Pro" way).
- **Swipe-to-hit** (`BattingInput.swipeShot`): on the right half of a touch screen, one swipe sets the direction and
  plays the shot, timed from the touch-down. A long (110 px+), mostly upward swipe lofts that shot.
- **Confidence on the Loft button**: a ring round Loft fills with the batter's confidence, amber below 50 % and green
  once lofted shots are safe. Nothing sits over the batter.
- **Aim arrow**: while the stick (or a left-half swipe) is off centre, a faint arrow on the turf in front of the
  batter shows where the shot will go ([screenshot](controls-v2/aim-arrow-and-loft-ring.png)).
- The hint under the delivery label now teaches the scheme: "Aim with the stick · tap or swipe on the right to hit".

## Checks

- Unit: `tests/battingInput.test.ts` (swipe shots, loft by swipe, too-short swipes, one-tap, auto footwork).
- In a real phone match (Chrome, phone landscape, touch events): a swipe on the right half as the ball arrived played
  a shot ("Early", edge) ([screenshot](controls-v2/swipe-shot.png)); aiming showed the arrow and the Loft ring.
- e2e: batting controls, phone performance and game specs pass; 990 unit tests pass.

## Next (not in this change)

- Bowling like the top games: drag a target on the pitch for line and length, and a release timing meter for
  accuracy, instead of the length / line buttons.
- Fielding: optional tap-to-throw to the keeper's or bowler's end.
- Low 4x fps probe vs main: **not completed**. The memory guard stopped it after one run (new build 28.85 fps, worst
  second 21, 34 draw calls). The change is input and UI plus an arrow mesh drawn only while aiming; rerun before merging.
