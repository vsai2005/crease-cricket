import { describe, expect, it } from 'vitest';
import { CricketGame, WICKET_Z, type Shot } from '../packages/cricket';
import { FIELDER_PARAMS, KEEPER_PARAMS } from '../packages/cricket/fielding';
import { FIELD_POSITIONS } from '../packages/cricket/fieldPositions';

/**
 * Regression: fielders drifted onto the pitch after a few deliveries. The automatic field plan changes when the last
 * four balls produce 7+ runs (presetFor), relocate() handed new spots out by list order and start() snapped fielders to
 * them, while their steering target still pointed at the previous delivery's spot, so they walked across the square
 * during the run-up. This plays several overs with a scoring/non-scoring mix (forcing plan switches) and checks the field
 * at every release and every tick.
 */
const SHOTS: Shot[] = ['cover', 'pull', 'straight', 'loft', 'sweep', 'defend'];
const STEP = 1 / 120;

function play(seed: number, hand: 'left' | 'right', bowler?: string) {
  const game = new CricketGame({ seed, difficulty: 'club', overs: 4, wickets: 10, target: 400, handedness: hand, bowler });
  const stats = { deliveries: 0, maxResultSeen: 0, presets: new Set<string>(), maxJump: 0, jumpAt: '', maxResult: 0 };
  const prev = new Map<number, { x: number; z: number }>();
  const trackJumps = (s: ReturnType<CricketGame['getSnapshot']>, d: number) => {
    for (const f of s.fielders ?? []) {
      const p = prev.get(f.id);
      prev.set(f.id, { x: f.x, z: f.z });
      // The bowler agent is handed the release spot by design (the renderer animates the bowler until then).
      if (!p || f.role === 'bowler') continue;
      const jump = Math.hypot(f.x - p.x, f.z - p.z);
      if (jump > stats.maxJump) { stats.maxJump = jump; stats.jumpAt = `${d} ${s.stage} ${f.position}`; }
    }
  };
  for (let d = 0; d < 24 && game.getSnapshot().phase !== 'complete'; d++) {
    // Between balls the app waits for the bowler's walk-back plus the settle time (several seconds); the field keeps
    // settling during that wait. Tick it like the app does, then bowl.
    for (let k = 0; k < 360; k++) { game.update(STEP); trackJumps(game.getSnapshot(), d); }
    game.start();
    const atStart = game.getSnapshot();
    stats.presets.add((atStart.fielders ?? []).map(f => f.position).sort().join(','));
    trackJumps(atStart, d);
    let swung = false, released = false, resultT = 0;
    // Hit on two balls of three so the plan switches between attacking and defensive fields.
    const swingThis = d % 3 !== 2;
    for (let i = 0; i < 4000; i++) {
      game.update(STEP);
      const s = game.getSnapshot();
      trackJumps(s, d);
      if (s.phase === 'result') resultT += STEP;
      if (!released && (s.stage === 'delivery')) {
        released = true;
        const out = (s.fielders ?? []).filter(f => f.role === 'fielder');
        for (const f of out) {
          const close = FIELD_POSITIONS[f.position].ring === 'close';
          const offset = Math.hypot(f.x - f.homeX, f.z - f.homeZ);
          expect(f.state, `${f.position} at release, ball ${d}`).toBe('split');
          expect(offset, `${f.position} away from its spot at release, ball ${d}`).toBeLessThan(close ? 1.6 : 6);
          if (!close) {
            expect(Math.hypot(f.x, f.z - WICKET_Z)).toBeLessThan(Math.hypot(f.homeX, f.homeZ - WICKET_Z));
            expect(Math.abs(f.x) < 2.5 && Math.abs(f.z) < 10.5, `${f.position} on the pitch at release, ball ${d}`).toBe(false);
          }
        }
        const all = s.fielders ?? [];
        for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
          expect(Math.hypot(all[a].x - all[b].x, all[a].z - all[b].z), `${all[a].position} / ${all[b].position} clustered, ball ${d}`).toBeGreaterThan(1.45);
        }
      }
      if (swingThis && !swung && s.stage === 'delivery' && s.ball.z > 8.1) { game.swing(SHOTS[d % SHOTS.length], 0.95); swung = true; }
      if (s.phase === 'ready' || s.phase === 'complete') break;
    }
    stats.maxResult = Math.max(stats.maxResult, resultT);
    stats.deliveries++;
  }
  return stats;
}

describe('field reset across consecutive deliveries', () => {
  for (const [seed, hand, bowler] of [[5, 'right', undefined], [11, 'left', undefined], [23, 'right', 'spin']] as const) {
    it(`keeps fielders on their spots over several overs (seed ${seed}, ${hand}${bowler ? ', spin' : ''})`, () => {
      const s = play(seed, hand, bowler);
      expect(s.deliveries).toBeGreaterThanOrEqual(12);
      expect(s.presets.size, 'the scenario must switch field plans').toBeGreaterThan(1);
      // No teleport: nobody moves further in one step than a sprinting fielder (or a diving one) could.
      const maxStep = Math.max(FIELDER_PARAMS.maxSpeed, KEEPER_PARAMS.maxSpeed, 4.5) * STEP * 2;
      expect(s.maxJump, `largest single-step jump (${s.jumpAt})`).toBeLessThan(maxStep);
    }, 30000);
  }
});
