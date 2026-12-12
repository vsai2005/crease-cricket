import { describe, expect, it } from 'vitest';
import { castAnalyticBowlerWicket, castAnalyticWicket, slerpQuat, sweptRopeTouch } from '../packages/cricket/physics';
import { BALL_RADIUS, BAIL_Y, BOUNDARY, ROPE_TUBE_RADIUS, STEP, STUMP_RADIUS, STUMP_SPACING, WICKET_HEIGHT, WICKET_Z } from '../packages/cricket/config';
import { createCricketGame, MAX_FRAME_DT, SHOTS, type CricketGame } from '../packages/cricket/index';

const across = (x: number, y: number, z = WICKET_Z) => [{ x, y, z: z - 0.15 }, { x, y, z: z + 0.15 }] as const;

describe('swept collisions (physics plan step 6)', () => {
  it('hits the stumps and bails as capsules: clips the outside of off stump, misses just wide and just over', () => {
    const edge = STUMP_SPACING + STUMP_RADIUS + BALL_RADIUS;
    expect(castAnalyticWicket(...across(edge - 0.004, 0.4))).not.toBeNull();
    expect(castAnalyticWicket(...across(edge + 0.004, 0.4))).toBeNull();
    expect(castAnalyticWicket(...across(0, BAIL_Y + 0.006 + BALL_RADIUS - 0.003))).not.toBeNull(); // grazes the bails
    expect(castAnalyticWicket(...across(0, BAIL_Y + 0.006 + BALL_RADIUS + 0.004))).toBeNull();     // just over them
    // Over the outer stump's top, beside the bail's end: the old box counted this corner as a hit.
    expect(castAnalyticWicket(...across(edge - 0.004, WICKET_HEIGHT + BALL_RADIUS + 0.004))).toBeNull();
    expect(castAnalyticBowlerWicket(...across(0, 0.3, -WICKET_Z))).not.toBeNull();
    // A fast ball (0.3 m per step) cannot tunnel through a stump.
    const f = castAnalyticWicket({ x: 0, y: 0.3, z: WICKET_Z - 0.3 }, { x: 0, y: 0.3, z: WICKET_Z + 0.3 });
    expect(f).toBeCloseTo((0.3 - STUMP_RADIUS - BALL_RADIUS) / 0.6, 4);
  });

  it('finds the first touch of the rope (touching counts as beyond); a ball well over it never touches', () => {
    const r = BOUNDARY.rz;
    const rolling = sweptRopeTouch({ x: 0, y: BALL_RADIUS, z: -(r - 1) }, { x: 0, y: BALL_RADIUS, z: -(r + 1) });
    expect(rolling).not.toBeNull();
    const touchZ = r - 1 + 2 * rolling!;
    expect(touchZ).toBeGreaterThan(r - ROPE_TUBE_RADIUS - BALL_RADIUS - 0.02);
    expect(touchZ).toBeLessThan(r);
    expect(sweptRopeTouch({ x: 0, y: 3, z: -(r - 1) }, { x: 0, y: 2.6, z: -(r + 1) })).toBeNull();
    expect(sweptRopeTouch({ x: 0, y: 0.12, z: -(r - 1) }, { x: 0, y: 0.12, z: -(r + 1) })).not.toBeNull(); // skims it
  });

  it('slerps orientations along the shortest arc', () => {
    const a = { x: 0, y: 0, z: 0, w: 1 }, b = { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }; // 90 deg about y
    const m = slerpQuat(a, b, 0.5);
    expect(2 * Math.acos(m.w) * 180 / Math.PI).toBeCloseTo(45, 6);
    expect(slerpQuat(a, { x: -b.x, y: -b.y, z: -b.z, w: -b.w }, 0.5).w).toBeCloseTo(m.w, 9); // q and -q are the same rotation
  });
});

describe('fixed-step loop and determinism (physics plan step 6)', () => {
  it('caps a render frame at 0.25 s', () => expect(MAX_FRAME_DT).toBe(0.25));

  it('interpolates the drawn ball between the last two ticks (no overshoot through the bounce)', async () => {
    const game = await createCricketGame({ seed: 5, difficulty: 'club' });
    try {
      game.start();
      let minY = Infinity;
      for (let i = 0; i < 600 && game.getSnapshot().phase === 'bowling'; i++) { game.update(STEP * 0.37); const s = game.getSnapshot(); minY = Math.min(minY, s.ballRender!.y); }
      expect(minY).toBeGreaterThanOrEqual(BALL_RADIUS - 1e-9);
    } finally { game.dispose(); }
  });

  it('a seeded over with seeded strokes hashes identically every frame, twice', async () => {
    const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); };
    const run = async () => {
      const game: CricketGame = await createCricketGame({ seed: 77, difficulty: 'club', target: 99 });
      const hashes: string[] = [];
      try {
        for (let ball = 0; ball < 12 && game.getSnapshot().phase !== 'complete'; ball++) {
          game.start();
          const contact = game.getSnapshot().contactTime, shot = SHOTS[ball % SHOTS.length];
          let swung = false;
          for (let f = 0; f < 3000 && ['bowling', 'flight', 'result'].includes(game.getSnapshot().phase); f++) {
            game.update(f % 3 === 0 ? 1 / 45 : 1 / 75); // an uneven frame schedule
            const s = game.getSnapshot();
            if (!swung && s.phase === 'bowling' && s.time >= contact - 0.02) { game.swing(shot, 0.8); swung = true; }
            hashes.push(hash(JSON.stringify(s)));
          }
        }
      } finally { game.dispose(); }
      return hashes;
    };
    const [a, b] = [await run(), await run()];
    expect(a.length).toBeGreaterThan(500);
    expect(b).toEqual(a);
  }, 120_000);
});
