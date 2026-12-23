# Match length

A match was always one over. The player now picks 1, 5 or 10 overs at setup; 10 is the default and the choice is
remembered. The engine (`packages/cricket`) already supported longer innings: 10 wickets, strike changes, wides and
no-balls work as before.

## Targets

| | Batting: Practice / Club / Pro | Bowling: Practice / Club / Pro |
|---|---|---|
| 1 over | 10 / 15 / 18 | 6 / 10 / 12 |
| 5 overs | 48 / 58 / 62 | 24 / 38 / 43 |
| 10 overs | 95 / 115 / 120 | 48 / 72 / 82 |

Set again on 2026-12-23, when the field, the running, lofted shots and the computer's batting changed (checkpoint 3.6).
They come from simulated innings (`tools/match_targets.ts`), not from multiplying the one-over target. Batting: straight,
cover and leg-side strokes picked at random, 30 % lofted, normally distributed timing errors.

| Simulated player | Timing error | 1 over (20) | 5 overs (10) | 10 overs (8) |
|---|---|---|---|---|
| Practice | 70 ms | 3 to 21, mostly 12 to 18 | 51 to 73 | 103 to 136 |
| Club | 60 ms | 5 to 25, mostly 13 to 20 | 44 to 73 | 104 to 140 |
| Pro | 45 ms | 9 to 24, mostly 12 to 22 | 52 to 71 | 101 to 135 |
| Pro | 60 ms | not run | not run | 75 all out to 107 |

- The one-over targets used to be 18, 24 and 30. Such a player almost never reached them.
- The computer chasing reached its target in 3 of 10 (Practice), 6 of 10 (Club) and 4 of 10 (Pro) ten-over innings, with
  automatic bowling. It bats at 4.5 to 8 an over, with 45 to 60 % dot balls. A person bowling may do better or worse.
- In a one-over match the computer hits out from the first ball (since `checkpoint-4.1`; it used to block). Simulated, 60 innings
  each, batting first: 7.8 an over on Practice, 13.1 on Club, 13.8 on Pro; 6.6, 9.0 and 10.9 when every ball is a good length
  outside off. Against good-length balls it reaches the one-over targets above in 38 to 58 of 100, so they stay.
- These are simulated players. Nobody has played these numbers yet.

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
