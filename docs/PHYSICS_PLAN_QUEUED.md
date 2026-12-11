# Physics upgrade plan (QUEUED, received 2026-12-12)

Sai's plan, received while Graphics V3 was in progress. **Start only after the graphics steps (1-10) and the queued
sound, menu and bug-pass work are done.** Branch from the latest commit, one commit per step, all tests green.
Confirm the code matches the description and adjust where it doesn't. Numbers marked (est.) are starting values to
tune. Sai asked not to be asked anything: settle small choices, list them in the report. **Install no new packages.**

Note (Claude, 2026-12-12): no "sound, menu, bug-pass" queue was found in docs/HANDOFF.md or this session; it may
come from another session. Check with Sai's latest messages before starting; if nothing turns up, start after
graphics step 10.

## Baseline before step 1
- Launch check at 22 / 26 / 30 m/s.
- 300 keyboard strokes on club with tools/playfeedback.mjs: fours, sixes, run-outs, wickets.
- After each step, report the change against this baseline.

## Steps
1. **Air drag.** packages/cricket/physics.ts: F = 0.5*rho*A*Cd*|v_rel|^2 against the air velocity (rho 1.2, ball d
   72 mm, m 0.156 kg, Cd 0.45 est.), optional wind. Retune exit speeds so drives still reach the rope.
2. **Swing.** Side force Cs*0.5*rho*A*v^2 along the seam's sideways axis. Re = rho*v*D/1.8e-5. New ball: Cs
   +0.25..0.35, flips to reverse (-0.05..-0.12) above Re 1.8-2.15e5. Old ball (wear): Cs +0.1..0.45, reverse
   -0.1..-0.3, flip at or below Re 1.5e5. Peak at seam angle 15-20 deg; scale down below 5 rev/s backspin. Draw each
   ball's Cs from the seeded RNG: 44 % under 0.1, 41 % 0.1-0.3, 15 % above 0.3. Test: Cs 0.3 bouncing 15 m from
   release moves about 0.5 m.
3. **Pitch bounce.** Impulse model: normal e_n; friction impulse mu*(1+e_n)*m*|v_n| against contact-point slip; if it
   stops the slip the ball leaves rolling (v' = (v + k*r*w)/(1+k), k = 0.35 est.). Apply the impulse to spin (sidespin
   turns, topspin kicks on). Per pitchKind: e_n 0.30-0.45, mu 0.25-0.60 (est.). Seam deviation: rotate the friction
   direction by up to +/-3 deg (est.) by seam angle and moisture, seeded. Wear raises mu and the spread of e_n over
   overs; footmark patches with higher mu sharing positions with the footmark decals.
4. **Magnus and spin decay.** Lift C_L*0.5*rho*A*v^2 along w x v, C_L ~0.2 at S = r*w/v 0.25 (est.); spin decay
   1-2 %/s (est.). Spinners 20-25 rev/s.
5. **Bat.** Keep livebat.ts. Exit direction from the face normal at contact; beyond ~4.5 cm off the midline turn the
   normal round the edge, up to 90 deg at the edge (est.). Tangential friction impulse (mu 0.3-0.4 est.) so shots gain
   backspin / topspin / sidespin; carry incoming spin in. Test: rebound speed peaks 15-20 cm from the toe.
6. **Loop and collisions.** Accumulator loop at 1/120 s, frame time capped at 0.25 s, render interpolated by alpha
   (slerp rotations). Swept sphere-vs-capsule for stumps, bails, rope, and the bat in its moving frame. Test: a seeded
   over run twice gives identical state hashes.
7. **Laws.** Wicket down when a bail is fully removed or a stump knocked out (Law 29). Six only if the hit first lands
   beyond the rope; touching the rope counts as beyond (Law 19). Animate bails / broken stumps with existing code after
   the sim decides; leave Rapier for Sai to decide later.
8. **Fielders.** Optical acceleration cancellation: hold the rate of change of tan(gaze angle) steady, choosing the
   sideways move ~220 ms before depth. Catch chance from reach, relative hand speed and stretch, rolled on the seeded
   RNG; Law 19.5 boundary catches. Throws 24-33 m/s (est.), release angle solved with the real flight model, one-bounce
   throws when the arc would be too high.

When done: list the choices made, for Sai to read in the morning.

Existing code to check first (from docs/HANDOFF.md): Magnus already exists (P5, physics.ts, tests/magnus.test.ts);
Physics V3 uses Jolt (WASM) for wicket bodies with CCD (commit 15d3e05), so "leave Rapier" may mean leave the current
rigid-body engine as is; swing / reverse swing exist in bowling (Advanced gameplay, 2026-12-04).
