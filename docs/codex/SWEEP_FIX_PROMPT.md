# Codex follow-up: Shot_sweep grip fails the Blender bake check

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/grip-bowling` (your uncommitted grip/bowling work is in
the tree, plus the newly installed `public/assets/bowler.glb` — do not touch that file). Same rules as before:
read AGENTS.md, no git commits, no installs, no Blender/Colab (Claude runs it).

Claude ran `tools/colab/job_batter_grip.py` on Colab. The bowler job passed every gate. The batter job stopped in
`tools/cricket/anim_bat.py` `_verify_and_preview` (line ~703):

```
Shot_sweep: baked grip failed at 0.42 s: {"spacing_m": -0.0579, "opposition_deg": 33.66, "glove_clearance_m": 0.0195,
 "top": {"radial_m": 0.018, "v_deg": 30.0, "thumb_rotation_deg": 66.9, "thumb_end_radius_m": 0.0233, "seat_error_m": 9.3e-09},
 "bottom": {"radial_m": 0.1045, "v_deg": 176.3, "thumb_rotation_deg": 66.9, "thumb_end_radius_m": 0.1095, "seat_error_m": 0.1904}}
```

So at the sweep's contact (progress 0.42) the TOP hand is seated, but the BOTTOM hand is 19 cm from its seat, 10.5 cm
off the handle axis, rotated ~180 deg (V 176 deg) and on the wrong side of the top hand (spacing negative). Likely
causes to check: the bottom-hand IK target or pole for the sweep's low, horizontal bat (bat near-horizontal, kneeling)
is unreachable or flips; the hand frame / wrap vector degenerates when the blade is near horizontal; or the sweep key
table moves the hands apart. Earlier shots (straight, cover, defend, pull?) passed — check which ones ran before
sweep in `build()` order, and make sure `Shot_loft` (after sweep, if any) will also pass.

Fix it properly (the bat path and contact progress 0.42 stay; hands fit the bat): if the reach is the issue, adjust
the sweep body pose (deeper knee/lean, shoulder turn) so the bottom hand can reach its seat; keep the gates as they
are (do not loosen them). Mirror the same logic in the runtime path (`poses.ts` sweep pose / `battingGrip.ts`) so the
game and the clip agree.

Add a pure-Python preflight in anim_bat.py (runs with local `python`, no Blender), or extend the existing self-test,
that evaluates the analytic hand targets for EVERY shot at every sampled time and fails on the same gates, so this
class of failure is caught before Colab. Run it, plus `npx tsc --noEmit` and `npx vitest run tests/grip.test.ts`.

Final report: root cause, the fix, preflight results for all shots, tests run.
