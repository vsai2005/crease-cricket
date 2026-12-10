# Codex task: umpire signals only when the ball is dead, then back to standing

Repo `C:\Users\vsair\OneDrive\Desktop\game`, current branch. AGENTS.md rules; no commits, no installs, no network.
Evidence: `docs/research/LOAD_UMPIRE_RESEARCH.md` Problem 2 (verify each claim; Claude confirmed
`umpireSignalClip` (stadium.ts ~343) returns a signal for the whole `phase === 'result'` window, which lasts up to
RESULT_MAX = 6 s while the camera is already back behind the batter waiting for the next ball, and the clip clamps
on its last frame with the arm up).

## Correct behaviour (real cricket)
- Bowler's-end umpire: standing / watching during run-up and delivery (watch pose through the delivery stride and
  while the ball is live), never signalling while the ball is live, never during pause, lobby, setup or replays.
- After the ball is dead: one signal (out, four, six, wide, no-ball; bye / leg-bye if the engine reports them and a
  clip exists, else none) played once (LoopOnce, clampWhenFinished) and held ~1.5-2.5 s max, then blended back to
  Ump_Stand. Never carried into the next ball's ready/runup. A wide/no-ball call may be signalled when the ball is
  dead (wide) / at the call (no-ball: the arm out at the call is allowed, hold until dead) — keep the engine's calls.
- Square-leg umpire: standing/watching; signals only if the game already does so for him.
- Reset all umpire state on new innings, reset(), replay enter/exit, and when leaving play.

## Do
1. A small pure state machine (new file, e.g. `apps/web/src/umpireSignals.ts`): input snapshot fields + time;
   output clip name + clip time + blend weight. Use it from stadium.ts; keep `?umpclip=0` procedural fallback
   consistent with it.
2. Fix `bindUmpClips` loop/clamp settings; pass the lobby/pause state through `draw` -> posing.
3. Tests (`tests/umpireSignals.test.ts`) that FAIL on the old logic: no signal during runup/delivery/flight/pause;
   signal starts only after the ball is dead; signal ends (Ump_Stand) within 2.5 s and before the next runup even
   if phase 'result' lasts 6 s; reset on new ball/innings/replay; four/six/out/wide/no-ball map to the right clips.
4. If you can, check from the GLB (node script reading public/assets/umpire.glb with three's GLTFLoader in node or a
   JSON parse of the glTF) that Ump_Stand never raises a wrist above the shoulder; report the result.

Tests to run: `npx tsc --noEmit`, `npx vitest run tests/umpireSignals.test.ts tests/assets.test.ts`.
Final report: root causes confirmed/wrong, changed files, test results.
