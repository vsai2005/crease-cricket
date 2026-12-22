# Match length

A match was always one over. The player now picks 1, 5 or 10 overs at setup; 10 is the default and the choice is
remembered. The engine (`packages/cricket`) already supported longer innings and was not changed: 10 wickets, strike
changes, wides and no-balls work as before.

## Targets

| | Batting: Practice / Club / Pro | Bowling: Practice / Club / Pro |
|---|---|---|
| 1 over | 18 / 24 / 30 (as before) | 18 / 24 / 30 (as before) |
| 5 overs | 50 / 70 / 80 | 20 / 36 / 48 |
| 10 overs | 90 / 130 / 150 | 32 / 64 / 78 |

They come from simulated innings (`tools/match_targets.ts`), not from multiplying the one-over target. Batting: straight, cover and leg-side strokes
picked at random, 30 % lofted, normally distributed timing errors.

- Ten overs, 60 ms error, four innings each: reached 4 of 4 (Practice), 3 of 4 (Club), 1 of 4 (Pro). With 25 ms error
  and no target, three innings each: 99 to 141, 152 to 198, 156 to 174.
- Five overs, 45 ms error, four innings each: reached 3 of 4, 4 of 4 and 2 of 4.
- The computer chasing 38 / 70 / 88 in ten overs against automatic bowling, ten innings each: 17 to 34, 51 to 72 and 54
  to 88. The targets were then lowered to 32 / 64 / 78, nearer its usual score, so the chase is closer. A person bowling
  may do better or worse. Five overs: 10 to 21, 25 to 43 and 34 to 58 (six innings each).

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

## Not done

One bowler bowls the whole innings (in real cricket the bowler changes every over). A match is not saved if the page is closed.
