import { describe, expect, it } from 'vitest';
import { BatterStride } from '../apps/web/src/render/batterStride';
import { CricketGame, type Shot } from '../packages/cricket';
import { BACKING_UP, backUp, makeRunners, restZ } from '../packages/cricket/running';

const DT = 1 / 60;

describe('a batter drawn between the wickets', () => {
  it('walks to a place the match gives him at once, and stops there', () => {
    const b = new BatterStride(-.65, 9.4); let last = b.z, step = 0;
    for (let i = 0; i < 90; i++) { b.step(-.65, 8, 0, DT); step = Math.max(step, Math.abs(b.z - last)); last = b.z; }
    expect(step).toBeLessThan(.09); // a brisk walk, not the 1.4 m jump
    expect(b.z).toBeCloseTo(8, 3); expect(b.still).toBe(true); expect(b.stride).toBe(0);
  });
  it('turns his legs over with the ground he covers', () => {
    const b = new BatterStride(0, 9.4); let z = 9.4; const at: number[] = [];
    for (let i = 0; i < 120; i++) { z -= 6 * DT; b.step(0, z, -6, DT); at.push(b.t); }
    expect(b.z).toBeCloseTo(z, 5); expect(b.pace).toBe(1);
    expect((at[119] - at[59]) * 2.4).toBeCloseTo(6 / 2.7, 1); // cycles in one second at 6 m/s
  });
  it('is put straight at the other end for a new ball', () => {
    const b = new BatterStride(0, -9.4); b.step(-.65, 9.4, 0, DT);
    expect(b.z).toBe(9.4); expect(b.still).toBe(true);
  });
});

describe('the non-striker backs up', () => {
  it('walks out with the last strides and is there at the release', () => {
    const [, r] = makeRunners('right'); let last = r.z, step = 0;
    for (let t = 3; t > 0; t -= DT) { backUp(r, t); step = Math.max(step, Math.abs(r.z - last)); if (t > BACKING_UP.seconds) expect(r.z).toBe(restZ('bowler')); last = r.z; }
    backUp(r, 0);
    expect(r.z).toBeCloseTo(BACKING_UP.z, 6); expect(r.v).toBe(0); expect(step).toBeLessThan(.05);
  });
});

describe('a ball taken by a fielder', () => {
  it('is in his hands when he has it, not still on its way to him', () => {
    const shots: Shot[] = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft']; const gaps: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const g = new CricketGame({ seed, difficulty: 'practice', overs: 5 }); g.start(); let hit = false, was = g.getSnapshot();
      for (let i = 0; i < 60 * 25; i++) {
        g.update(DT); const s = g.getSnapshot();
        if (!hit && s.stage === 'delivery' && s.time >= s.contactTime - .03) { g.swing(shots[seed % 6], .8); hit = true; }
        if (s.stage === 'in-play' && (was.ballHeld ?? -1) < 0 && (s.ballHeld ?? -1) >= 0) gaps.push(Math.hypot(s.ball.x - was.ball.x, s.ball.y - was.ball.y, s.ball.z - was.ball.z));
        if (s.phase === 'result') break; was = s;
      }
    }
    gaps.sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(40);
    expect(gaps[Math.floor(gaps.length * .9)]).toBeLessThan(1.2); // 0.5 m of reach and one picture of a hard throw
    expect(gaps.at(-1)!).toBeLessThan(1.6); // it was 2.8 m
  }, 60_000);
});
