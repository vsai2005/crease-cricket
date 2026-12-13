# Realistic players plan (QUEUED, received 2026-12-12)

Sai's plan. **Start once the physics plan (docs/PHYSICS_PLAN_QUEUED.md) is finished.** Work without asking, commit
after each step, list small choices at the end. Stay inside the 12 MB model budget.

1. Checks first: script rendering fixed side-on and behind-the-bowler frames at key moments (stance, backlift peak,
   contact, bowler back-foot and front-foot contact, release, keeper and slip crouch), a bone-angle test helper, and a
   script printing every GLB size and the total.
2. Proportions and kit: one shared skeleton, about 7.5 head heights, slimmer wrists. Add pads, gloves, helmet with
   grille, keeper kit, caps. Whites and coloured kit as texture swaps.
3. Grip: bat in the top hand, bottom-hand socket just below on the handle, solve the bottom arm with CCDIKSolver after
   the mixer. Test: hands within 2 cm of the handle every frame.
4. Batter clips from free mocap retargeted in Blender: stance (feet about 40 cm, soft knees, level head), trigger step,
   backlift face toward slips, forward and back-foot defence, drive, cut, pull, sweep, loft with follow-through.
5. Bowler: run-up, bound, side-on or semi-open back-foot contact, front knee 150 degrees or straighter at landing, high
   release, follow-through off the pitch; spinner hand poses. Test: fail clips over 15 degrees elbow extension.
6. Fielders: real distances (infield 18-37 m, circle 27 m, slips by keeper, outfield on the rope). Walk in with the
   bowler, split-step crouch at release, then chase, long barrier, throw, dive, slide, catch.
7. Polish: foot locking with IK, look-at on head, neck and chest toward the ball for everyone, 0.1-0.2 s crossfades,
   random fielder timing. Tests: planted foot slides under 1 cm, bat never enters pads.
8. Strip bones, resample to 30 fps, compress with glTF-Transform. Confirm under 12 MB and no frame-rate drop.
