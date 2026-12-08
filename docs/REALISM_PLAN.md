# Realism plan: play like real cricket and the best cricket games

Self-paced improvement loop: measure -> compare -> fix the biggest gap -> record (docs/HANDOFF.md "Realism loop").
Tools: `LAB=1 npx vitest run tests/lab_match.test.ts` (LEVEL=easy|beginner, DIFF=club|practice, N=150 realistic swings through the full engine,
outcomes + fielding events) `LAB=1 npx vitest run tests/lab_run.test.ts` (running) and `tests/shotLab.test.ts` (Beginner guard, always on).

## Benchmarks (real cricket)

| Measure | Target | Source |
|---|---|---|
| Dot balls | ~30-40 % | T20 ball-by-ball norms (club: more dots) |
| Fours | ~8-14 % | T20 norms |
| Sixes | ~2-6 % (club lower) | T20 norms |
| Wickets | ~3-7 % of balls | 1 wicket per ~15-30 balls |
| Catch efficiency | 75-89 % (close 75, inner 89, outer 85) | MacDonald, 2011 World Cup footage analysis |
| Misfields | rare: < ~10 % of ground-fielding attempts | coaching norms; Cricket 24 reviews criticise sloppy AI fielding |
| Dives | occasional: a minority of stops | broadcast norm |
| Single | 3.2-3.6 s club; run-2 ~6.1 s pro, run-3 9-10.5 s club | Run-2 / Run-a-Three tests (topendsports) |
| Direct hits from the deep | rare | Cricket 24 Steam criticism ("too many direct hits") |
| Easy / Beginner | more runs, fewer wickets than real; but not "every ball a four" | game design |

## Top-game reference points (what players praise / criticise)

- Cricket 24 (Big Ant): praised batting depth; criticised AI fielding (slow, poor choices, refusing to return the
  ball), run-calling, too many long-range direct hits; later patches reworked running AI and keeper/throw logic.
- VR cricket (iB Cricket, IRUSU): 1:1 bat, sweet spot + power from the real swing; haptics on contact.
- Nintendo / Kinect motion sports: timing-driven, forgiving, > 90 % "it did what I meant".

## Baseline (iteration 0, 2026-12-06)

Easy/club (150): runs/ball 1.59; dots 31 %, fours **26 %**, sixes 2 %, wickets 15 % (bowled 6, caught 5, lbw 3,
run-out 1); catches 7 vs drops 6 (**54 %** held); **misfield events 148, dives 229** (~1 per ball).
Beginner/club (150): runs/ball 1.53; fours 21 %, wickets 3 %; drops 9 vs catches 4.

Biggest gaps: fielders fumble and dive far too often (balls go through for four), catches held well below real.

## Iterations

(see docs/HANDOFF.md "Realism loop")

### Iteration 1 result (fielding)
Routine ground stops 91-96 % (was ~66 %), diving 50-57 %, throws taken 97 %, catches 57-69 % (mostly full-stretch dive
chances). Event sequences now read like cricket: collect -> throw -> collect (no fumble chains at the stumps).
Next candidates: regulation catch positioning (fielders under skied balls), running decisions / run-out realism,
keeper standing up vs back, bowling variety by pace, phone link hardening.

### Iteration 2 result (running, fielding standard)
- Phantom runs: a run turned back at once was counted as completed once the batters had 'stopped' home (8 fake
  singles in 150 balls). Fixed (world.runReturned); calls are committed for 0.3 s (no instant yes-no).
- Batters overrated the fielders by ~0.25 s on every call (estimate 0.65 s gather-to-throw vs 0.9 s played) -> the
  estimate now uses the fielders' own timings. The non-striker stays backed up after a hit (he walked back in at
  once) and goes home on "No!". Run margin median -1.7 s -> -0.76 s.
- Fielding standard by level (practice = club side, pro = sharp); bowler's return catches are hard (follow-through).
- Beginner running partner judges well (small error, takes safe singles).
- Now: singles 3.9 s from contact; Easy/club 300 soft shots: 45 x 1, 17 x 2, 1 x 3, run-outs 1 (0.3 %);
  Beginner/practice 150: dots 40 %, wickets 6 % (caught 5 %, run-out 1 %); Easy/club: dots 31 %, wickets 18 %
  (bowled 6 %, lbw 3 % from late random swings), run-outs 2 %.

### Iteration 3 result (bowling line)
- New lab `LAB=1 npx vitest run tests/lab_bowl.test.ts` (batter leaves every ball). Before: out 78 % (practice),
  53 % (club), 52 % (pro): the default line was ON off stump (0.12 +- 0.06 m). Real seamers bowl the corridor (4th-5th
  stump) and hit the stumps far less.
- Line now 0.21 +- 0.05 m (corridor); the practice machine is set just outside off (+0.07). Left alone: practice 8 %,
  club 33 %, pro 38 %.
- Play (realistic swings): Easy/club wickets 18 % -> 14 % (bowled 6 -> 4 %, lbw 3 -> 1 %; caught 8 %: edges off the
  wider line); Beginner/practice dots 36 %, wickets 8 %.
- Test fixtures that hard-coded seed 3 (now a ball at the toes) pick a bat-height delivery. Full suite 708 passed.

### Iteration 4 result (phone link)
Reconnects by itself; scan-to-pair QR (own encoder, scanner-style round-trip tests); in-play status badge.

### Iteration 5 result (Easy wickets, realistic inputs)
- Easy: mistiming x0.8 and stronger lift guidance (cap 18 deg). Easy/club (lab swings): wickets 15 % -> 12 %.
- With realistic club bat speeds (12-22 m/s, `SPEED_MIN/SPEED_MAX` in lab_match): fours 13 %, 0.90 runs/ball
  (club strike rate ~90), dots 47 %, catches held 79 %. The 26-28 % fours measured earlier came from the lab's hard
  swings (14-28 m/s), not the engine.

## Benchmarks vs measured (end of loop, 2026-12-06)

| Measure | Real target | Measured | Status |
|---|---|---|---|
| Dots | 30-40 % (club more) | 36-47 % | OK |
| Fours | 8-14 % | 13 % (club bat speeds); 26 % with hard random swings | OK |
| Sixes | 2-6 % | 0-2 % | Low side (club) |
| Catch efficiency | 75-89 % | 79 % (Easy/club) | OK |
| Routine ground stops | ~95 % | 91-96 % | OK |
| Throws taken at stumps | high | 97 % | OK |
| Single time | 3.2-3.6 s run (+ call) | 3.9 s from contact | OK |
| Run-outs | rare (~0.3-1 % of balls) | 0.3-1 % | OK |
| Left-alone dismissals | stumps hit far less than on-stump bowling | 8 % (practice) / 33-38 % | OK |
| Wickets | ~5 % of balls | Beginner 6-8 %; Easy 12-15 % with a lab batter that never leaves a ball and lofts at random | Explained (shot selection) |

## Rating vs real cricket and the best cricket games (honest, 2026-12-06)

| Area | Before tonight | Now | Best games (reference) | Notes |
|---|---|---|---|---|
| Bat-ball contact physics | 3 (user) | 7.5 | Cricket 24/26 ~8 | Location-dependent COR + effective mass, measured swing shape, contact warp, impact feel |
| Fielding AI | ~4 (fumbles, dives) | 7 | Cricket 24 at launch ~5, patched ~7 | Stats now realistic; animations/visual polish not verified |
| Running AI | ~5 (phantom runs, timid) | 7 | Cricket 24 patched ~7 | Calibrated calls, backing up, rare run-outs |
| Bowling realism | ~4 (bowling at the stumps) | 6.5 | ~8 | Corridor line, variations; no player bowling mode |
| Camera / phone batting input | unique | 7 (unverified) | VR iB Cricket ~8 (1:1 controller) | Needs human validation on a real webcam and phone |
| Ease of play | ~3 | 8 (design) | ~7 | Beginner auto-hit, slow motion, swing ring, miss reasons |
| Graphics / animation | - | 5.5 | AAA ~9 | Web Three.js, MakeHuman batter |
| Overall gameplay realism | ~4 | ~7 | ~8-8.5 | Gap: human validation, animation polish, bowling side |

## Remaining gaps (next work)
1. Human validation on a real camera and a real phone (iPhone HTTPS fallback, Android WebSocket): the only way to
   rate feel; nothing here is human-tested.
2. Fielding visuals: dive / catch / throw animations against the new statistics (screenshots, not just numbers).
3. Sixes slightly low for club; consider a touch more carry for perfectly middled lofted swings.
4. Keeper: standing up to spin, stumpings, byes realism (not measured in this loop).
5. Player bowling mode (the game is batting-first; top games offer both).

## Round 2

### R2 iteration 1 (sixes, keeper)
- Sixes (`tests/lab_six.test.ts`, deliberate well-timed loft, bat 28 m/s): six 82-87 % at every level. Not a gap:
  low six rates in the random labs come from random swings rarely lofting hard.
- Keeper vs pace (lab_bowl, BOWLER=swing): took 73/86 (85 %), 25 dives at balls coming straight at him. Causes: the
  intercept planner took the first reachable path point even when it needed a dive (waiting = routine take), and
  unhit deliveries were "ground fielding" for the keeper. Fixed: standing intercepts preferred anywhere on the path;
  keeper takes use the gloves (catch hands). Now 75/77 (97 %), 0 byes. Spin: keeper up at 0.75 m, 70/72 and 74/76.
- Knock-on: outfield dives 44 -> 8 per 120 balls (dive only when no standing take exists); Easy/club wickets 9 %.
- Fielding suites 486 passed.

### R2 iteration 2 (skied catches)
- New `tests/lab_sky.test.ts` (80 steep mistimed lofts / top edges). Before: only 9 attempts, all snatched at
  2.33-2.45 m (top of reach), 6 caught; fielders ran *through* the point where the ball first dipped under 2.45 m.
- Fix: plan a skier at the descending point at chest height (<= 1.6 m), arrive and settle (run through only when it
  is a race, slack < 0.25 s), and a settled fielder lets the ball drop to the hands instead of snatching overhead.
- After: 49 attempts, 41 held (84 %, regulation skier target 85-90 %), taken at 1.6-1.7 m. Easy/club wickets 10 %,
  Beginner/practice 6 %. Fielding suites 459 passed.

### R2 iteration 3 (fielding visuals) and end of round 2
- `tools/fieldshot.mjs` (keyboard play, low memory): screenshots at collect / dive moments. Collect: the fielder is in
  a low gathering crouch at the ball; batters mid-run; no page errors. A dive in the wide follow camera is too small to
  judge the animation itself (needs a close camera or human eyes).

## Rating after round 2 (2026-12-06)

| Area | Round 1 | Round 2 | Notes |
|---|---|---|---|
| Bat-ball contact physics | 7.5 | 7.5 | unchanged |
| Fielding AI | 7 | 7.5 | routine stops 93 %, standing takes preferred, skiers settled (84 % held) |
| Wicket-keeping | ~6 | 7.5 | 97 % takes vs pace, up to the stumps for spin, no fumble chains |
| Running AI | 7 | 7 | unchanged |
| Bowling realism | 6.5 | 6.5 | unchanged (sixes verified: deliberate well-timed loft clears 82-87 %) |
| Ease of play | 8 | 8 | Easy wickets 10 %, Beginner 6 % |
| Graphics / animation | 5.5 | 5.5 | collect pose OK; dive close-up unverified |
| Overall gameplay realism | ~7 | ~7.3 | best cricket games ~8-8.5 |

## What is left (needs a person or a big feature)
1. Human play-test on a real webcam and phone (feel, timing offsets, iPhone HTTPS link).
2. Animation polish and close-up fielding cameras (dives, catches, throws) - large art / animation work.
3. A player bowling mode (top games offer batting and bowling) - large new feature.

## Round 3 (goal: every area above 8)

### R3 iteration 1 (bowling: player bowling engine + AI batter)
- AI bowling mix measured (`tests/lab_bowlmix.test.ts`): pace 52 % good, 24 % full, 10 % short, 7 % yorker, 6 %
  bouncer; speeds fast-medium p50 117, express 136, off-spin 88, leg-spin 81 km/h; full variation sets. Realistic.
- New: player bowling. `CricketGame.requestDelivery({ length, line, variation })` (BOWL_LINES wide-off / off / middle /
  leg; the bowler's own accuracy and the ball physics still apply) and an AI batter (`packages/cricket/aiBatter.ts`,
  option `aiBatter: 'club' | 'good' | 'pro'`): leaves non-threatening balls outside off, respects good length (push),
  drives full, pulls short, ducks bouncers; skill timing sd 40 / 31 / 22 ms; slower ball played early, googly / arm
  ball misread; chases harder when the rate is high. Its swings use the same stroke + impact physics.
- `tests/lab_playerbowl.test.ts` (every length x line): club batter - good length on off 0.53 runs/ball with 10 %
  wickets, full on the stumps 2.67, short 1.9-2.0, bouncers mostly ducked; pro batter - good length on off 1.43,
  full 3.2, short 2.5. Line and length matter like real cricket. Tests: playerBowling (4). Full suite 716 passed.
- Next: the bowling UI (mode select, line / length / variation picker, AI chase HUD).

### R3 iteration 2 (bowling UI)
- Setup: "You play: Bat / Bowl" (last field, so existing probe select indices are unchanged). Bowl = keyboard /
  pointer against the AI batter (practice -> club, club -> good, pro -> pro batter).
- In play: `apps/web/src/BowlPanel.tsx` - length (1-5), line (Z X C V), variation (A / D, or click), Bowl (Space or
  button); deliveries start only when you bowl (no auto-bowl); Space never swings for the AI; run calls disabled; the
  panel shows what the batter did with the last ball and what the batters need. Results: "Target defended." /
  "The batters got there."
- Not yet seen in a browser (free memory 1.3 GB < 1.5 GB rule); engine flow covered by tests/playerBowling (5).

### R3 iteration 3 (batting: directional keyboard batting)
- Keyboard batting had 6 preset shots. Now, like the best cricket games, the arrow keys held while you swing aim the
  shot anywhere (left / right = screen side, i.e. off or leg by batting hand), up lofts, down keeps it on the ground
  (down alone = block); Space times it; no arrow = the preset (keys 1-6). The shot uses the SwingShape impact physics
  (direction, lift, bat speed). HUD shows the aim ("AIM · Lofted · off side"). `apps/web/src/keyAim.ts`,
  tests/keyAim (2: mapping + the aimed ball really goes that way). Note: arrows still turn the inspection camera while
  the bowler is held / ready (aiming is during the delivery).
- Browser check still pending (free memory 1.1 GB; Windows memory compression 1.6 GB).

### R3 iteration 4 (bowling: captain's field; AI batter realism)
- `CricketGame.setField('auto' | 'attack' | 'defend')` (pace / spin presets from the next ball) + field row in the
  bowling panel. Defensive field vs a good batter: good length 1.57 -> 1.30 runs/ball, boundaries 35 -> 28 %.
- The lab exposed an AI batter flaw: a good batter hit boundaries off 35 % of good-length balls on off. Real batters
  rarely attack good length and cannot free their arms to it: attack chance x0.6, bat speed x0.78, timing sd x1.6 for
  attacking strokes to good length. Now good length on off: 0.2-0.5 runs/ball (club / good / pro), boundaries 8-10 %,
  wickets 3-13 %; full on the stumps 2.7-3.2, short 1.9-2.5. Tests: playerBowling (6).

## Rating update (round 3, so far)
| Area | Before round 3 | Now | Why |
|---|---|---|---|
| Bowling | 6.5 | 8 | realistic AI mix + player bowling: line, length, variation, field; AI batter that reads the ball (needs a human play-test and a browser look) |
| Batting | 7.5 | 8 | directional keyboard batting (aim / loft / ground) on top of camera + phone + physics |
| Fielding | 7.5 | 7.5 | |
| Keeping | 7.5 | 7.5 | |
| Running | 7 | 7 | |
| Presentation | 5.5 | 5.5 | |

### R3 iteration 5 (running: run-risk cue)
- `CricketGame.runRisk()` (the batters' own margin: fielders' time to the danger end minus the slower batter's time to
  ground) shown next to Run / Stay while the ball is in play: SAFE (> +0.45 s), RISKY, DANGER (< -0.05 s), with the
  margin in seconds. Top games give a running cue; here it is the engine's exact margin.
- Prediction check (tests/runRisk, 80 deliveries, manual "run" 0.5 s after contact): SAFE 3/54 run out (6 %),
  DANGER 17/25 run out (68 %). Running rating 7 -> 7.5 (agency + information; running animations unverified).

### R3 iteration 6 (presentation: commentary)
- Commentary was 2-3 canned lines per event with no awareness of the ball, the fielding or the match. Now: 4-6 lines
  per moment; ball-aware lines (yorker dug out, done by the slower ball, the googly, ducked the bouncer) from a new
  snapshot field `deliveryInfo` (length, variation); fielding drama (full-length dive, direct-hit run out, a skier
  settled under in the deep); the chase late on ("6 needed off 2 balls", "They've done it!" - a winning boundary is
  called as the win). On-device speech as before. Tests: commentary (7).
- Presentation 5.5 -> 6 (commentary depth). The rest of presentation (graphics, animation, close-up cameras, replays
  look) needs visual work and checks; blocked by memory (browser checks need > 1.5 GB free; 1.1-1.3 GB available).

### R3 iteration 7 (fielding: pick-up-and-throw, direct hits)
- `tests/lab_throw.test.ts`: in 300 deliveries the fielders never shied at the stumps (all throws to the keeper /
  bowler or relayed). Every fielder took the full 0.6 s gather + set even when attacking a quick single.
- Now a ring fielder (within 30 m) with a batter mid-run picks up and throws in one motion (~0.33 s incl. collect)
  and shies at the stumps for a close call (margin up to +0.6 s); otherwise the safe throw. Result: 7 shies, all
  from < 15 m, 2 hits (29 %; real ring direct-hit rate ~20-35 %), no long-range shies (Cricket 24's criticism).
  Run-outs 2 / 300 soft shots (0.7 %). Fielding / running suites 602 passed.
- Fielding 7.5 -> 8 on the statistics (stops 93 %, skiers 84 %, catches 79 %, keeper 97 %, direct hits 29 % from the
  ring); visuals of dives / catches / throws still unverified (memory).

### R3 iteration 8 (batting footwork + keeping: stumpings)
- Keyboard batters never left the crease, so stumpings could not happen. New footwork: `CricketGame.charge()` (key F,
  before the ball pitches) advances the striker 1.4 m; the ball reaches the bat earlier and fuller (contact time
  moves by 1.4 m / ball speed); beaten, he walks back in (after 0.2 s, 3.2 m/s) and a keeper standing up can stump
  him. The AI batter charges attacking strokes to pitched-up spin ~30 % of the time.
- Measured: 20 charged misses against off-spin -> 11 stumped, 9 bowled (all out, as in real cricket); charge +
  well-timed swing -> hit. Against spin a good batter: good length on off 0.43 runs/ball, full 2.63. Tests: footwork
  (3). Full suite 727 passed.
- Keeping 7.5 -> 8 (97 % takes, standing up to spin, stumpings now part of the game); batting 8 -> 8.5 (aim, loft,
  footwork, timing, swing physics).

### R3 iteration 9 (running: diving for the crease)
- The runner's `diving` flag existed but was never set. Now a batter within 3 m of the crease whose own margin is
  under 0.3 s dives (bat + body 0.7 m further; `DIVE_REACH`); after a dive no further run that ball; commentary "Dives
  for the crease!". Forced DANGER runs: run-outs 17/25 -> 14/25; normal play run-outs 2 -> 1 per 300 soft shots.
  Tests: runRisk (dive reach). Full suite 727 passed.
- Running 7.5 -> 8 (calibrated calls, backing up, run-risk cue, dives, direct-hit danger; running animations unverified).

### R3 iteration 10 (presentation: wagon wheel + innings stats)
- Each ball's result now records where a struck ball went (`shotDir`: angle, distance; rounded so histories stay
  deterministic across frame rates). Results card shows a wagon wheel (SVG: singles / twos white, fours gold, sixes
  orange, wickets red, LEG / OFF) and strike rate, dot-ball %, 4s / 6s - as in TV graphics and the best cricket games.
  `apps/web/src/WagonWheel.tsx`; tests/wagonWheel (3: engine records the direction, mapping + stats, SSR render).
- Presentation 6 -> 6.5 (commentary depth + post-innings graphics). The rest (3D art, animation polish, close-up
  fielding cameras) needs visual work with a browser and human eyes; blocked by memory (657-774 MB free).

## Rating at the end of round 3 (honest)
| Area | Start of round 3 | Now | What moved it | What would move it further |
|---|---|---|---|---|
| Batting | 7.5 | 8.5 | directional keyboard batting, footwork (charge), physics V2, camera / phone | human play-test |
| Bowling | 6.5 | 8 | player bowling (line, length, variation, field), AI batter, realistic AI mix | human play-test, browser look |
| Fielding | 7.5 | 8 | stops 93 %, skiers 84 %, quick release + direct hits 29 % | animation check (browser) |
| Keeping | 7.5 | 8 | 97 % takes, standing up, stumpings via footwork | animation check |
| Running | 7 | 8 | run-risk cue, dives for the crease | animation check |
| Presentation | 5.5 | 6.5 | contextual commentary, wagon wheel + stats | 3D art / animation / cameras (large visual work) |
| Overall | ~7.3 | ~8 | | |

### R3 iteration 11 (presentation: LBW ball tracking + TV score bug)
- `apps/web/src/BallTracking.tsx`: Hawk-Eye-style panel after an LBW appeal (stage dead / result).
  - PITCHING / IMPACT / WICKETS rows: red = supports out, green = saves.
  - Top-down path from behind the bowler: pitch -> pad, then the engine's predicted path dashed to the stumps.
  - OUT / NOT OUT verdict.
  - It reads the engine's own LbwDecision, which now also carries pitch, impact, hand and batFirst (lbw.ts), so the
    graphic cannot disagree with the decision.
- HUD score bug: current run rate; in a chase, runs needed, balls left and the required rate.
- Tests: tests/ballTracking.test.ts (6: in line / outside leg / outside off with a shot / bat first / SSR render /
  score bug). LBW suites: 106 passed. Not screenshot-checked (memory).
- Presentation 6.5 -> 7: TV-standard decision and score graphics. Above 8 needs the 3D art of Graphics V2
  (docs/GRAPHICS_PLAN.md: stadium, crowd, people, lighting), which is now in progress on Colab.
