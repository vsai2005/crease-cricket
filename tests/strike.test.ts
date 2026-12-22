import { describe, expect, it } from 'vitest';
import { StrikeSense, type Strike } from '../packages/bat-tracking/strike';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import { idleFrames, shotFrames, type BodySpec, type SHOT_PATHS } from '../packages/bat-tracking/synthetic';
import type { BatPose } from '../packages/bat-tracking';

/** [ms, sideways, up] of the hands. */
type Hand = readonly [number, number, number];
const REST = { x: 0, y: -1.28, z: .3 };
function run(hands: readonly Hand[], sense = new StrikeSense()): { strike: Strike; at: number }[] {
  const out: { strike: Strike; at: number }[] = [];
  for (const [t, x, y] of hands) { const strike = sense.push({ timestamp: t, grip: { x, y, z: .3 }, trusted: true } as BatPose, REST); if (strike) out.push({ strike, at: t }); }
  return out;
}
/** Straight lines between key positions, seen `fps` times a second. */
function path(keys: readonly Hand[], fps: number, shift = 0): Hand[] {
  const out: Hand[] = [];
  for (let t = keys[0][0] + shift; t <= keys[keys.length - 1][0]; t += 1000 / fps) {
    let i = 1; while (i < keys.length - 1 && keys[i][0] < t) i++;
    const a = keys[i - 1], b = keys[i], k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    out.push([t, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
  }
  return out;
}
// A long, full swing as people make it: 0.8 s up, a moment at the top, a quarter of a second down (bottom at 1300), up again.
const FULL: Hand[] = [[0, 0, -1.28], [300, 0, -1.28], [700, .95, -.3], [900, .6, .55], [1050, .5, .55], [1300, -.3, -1.1], [1500, -1, -.2], [1700, -.4, .4], [2300, .4, .4]];

describe('the strike of a swing', () => {
  it('is told right after the bottom of a full swing at a webcam\'s rates, with the backlift ignored', () => {
    for (const fps of [9, 12, 15, 30]) for (const shift of [0, 20, 45, 70]) {
      const seen = run(path(FULL, fps, shift));
      expect(seen, `${fps} poses/s`).toHaveLength(1);
      expect(Math.abs(seen[0].strike.time - 1300), `${fps} poses/s, bottom`).toBeLessThan(fps < 12 ? 110 : 40);
      expect(seen[0].at, `${fps} poses/s, told`).toBeLessThan(1300 + 1000 / fps + 40);
      expect(seen[0].strike.angleDeg).toBeLessThan(-15);
      expect(seen[0].strike).toMatchObject({ high: true, soft: false });
    }
  });

  it('stays down for hands that were not lifted above the shoulders', () => {
    const low = run(path([[0, 0, -1.28], [300, 0, -1.28], [600, 0, -.3], [800, 0, -1.2], [950, .05, -.6]], 20));
    expect(low).toHaveLength(1);
    expect(low[0].strike).toMatchObject({ high: false, soft: false });
    expect(Math.abs(low[0].strike.angleDeg)).toBeLessThan(10);
  });

  it('reads a bat lowered gently as a defensive one', () => {
    const block = run(path([[0, 0, -.7], [400, 0, -.7], [700, 0, -1.2], [1200, 0, -1.2]], 20));
    expect(block).toHaveLength(1);
    expect(block[0].strike.soft).toBe(true);
  });

  it('knows that hands are lifted, and when they come down', () => {
    const sense = new StrikeSense();
    run([[0, 0, -1.28], [60, 0, -1.27]], sense); expect(sense.stage).toBe('still');
    run([[120, .2, -.7], [180, .2, -.3]], sense); expect(sense.stage).toBe('up');
    run([[240, .2, -.32], [300, .1, -.85]], sense); expect(sense.stage).toBe('down');
  });

  it('is not fooled by one picture with the hands in the wrong place', () => {
    const still: Hand[] = Array.from({ length: 12 }, (_, i) => [i * 65, 0, -1.28]);
    still[6] = [390, .05, -.4];
    expect(run(still)).toEqual([]);
  });

  it('does not join two movements over a gap or an untrusted pose', () => {
    expect(run([[0, 0, .4], [60, 0, .4], [600, 0, -1.2], [660, 0, -1.2]])).toEqual([]);
    const sense = new StrikeSense();
    run([[0, 0, .4], [60, 0, .4]], sense);
    sense.push({ timestamp: 100, grip: { x: 0, y: 0, z: 0 }, trusted: false } as BatPose, REST);
    expect(run([[150, 0, -1.2], [200, 0, -1.2]], sense)).toEqual([]);
  });

  const spec: BodySpec = { cx: .5, cy: .35, torso: .28, yawDeg: 0, hand: 'right' };
  const through = (shot: keyof typeof SHOT_PATHS, over: Partial<BodySpec>, fps: number) => {
    const tracker = new FreeTracker({ hand: over.hand ?? 'right', movement: 'compact', control: 'beginner' }), out: Strike[] = [];
    for (const f of shotFrames(shot, { ...spec, ...over }, { fps, idleMs: 1500 })) { const o = tracker.push(f); if (o.strike) out.push(o.strike); }
    return out;
  };
  it('goes where each stroke goes, through the whole tracker, for either hand, facing the camera or side-on', () => {
    for (const fps of [10, 15, 30]) for (const hand of ['right', 'left'] as const) for (const yawDeg of [0, 60]) {
      const angle = (shot: keyof typeof SHOT_PATHS) => { const s = through(shot, { hand, yawDeg }, fps); expect(s, `${shot} ${fps} ${hand} ${yawDeg}`).toHaveLength(1); return s[0].angleDeg; };
      expect(Math.abs(angle('straight'))).toBeLessThan(20);
      expect(Math.abs(angle('loft'))).toBeLessThan(20);
      for (const shot of ['cover', 'cut', 'late-cut'] as const) expect(angle(shot), shot).toBeGreaterThan(30);
      for (const shot of ['pull', 'hook', 'flick'] as const) expect(angle(shot), shot).toBeLessThan(-40);
    }
  });

  it('never reads walking about and shifting weight as a stroke', () => {
    for (const seed of [1, 2, 3, 4]) {
      const tracker = new FreeTracker({ hand: 'right', movement: 'compact', control: 'beginner' });
      expect(idleFrames({ ...spec, noise: .008 }, 45000, seed).filter(f => tracker.push(f).strike)).toHaveLength(0);
    }
  });
});
