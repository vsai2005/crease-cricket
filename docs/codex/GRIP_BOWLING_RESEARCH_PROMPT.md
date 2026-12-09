# Deep research: batting grip and bowling action realism (research only, no code changes)

IMPORTANT: Do NOT run any terminal/shell commands (they are blocked). Use only file-reading and web search/fetch tools.
Do not edit any files. Output the full report as your final answer in Markdown.

Project: browser cricket game (three.js 0.187, our own skeleton, MakeHuman/MPFB bodies). Read first:
docs/research/CHARACTER_ANIM_RESEARCH.md (previous report), docs/GRAPHICS_PLAN.md ("Batter stance and grip",
"Animation pass", "Hand-keyed bowling action clip" sections), apps/web/src/rig.ts (grip, seatBottomHand, IK),
apps/web/src/poses.ts (poseBatter, poseBatterLive, poseBowler), apps/web/src/stadium.ts (bat socket, poseBowlerAt,
calibrateBowler), tools/cricket/anim_bat.py, tools/cricket/anim_bowl.py, packages/cricket/bowling.ts (release point,
RELEASE_BEHIND_FOOT, bowlerSideX), tools/ikprobe.mjs, tools/gripcheck.mjs, tools/releaseprobe.mjs, tools/bowlaction.mjs.

Problem: the player says the way the batter HOLDS the bat and the way the bowler BOWLS do not look real.

## Part A — Batting grip (coaching + biomechanics, then our code)
1. Correct grip per coaching manuals (ECB / Cricket Australia / MCC coaching): hand spacing on the handle, top vs
   bottom hand, the "V"s between thumb and forefinger lined up between splice and outside edge, finger wrap, knuckle
   alignment, bat face angle in stance, pick-up (backlift) direction, wrist cock, how the grip changes in drive /
   pull / defence / sweep, bottom-hand relaxation. Give numbers where sources do (angles, cm).
2. Audit our implementation: socket placement on the handle, palm orientation (are palms facing each other / thumbs
   wrapping the handle?), finger curl in rig.grip, wrist roll, forearm twist, elbow position in stance and backlift,
   whether the bat face is open/closed relative to hands. List each concrete error with file:line.
3. Fix design: exact target hand transforms relative to the bat (positions along handle axis, roll about it), finger
   curl values per joint, wrist/forearm twist distribution, and a measurable check (e.g. extend tools/gripcheck.mjs:
   palm-to-handle distance, thumb wrap angle, V alignment angle) with pass thresholds.

## Part B — Bowling action (fast and spin)
1. Biomechanics of a legal fast-bowling action with phase timings and angles: run-up speed, gather/bound height,
   back-foot contact (side-on / front-on / mixed, shoulder-hip separation, counter-rotation limits), front-foot
   contact (knee angle: braced vs flexed), arm path (straight arm circle; Law 21.3: elbow extension <= 15 deg from
   upper arm horizontal to release), non-bowling arm pull-down, trunk flexion, wrist position and seam
   presentation at release, release height ~ 1.1-1.2 x stature, follow-through direction and deceleration.
   Cite sport-science papers (e.g. Portus, Bartlett, Elliott, Ferdinands, Worthington) with links.
2. Spin bowling (finger and wrist spin): shorter run-up, pivot on front foot, wrist/finger action, release height.
3. Audit our Bowl / RunUp clips (anim_bowl.py keys, timing at 30 fps, release at 0.7333 s) and poseBowler against
   those numbers: list each deviation (e.g. no shoulder-hip separation, frozen clavicles, synchronous keys, arm path
   not a circle, wrong front-knee angle, head not stable, follow-through direction) with file:line.
4. Fix design: revised key-pose table (time, pelvis/thorax yaw, front knee angle, bowling-arm angle, front-arm angle,
   head) for one fast and one spin action, kinetic-chain timing offsets, how to keep the engine's release point and
   RELEASE_BEHIND_FOOT exact, and measurable checks (extend tools/bowlaction.mjs / releaseprobe.mjs: elbow extension
   at release <= 15 deg, release height, shoulder-hip separation, front-foot landing vs crease).

## Deliverable
Ranked fix list for grip and for bowling (visual gain / effort), each with files to change, numbers, risk, and the
verification command. Flag anything needing paid assets or accounts. Note what needs a human eye check.
