# Controls v3: manual batting (2026-12-20)

Request: "make the manual controls like the other cricket games". This follows [Controls v2](CONTROLS_V2.md).

## What other games do

| Pattern | Seen in | Here before | Now |
|---|---|---|---|
| A choice of simple or detailed controls | [Cricket 24](https://realsport101.com/article/cricket-24-controls-guide) (Arcade, Standard, Pro), [WCC3](https://www.levelwinner.com/world-cricket-championship-3-beginners-guide-tips-cheats-strategies-to-win-more-matches/) (button, pull, swipe) | One set of five buttons | Easy (default) and Pro |
| One main Hit button at the lower right | WCC3 | Front Foot and Back Foot, the same size | Hit, the largest button |
| A defensive shot | Cricket 24 | Only by Back Foot with a centred stick | Defend |
| Run and Cancel controls during the run | Cricket 24, WCC3 | Small, above the joystick, with the spent shot buttons still shown | Run and Stop take the shot buttons' place |
| Looking at the field before choosing the shot | [Dream Cricket](https://gamingonphone.com/guides/dream-cricket-2024-beginners-guide-and-tips) (field map) | A plain joystick | The joystick is the field map |
| Swipe in the shot's direction | [WCC3](https://gamingonphone.com/guides/world-cricket-championship-3-beginners-guide-and-tips), Dream Cricket | Already here | Kept in both styles |
| Timing result for each shot | WCC3, [Cricket League](https://gamingonphone.com/guides/cricket-league-beginners-guide-tips-and-strategies) | Already here | Kept |

The pages are third-party guides, some from 2020 and 2021, so the games may have changed since.

## What changed

- **Easy.** Hit picks the foot from the length (`autoFoot`). Defend blocks along the ground whatever the aim. Loft and
  Advance stay. The keys and gamepad buttons are the same as for Front and Back (W / S, A / B).
- **Pro.** Front Foot, Back Foot, Advance, Leave and Loft, as before. Settings → Controls → Batting style.
- **Buttons act on touch-down.** They acted when the finger lifted, so the stroke began late. The timing was, and is, judged from the touch-down.
- **Field map** (`input/fieldMap.ts`). Dots are the fielders' waiting places for this ball. The aimed line is green, or
  amber when a fielder stands within 11 degrees of it. It does not predict whether the ball will beat him.
- **Run guard.** A tap on Run or Stop in the first 0.3 s is ignored, so a second tap on Hit does not call a run.
- The main button lights up once the ball is bowled, the hint under the title names the keys in use, and the layout
  editor switches between shot and running buttons.

Nothing changed in `packages/cricket`: timing windows, shots and running are the same.

## Speed

Low quality, 4x CPU slowdown, Intel HD 6000, six alternating runs of the old build (`3d9ba27`) and the new one. An emulation
on a laptop, not a phone test.

| | Old, runs 1 to 6 | Mean / median | New, runs 1 to 6 | Mean / median |
|---|---|---|---|---|
| Frames per second (cap 30) | 29.85, 29.79, 29.78, 29.91, 29.83, 29.72 | 29.8 / 29.8 | 29.79, 29.79, 29.70, 29.71, 29.65, 29.73 | 29.7 / 29.7 |
| Worst window (fps) | 28, 28, 27, 27, 28, 27 | 27.5 / 27.5 | 27, 28, 28, 28, 26, 27 | 27.3 / 27.5 |
| Draw time, 95th percentile (ms) | 43.3, 41.7, 42.6, 42.6, 42.3, 42.6 | 42.5 / 42.6 | 42.0, 44.2, 43.9, 43.8, 44.1, 41.3 | 43.2 / 43.8 |
| Automatic resolution | 0.95, 0.95, 0.95, 0.95, 0.80, 0.90 | 0.92 / 0.95 | 0.90, 0.85, 0.80, 0.85, 0.80, 0.95 | 0.86 / 0.85 |
| Time to playable (ms) | 10391, 10516, 10520, 10774, 10376, 10695 | 10545 / 10518 | 10461, 10660, 10899, 10483, 10336, 10282 | 10520 / 10472 |

Draw calls (34) and triangles are unchanged. The automatic resolution settled a little lower in the new runs. In both
builds the low values go with the runs where the match opened in about 2 s instead of 3 s, so the cause is not settled:
it may be when the sample starts, or a small cost of the new controls.

## Known test limits

`game.spec.ts` "a manual six-ball over completes" allows 120 s for the over. On this laptop it failed in both runs with the
new controls, by time only. Timed with a longer limit in a scratch copy, every over finished and the rest of the test passed:
old build 109.3, 144.5, 144.5 and 120.6 s; new build 117.7, 114.4, 133.8 and 133.2 s. The committed limit is unchanged.

The desktop W-key test once missed the timing message although the shot was played. It did not repeat in 12 runs on each
build, and the cause was not found.
