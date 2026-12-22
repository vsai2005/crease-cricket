# Match length

A match was always one over. The player now picks 1, 5 or 10 overs at setup; 10 is the default and the choice is
remembered. The engine (`packages/cricket`) already supported longer innings: 10 wickets, strike changes, wides and
no-balls work as before.

## Targets

| | Batting: Practice / Club / Pro | Bowling: Practice / Club / Pro |
|---|---|---|
| 1 over | 18 / 24 / 30 (as before) | 18 / 24 / 30 (as before) |
| 5 overs | 50 / 65 / 70 | 20 / 30 / 33 |
| 10 overs | 90 / 125 / 130 | 32 / 56 / 62 |

They come from simulated innings (`tools/match_targets.ts`), not from multiplying the one-over target. Batting: straight,
cover and leg-side strokes picked at random, 30 % lofted, normally distributed timing errors. They were set again when the
bowlers began to change (below), because spinners concede about 8 to 10 an over where the fast bowlers concede 14 to 17.

- Ten overs, 60 ms error: Practice reached 7 of 8 times. Scores without a target passed Club's 125 in 7 of 10 innings and
  Pro's 130 in 1 of 10. With 25 ms error Pro was reached in all but one of five innings.
- Five overs, 45 ms error, eight innings each: Practice reached 5 times, and scores without a target passed Club's 65 and
  Pro's 70 in 5 and 3 innings.
- The computer chasing against automatic bowling reaches its target in about a third to a half of the innings. A person
  bowling may do better or worse.

## Bowlers

One bowler used to bowl every over. Each over now has a new one from an attack of five (`bowlingAttack` in
`packages/cricket/bowling.ts`): R. Okafor and D. Varga (fast), A. Lindholm (medium), T. Mehra (off spin) and J. Castell
(leg spin). All are fictional.

- Nobody bowls more than a fifth of the overs (two in ten, one in five) or two in a row. Pace opens and closes. The order
  changes from match to match. A one-over match has a fast bowler, whom its target is set for.
- The run-up, the field, the keeper's place and the kinds of ball change with the bowler. The pitch stays the same.
- Practice holds everyone to the bowling machine's old speed (61 to 79 km/h), with straighter balls and no no-balls. Club
  has nobody above fast-medium. Camera play holds the spinners to its slow speeds too, and the pace ladder moves them all.
- At those slow speeds nobody bowls cutters, googlies or slower balls, and spin is halved. In a sample at 45 km/h some
  cutters moved over a metre and one ball in ten was out of reach.
- The screen shows the bowler's name and figures, and between overs what the last one cost and who bowls next. The result
  card lists everyone's figures (not on phones held sideways, where there is no room).
- The drawn bowler changes skin tone, hair shade and height with the name, at the far end of the walk back.

## Screens

The HUD shows only the over in progress (`currentOver`), wides included. The result card lists runs and wickets for each
over instead of every ball. One over keeps the old card.
On a phone held sideways the overs sit in one row, so the fixed button does not cover overs 6 to 10 (checked with sample
scores at 844 × 390 and 667 × 375, not on a real phone).

## A new match every time

Every match used the seed 2026, so its balls could be learned by heart. Each match now gets a random seed (`matchSeed.ts`).
Add `?seed=2026` to the address to replay one match: the browser tests and the tools in `tools/` do. Any whole number works.

Fielding luck (catches, throws, run calls) used to restart from the same number on every ball. A simulated ten-over match
could then drop 6 of 7 catches or hold 13 of 14. It now moves on with each ball. The first ball of a match is unchanged.

## A match that was left

The match is saved on the device after every ball (`savedMatch.ts`, the engine's `save()` and `restore()`). Closing the
game, a phone call or an empty battery costs at most the ball being played: that ball is bowled again. The lobby then shows
"Continue match" with the score. The set-up, the order of the bowlers, the target, the batters' confidence and the pace step
come back with it, and the next ball is the one that would have come. A new match replaces the saved one after its first
ball. A save that is damaged or from another set-up is refused, because the score has to follow from its own ball-by-ball
log.

Back in the browser or on Android takes one step back inside the game (`backButton.ts`): settings close, a running match
pauses, a paused match returns to the lobby. Back in the lobby leaves the game as usual. Leaving full screen pauses too.

## Not done

The bowlers always bowl from the same end, and a player who bowls cannot choose
who takes the next over.
