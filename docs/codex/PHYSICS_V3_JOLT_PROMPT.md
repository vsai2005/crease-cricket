# Codex task: Physics V3 — Jolt Physics in the cricket game

You work in `C:\Users\vsair\OneDrive\Desktop\game` (Vite + TypeScript + three.js cricket game), branch
`feature/physics-v3`. Read `AGENTS.md` first and obey it. Do NOT commit, push, install packages, or touch git
history; leave all changes in the working tree. Claude will review and commit.

## Context
- Game physics is our own TS code: `packages/cricket/physics.ts` (ball flight: drag, Magnus, swing; bounce with
  restitution + Coulomb friction; rolling), engine in `packages/cricket/index.ts`, bat contact in
  `packages/cricket/livebat.ts` / `stroke.ts`, fielding in `fielding.ts`, surfaces in `surfaces.ts`.
- The ONLY current use of a physics engine: Rapier ray-casts the wicket box (`index.ts` ~line 2163,
  `PhysicsBackend = 'analytic' | 'rapier'`). Analytic fallback: `castAnalyticWicket` in physics.ts.
- `jolt-physics@1.1.2` (official WASM port of Jolt, jrouwe/JoltPhysics.js) is ALREADY installed. Use the
  single-threaded `jolt-physics/wasm-compat` build (no SharedArrayBuffer / COOP headers needed); typings in
  `node_modules/jolt-physics/dist/*.d.ts`. Free every Jolt object you `new` (`Jolt.destroy`) — no WASM leaks.
- Jolt C++ source for reference (read-only) is at `C:\Users\vsair\OneDrive\Desktop\JoltPhysics`
  (`Jolt/Physics/Constraints/ContactConstraintManager.cpp`, `Jolt/Physics/Body/MotionProperties.h`,
  `Jolt/Physics/PhysicsSystem.cpp` for CCD/LinearCast, `Samples/` for usage). Do not copy C++ into the repo.
- Do NOT use Terrain3D (Godot-only, not applicable).

## Goal
Make Jolt the game's physics engine for rigid-body collision and dynamics, while keeping our validated cricket ball
flight model (Jolt has no aerodynamics). Ball flight stays authoritative in physics.ts; Jolt handles what it is good
at.

## Work, in order (each step: code + unit tests that FAIL on the old code where behaviour changes)
1. **Jolt world module** `packages/cricket/jolt.ts`: async `initJolt()` (lazy, cached, same pattern as the Rapier
   loader), a `JoltWorld` class (fixed step = config `STEP`, object/broad-phase layers: STATIC, WICKET, BAT, BALL,
   FIELDER), `dispose()`. Must also load and run in vitest (node).
2. **Wicket as real bodies**: three stumps (711 mm x 35 mm cylinders, 22.86 cm total width, correct spacing) and two
   bails (barrel shape ~11 cm) per end, sitting in grooves, dynamic but asleep until hit. A ball hit transfers impulse
   (ball mass 0.156 kg, speed) to the stumps; a bail must be dislodged for "bowled/run-out" (Law 29: wicket is down
   when at least one bail is removed). Expose stump/bail transforms each frame for rendering (`apps/web/src/stadium.ts`
   draws them from the engine snapshot; keep the existing look). Reset at the next ball.
3. **Replace Rapier wicket cast with Jolt**: `PhysicsBackend = 'analytic' | 'jolt'`; ball-vs-wicket uses a Jolt
   sphere cast (CCD, no tunnelling at 45 m/s) against the real stump shapes. Remove `@dimforge/rapier3d-compat` from
   code and from `package.json` dependencies (Claude will run npm). Analytic fallback stays when Jolt fails to load.
4. **Bat-ball contact cross-check with CCD**: kinematic bat body (blade box 0.965 m x 0.108 m x 0.06 m, from
   livebat's bat pose) moved by `MoveKinematic` each step; a Jolt shape-cast of the ball against the swept bat finds
   the contact time/point/normal. Use it to replace or verify the current swept-segment test in livebat.ts — keep
   the existing assist / verdict logic and timing windows unchanged. Where Jolt and the old test disagree, log it in
   `CricketGame.attemptLog` (no gameplay change unless the old test missed a real contact).
5. **Ball vs world**: ball hits stumps at the non-striker's end (run-out direct hits), boundary rope/boards and
   fielders' bodies (capsules) through Jolt contacts with restitution/friction combined the way Jolt combines them
   (see ContactConstraintManager). Pitch/outfield bounce stays in physics.ts (it already has the measured model).
6. **Pitch bounce refinement** (physics.ts, learn from Jolt's restitution/friction handling): speed- and
   angle-dependent restitution (lower at steep impact, skid at shallow), friction that drops while sliding fast;
   keep current tuned outputs within ±10 % for a good-length 130 km/h seam ball (regression test with numbers).
7. **Performance**: the Jolt step must cost < 1 ms per 60 Hz frame on this laptop. Bodies sleep when idle; no per-
   frame allocations (reuse Jolt Vec3/RVec3 temporaries).

## Constraints
- Determinism: seeded games must give identical results twice (test it). Jolt single-thread is deterministic.
- Do not change the timing windows, difficulty balance, verdicts or UI, except drawing stumps/bails from Jolt.
- Laptop has 8 GB RAM: run ONLY the tests you touch, plus `tests/ballPhysics.test.ts tests/physicsV2.test.ts
  tests/magnus.test.ts tests/catchRule.test.ts` and `npx tsc --noEmit`. Never the full suite, e2e or lint on everything.
- Never edit files under `public/assets`, `automation/`, `tools/colab/`.

## Deliverable
- Code + tests as above, all passing.
- `docs/PHYSICS_V3.md`: what Jolt does vs what our model does, body/shape table with real dimensions, measured
  numbers (Jolt step cost, determinism check, bail dislodge on a 130 km/h hit vs a 5 km/h nudge), and what was not
  done.
- Final message: list of changed files, test commands run with results, and any open risks.
