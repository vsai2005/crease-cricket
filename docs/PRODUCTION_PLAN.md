# Production plan

Written 2026-12-22 for the merged game: camera batting, manual controls v3 and matches of 1, 5 or 10 overs.
The facts in "What is missing today" were checked that day in the code or in a production build. The table under "Progress"
shows what has been built since.

## Progress

Each finished item is one commit and one local tag, so any of them can be undone on its own.

| Item | Checkpoint | State |
|---|---|---|
| 1.1 Tests before each website update | `checkpoint-1.1` | Built. It first runs on GitHub at the next push |
| 1.2 Azure settings file | `checkpoint-1.1` | Built. Same |
| 2.1 Updates never end a match | `checkpoint-2.1` | Built and replayed in Chrome with two builds. It also covers most of the download work in step 3: a first visit is now 43 MB, an update about 7 MB |
| 2.2 New balls in every match | `checkpoint-2.2` | Built. `?seed=2026` replays one match, for tests |
| 2.3 Five bowlers who take turns | `checkpoint-2.3` | Built. Nobody bowls more than a fifth of the overs. Targets set again to match (`MATCH_LENGTH.md`) |
| 2.4 Saved after every ball, "Continue match", Back pauses | `checkpoint-2.4` | Built and replayed in Chrome: left, reloaded during a ball, continued, finished |
| 2.5 Error screen, lost graphics, screen stays on | `checkpoint-2.5` | Built and forced in Chrome: graphics lost three times, a game that fails in every frame, a failed download |
| 2.6 No developer pages for players | `checkpoint-2.7` | Built. The Motion Lab needs `CREASE_LAB=1` at build time. The phone link stays, because part 10 below puts it on the public site |
| 2.7 Privacy page, credits page, licence | `checkpoint-2.7` | Built. All rights reserved, contact on the GitHub page (owner's choice). A test fails when a library or outside source is missing |

## The owner's list, night of 23 December 2026

The owner asked for every part of the game at the level of the best cricket games: easy and fun on Practice, realistic and
hard on Pro. Each part goes the same way: research, plan, build, look at it on screen, checkpoint. Then a second round over
everything. "Done" means seen working. Webcam and phone play stay "ready to try" until a person has played them.

| Order | Part | Checkpoint | State |
|---|---|---|---|
| 1 | Safe match: error screen, lost graphics, screen stays on, privacy and credits pages, licence, no developer pages | `checkpoint-2.5` to `2.7` | Done |
| 2 | Batting controls: a new look for the buttons, a clean stick, the field on a round map of its own in a corner. Also a pitch map to bowl with | `checkpoint-3.1` | Done |
| 3 | Fielders and keeper: look at the target, a real throwing action, catches, dives, the receiver ready at the stumps | `checkpoint-3.2` | Done |
| 4 | Camera that follows the ball, like television | `checkpoint-3.3` | Done |
| 5 | Batter, bowler, fielders and umpires: look and actions | `checkpoint-3.4` | Done |
| 6 | Stadium, ground and light | `checkpoint-3.5` | Done |
| 7 | Bat, ball and catching: physics, feel of a shot, sounds | `checkpoint-3.6` | Done |
| 8 | Full match: toss, bat and bowl, chase | `checkpoint-3.7` | Done |
| 9 | Webcam play | `checkpoint-3.8` | Built. Plays the swings in a video of a real person. Ready to try with a real webcam |
| 10 | Phone as bat on the public site, with a free helper on Azure | `checkpoint-3.9` | Built. Ready to try with a real phone |
| 11 | Speed: frame rate, loading and a sharp picture on phones. The frame rate is also measured before and after each graphics part | `checkpoint-3.10` | Done |
| 12 | Second round, movement: everybody's running, batters between balls, taking guard, picking up, smooth replays, no jumps | `checkpoint-4` | Done |
| 13 | Whole test matches, every test, push, check of the live site | `checkpoint-4.1` | Next |
| 14 | A grown-up look for the controls, menus and ball, and less work for every frame | - | Built and tested on the laptop. Needs the owner's look and a real phone |
| 15 | Richer graphics, after the look of Cricket 26 and Dream Cricket 2026 | - | Built and tested on the laptop. Needs the owner's look and a real phone |

### A television ground (row 15)

The owner asked for the graphics of Cricket 26 and Dream Cricket 2026. Their store pictures were studied, not copied: no names, logos,
kits or faces of theirs are in the game. What makes that look, and is now here on every setting:

- **Lit ribbons round the tiers** (`render/ribbon.ts`). They move slowly and change for a four, a six and a wicket.
- **The roof.** Pale cloth with the sun behind it by day; washed in the ground's red at night (`render/standDetail.ts`). By day the stadium
  throws its real shadow on the field, and players walk in and out of it (`render/roofShade.ts`).
- **Rooms with their lights on** in the pavilion and behind the lower tier.
- **The crowd wears the two sides' colours**, and the stands are lit as brightly as the field asks for.
- **Players** shine in the sun by material (helmet, pads, boots, skin, cloth) and carry the ground's name on the chest.
- **Clouds with edges**, a finer lawn, a clean 30-yard line, slats on the sightscreens.
- **The score bar** is solid, with the batting side's colour behind the runs.

Pictures: [day, phone](graphics-v2/broadcast/day-phone.jpg), [night, phone](graphics-v2/broadcast/night-phone.jpg),
[night, Balanced](graphics-v2/broadcast/night-balanced.jpg), [whites](graphics-v2/broadcast/whites.jpg).

**Speed.** 18.4 ms for a whole frame on Performance, against 22.1 for `9da0684` ([PERFORMANCE.md](PERFORMANCE.md)).
**Checks.** Vitest 1,335 passed, 9 skipped; 19 of 19 browser tests; lint, types and build pass.

Still behind those two games: faces and hands seen close, cloth that moves, blades of grass that stand up, and the blurred background of a
long lens. They run as installed games (Dream Cricket's download is about 1.5 GB); this one is a web page.

### A calmer look and faster frames (row 14)

The owner said the colours of the controls and the ball looked like a children's game. One look for the whole app replaces the navy,
orange and yellow: dark glass, thin edges, ivory text and one pale brass accent, with drawn icons in place of symbols.
Pictures: [before](graphics-v2/calm/before-day.jpg), [day](graphics-v2/calm/now-day.jpg),
[night](graphics-v2/calm/now-night.jpg), [red ball](graphics-v2/calm/now-red-ball.jpg).

- **Ball.** Stitched leather, white or deep red, with a soft trail (`render/ballPaint.ts`). No bright ring or glow.
- **Kits, crowd, boards and light** are less saturated, so that the ball and the players stand out.
- **Speed.** 22 % less work for a whole frame on Performance. Numbers: [PERFORMANCE.md](PERFORMANCE.md).
- **Checks.** Vitest 1,326 passed, 9 skipped; 19 of 19 browser tests; lint, types and build pass.

### Last checks before the push (`checkpoint-4.1`)

Whole matches played in the running page, and a clean copy built and tested the way GitHub does it, found four faults. All fixed:

- **One-over matches.** The computer blocked every ball, whether it batted first or needed one run to win, because a single over
  had no tempo. It now makes about 8 (Practice) or 13 (Club, Pro) in its over, and knocks off a tiny target in 97 of 100
  or more (`aiTempo`, simulated). Longer matches bat as before.
- **Advance** looked like a jog for a run, bat in one hand. The batter now skips down side-on with both hands on the bat
  (`render/skipDown.ts`), finishes the stroke, and then runs or walks back.
- **The ball right after a hit** was drawn out sideways when the camera turned with it. Its own movement alone does that now
  (`ballSmear`).
- **The offline copy** threw away files that were still arriving when another one failed. They are kept (`tools/build_pwa.mjs`).

### Second round: movement (`checkpoint-4`)

Measured in the running game: every player's head, hips, hands and feet, and the ball, in each drawn picture. A move no person
could make in that time counts as a jump. Before: hundreds of them in five balls. After: one, of 30 cm, in 4,509 pictures.

- **Running.** The captured run was played as if two steps covered 2.44 m; its feet cover far more, so legs went round almost
  twice too fast and planted feet slid about 40 cm. `render/gait.ts` now sets the stride by speed (1.9 to 3.8 steps a second)
  and a planted foot stays within 8 cm. Fielders, both batters, the umpire and the bowler's run-up share it. The bowler
  always reaches his action on the same foot.
- **Batters.** They stand up with the bat in one hand between balls and take guard as the bowler runs in. The non-striker walks
  out of his ground with the bowler. The bat goes from hand to hands smoothly. Left-handers had their name and number in mirror
  writing.
- **New batter, changed ends.** Shown after a cut to the batting camera, never as a swap on screen.
- **Replays** were a row of held pictures (up to 14 screen frames each in slow motion). `between()` in `replay.ts` now draws
  what happened between two of them, through the points where the ball met the bat and the ground.
- **Fielders** go down for a ground ball while it is on its way. A ball is taken when it is in the hands (at most half a metre away), not
  when it enters the reach of a dive: 81 of 535 takes used to jump more than 1.2 m, now 15 of 545. Runs and wickets stayed the
  same (6.83 and 6.79 an over on Club, 7.44 and 7.47 on Pro).

## The steps

| Step | What players get | What the owner does |
|---|---|---|
| 1. Safe base | A broken update cannot reach the website | Approve the push |
| 2. Release blockers | Every match is different, and a match is never lost | Choose a code licence |
| 3. Phones and speed | Sharper picture, smoother play, faster start | Read numbers off a phone |
| 4. Gameplay | Full match, first lesson, career, real sounds | Play it and comment |
| 5. Graphics | Better stands and players, evening and night matches | Accept the pictures on a phone |
| 6. Camera batting (Beta) | Faster, more accurate camera play | Play the webcam checks |
| 7. Android app | An app that works offline | Open a Google Play account |
| 8. Testers and launch | Public release | Find 12 testers for 14 days |

Speed comes before graphics because every graphics gain costs frame time, and nothing has been measured on a real phone
yet. Step 6 can run beside steps 3 to 5.

## What is missing today

| Finding | Effect on players | Step |
|---|---|---|
| The Azure workflow builds and deploys each push without running a test | A mistake goes straight to players | 1 |
| There is no `staticwebapp.config.json`. The headers in `render.yaml` work only on Render | Azure gets none of our camera, cache or file type settings (it sends its own basic security headers) | 1 |
| When an update is published, the page reloads by itself, even during a match (`main.tsx`, `controllerchange`). Reproduced in Chrome | The match is lost and the player is back in the lobby | 2 |
| A match is not saved when the page closes, and nothing handles the phone's Back button. Ten overs take roughly 15 to 20 minutes (estimate) | A phone call can cost the match | 2 |
| Every match uses the seed 2026 (`main.tsx`, lines 98 and 733) | The balls repeat from match to match and can be learned by heart | 2 |
| One bowler bowls all ten overs. Four bowlers and a bowling machine exist in `bowling.ts` | Repetitive, and against the rules of cricket | 2 |
| No error screen, no recovery from a lost graphics context, no error reports | A crash is a blank page, and we never hear of it | 2 |
| Nothing keeps the screen awake | The screen may turn off during camera play | 2 |
| Phone-as-bat needs a relay that exists only on the development and home Wi-Fi servers | It cannot work on the public site | 2 |
| The lobby footer links to the Motion Lab, a developer page | Confusing | 2 |
| No licence file, privacy page or credits page | Google Play requires the privacy page | 2 |
| Low draws 717 × 331 on an iPhone-size screen and stretches it 3.5 times, without edge smoothing. It can drop to 506 × 234 | The pixelated picture the owner reported | 3 |
| A phone's first visit downloads 30.7 MB to play and then 41.5 MB again for offline use, 72 MB in total | Slow start, uses up mobile data | 3 |
| Every update downloads the full 41.5 MB again, even if one file changed | The same, after each push | 3 |
| `quaternius_base.glb` (5.6 MB) is in the offline copy, but only the asset viewer uses it | Wasted data | 3 |
| All sound is generated in code | Thin bat, crowd and stadium sound | 4 |
| Results are stored but never shown. No career, tournament or records | Little reason to come back | 4 |
| Camera batting has never been tested with a real person (`HUMAN_TEST.md`) | Its accuracy in play is unknown | 6 |

Download sizes are file sizes before the host compresses text, measured on the merged build at 844 × 390.

## Step 1. Safe base

- Bring the merged game to `main`. Type check, lint, build and 1,156 unit tests pass. In the full browser run 16 of 18 tests
  passed. The laptop slept for two minutes during that run; the other two tests passed when run again.
- Run type check, lint, unit tests and build in GitHub Actions, and deploy only when they pass. Try the browser tests there
  too. If software graphics make them too slow, keep them on the laptop.
- Add the Azure config: camera permission, file types and cache rules. Files in `/assets` can keep the long cache: scripts
  have a hash in their name, and models get a new version in their address with every build (`assetUrl.ts`). Leave the file
  itself out of the offline copy. Azure answers 404 for it, and one missing file stops the whole copy from installing.
- Working rules: one agent per branch, merge often, one browser test at a time, lid open and charger in.

Done when: a failing test stops a deploy.

## Step 2. Release blockers

- Never reload during a match. Show "Update ready" in the lobby instead.
- Save after every ball and offer "Continue match". The Back button pauses the game.
- A new seed for each match. Tests keep a fixed one.
- At least five bowlers, pace and spin. No bowler bowls more than a fifth of the overs (two in ten).
- An error screen with "Restart", recovery from a lost graphics context, and a wake lock during play.
- Hide phone-as-bat on the public site until it has a hosted relay. Leave the Motion Lab and the asset viewer out of the
  player build.
- Privacy page, credits page (from `ASSET_MANIFEST.md`) and a code licence. The repository is public.
- Split `main.tsx` into setup, match, camera and results as these parts are touched.

Done when: ten matches in a row can start, be closed, resume and end without an error, and no two are the same.

## Step 3. Phones and speed

- Measure first, with `?perf=1`: the owner's phone, a cheap Android phone and a mid-range one.
- Low: more pixels, light edge smoothing and a floor above 0.6, as far as the frame rate allows.
- Auto: reach Balanced sooner on a good phone, and try again later after a step down.
- Downloads: build the offline copy from files the game already has, fetch only changed files on an update, drop unused
  files, compress `stadium.glb` (15.3 MB) and load by quality level.
- Wrap today's game as a bare Android app and compare its speed with Chrome on the same phones. This settles the route for
  step 7 early.
- Play for 30 minutes and watch heat, battery and memory.

Done when: a mid-range phone holds 30 frames a second for a full match with under 5 % of frames over 50 ms, and a first visit
uses under 25 MB.

## Step 4. Gameplay

- A full match: toss, bat and bowl, chase, result, player of the match.
- An interactive first lesson: aim, Hit, Defend, Loft, Run.
- Bowlers with a plan, fields that react, computer batters with different styles, a choice of pitch.
- Reasons to return: a short career, a tournament against fictional teams, a daily target, records, kit to unlock.
- Recorded bat, crowd and stump sounds, CC0 or our own. The generated sound stays as the fallback.
- Better feedback: why you missed, a wagon wheel, a replay to share.
- Comfort: colour-blind safe ball and timing colours, a Hindi version. The buttons can already be moved and resized.

Done when: five new players finish the lesson without help, and at least three start a second match on their own.

## Step 5. Graphics

- Pavilion, stands and concrete first. They look plainest now.
- Players: faces, cloth folds, hands and gloves, more body and kit variety, better run, dive and throw motion.
- Broadcast look: day, evening and night matches, ball trail, dust, wicket and boundary close-ups.
- Pitch wear and footmarks that grow over the match.
- Each change has before and after pictures and stays inside the draw call limits: phone Low 60, phone High 120, Ultra 300.
- Original or CC0 assets only, made in Blender on the owner's existing Colab units.

Done when: the owner accepts the pictures on a phone, and the speed from step 3 still holds.

## Step 6. Camera batting (Beta)

- A person plays the checks in `HUMAN_TEST.md`. This comes before any more tuning on generated swings.
- Repeat the speed test on a quiet laptop. The latest slow run (21.8 draws and 9.3 trusted poses a second) overlapped with a
  match test in the other folder.
- Bring the age of the pose data from 134–164 ms to 100 ms or less, at 20 poses a second.
- Tune on real players with landmark data only, never video, and only with their consent.
- The twelve recognised strokes play as six engine shots. Add engine shots for the cut, flick and scoop.

Done when: `HUMAN_TEST.md` passes with three people. Until then the menu says Beta.

## Step 7. Android app

- Wrap the web game with Capacitor. It keeps one codebase, puts the game files inside the app and gives native vibration
  and wake lock. If the test in step 3 shows it is clearly slower than Chrome, use a Trusted Web Activity instead.
- Build it in GitHub Actions, so the 8 GB laptop does not have to run Android Studio.
- Google Play rules, read on 2026-12-22:
  - target Android 16 (API 36);
  - 16 KB memory pages, or updates are blocked from 1 February 2027;
  - a base module of up to 500 MB, so our size fits;
  - a privacy policy and the Data safety form, even when nothing is collected;
  - crash rate under 1.09 % and freeze (ANR) rate under 0.47 %;
  - a session is slow when over 25 % of its frames take longer than 50 ms.
- Camera images stay on the device, which Google does not count as collected data. The policy should say so.
- iPhone comes later. App Store uploads need Xcode 26, which needs macOS 15.6 or newer, and this Mac runs macOS 12. Until
  then iPhone players use the website.

Done when: the signed app plays a full match offline on two phones.

## Step 8. Testers and launch

- Personal Play accounts created after 13 November 2023 need 12 testers for 14 days in a row. Start looking for them early.
- Store page: our own art, honest screenshots, no real players, teams or logos.
- Ask before adding crash or usage reports, and keep them anonymous.
- India's Online Gaming Act bans games played for money. Keep the game free of stakes and cash prizes. Get legal advice before
  adding purchases, children's accounts or esports.
- Release to a small share of players, watch crashes for a week, then widen.

## Costs

| Item | Cost |
|---|---|
| Website on Azure's free plan | Free up to 100 GB a month: about 1,400 first visits at today's 72 MB, 4,000 at 25 MB |
| Automatic tests on GitHub | Free while the repository is public |
| Google Play account | 25 US dollars, once |
| iPhone app (later) | 99 US dollars a year, and a newer Mac or a cloud Mac |
| Online multiplayer (not planned) | Servers, paid every month |

## Not now

- A rewrite in Unity or C#. It would rebuild everything that already works, and the problems above are pixels, downloads and
  missing features, not the language.
- Online multiplayer, money games, real player names or team logos.

## Ready to release when

| Check | Limit |
|---|---|
| Automated tests | All pass on a quiet machine |
| Frame rate, mid-range phone, full match | 30 a second, under 5 % of frames over 50 ms |
| First visit | Under 25 MB |
| Crash and freeze rates in the closed test | Under 1.09 % and 0.47 % |
| Matches | Different every time, can be resumed, survive an update |
| New players | Finish the lesson without help |
| Legal | Privacy page, credits page, Data safety form |
| Camera mode | Passed `HUMAN_TEST.md`, or labelled Beta |

The 25 MB and 5 % limits are our own, not Google's.

## Sources

- Google Play: [target API level](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en),
  [16 KB pages](https://developer.android.com/guide/practices/page-sizes),
  [app size](https://support.google.com/googleplay/android-developer/answer/9859372),
  [closed testing](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en),
  [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en),
  [registration fee](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en)
- Speed and crashes: [Android vitals](https://developer.android.com/topic/performance/vitals),
  [slow sessions](https://developer.android.com/games/optimize/vitals/slow-session)
- App wrapper: [Capacitor 8 target SDK](https://capacitorjs.com/docs/v8/android/setting-target-sdk)
- Apple: [upload requirements](https://developer.apple.com/news/upcoming-requirements/),
  [Xcode system requirements](https://developer.apple.com/xcode/system-requirements/),
  [developer program](https://developer.apple.com/programs/enroll/)
- Hosting and tests: [Azure Static Web Apps quotas](https://learn.microsoft.com/en-my/azure/static-web-apps/quotas),
  [configuration](https://learn.microsoft.com/azure/static-web-apps/configuration),
  [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage)
- India: [Online Gaming Act and rules](https://www.lexology.com/library/detail.aspx?g=810a746c-4dc9-49e9-818c-5c85a517b1ed)
