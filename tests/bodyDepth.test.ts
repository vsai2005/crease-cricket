import { describe, expect, it } from 'vitest';
import { bodyDistance, RootEstimator } from '../packages/body-tracking/root';
import { renderPerson, sequence, type PersonSpec } from '../packages/body-tracking/synthetic3d';

// Mirror plan phase 2: forward / back from the whole-body fit (world landmarks), followed 1:1 above a 6 cm deadband.
const f = 0.5 / Math.tan(25 * Math.PI / 180);
const opts = { world: true, noise: 0.002, worldNoise: 0.01 };
const run = (keys: { t: number; spec: PersonSpec }[], o = opts) => {
  const r = new RootEstimator();
  return sequence(keys, 15, {}, o).map(fr => ({ t: fr.timestamp, s: r.update(fr) }));
};
const still = (spec: PersonSpec, ms: number) => [{ t: 0, spec }, { t: ms, spec }];

describe('whole-body depth (Mirror plan phase 2)', () => {
  it('fits the distance from all core joints', () => {
    const d = bodyDistance(renderPerson(0, { x: 0, z: 3 }, {}, { world: true }), f);
    expect(d).toBeGreaterThan(2.6);
    expect(d).toBeLessThan(3.4);
    expect(bodyDistance(renderPerson(0, { x: 0, z: 3 }), f)).toBeNaN(); // no world landmarks -> torso cue
  });

  it('a still player does not drift', () => {
    const out = run(still({ x: 0, z: 3 }, 8000)).filter(o => o.t > 1500 && o.s);
    expect(out[0].s!.cue).toBe('body');
    const z = out.map(o => o.s!.pelvis.z);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.01);
  });

  it('follows a 0.4 m step toward the camera and back, 1:1', () => {
    const a = { x: 0, z: 3 }, b = { x: 0, z: 2.6 };
    const out = run([{ t: 0, spec: a }, { t: 2000, spec: a }, { t: 2500, spec: b }, { t: 4500, spec: b }, { t: 5000, spec: a }, { t: 7000, spec: a }]);
    const at = (t: number) => out.filter(o => o.t <= t).at(-1)!.s!.pelvis.z;
    expect(at(3200)).toBeCloseTo(-0.4, 1);
    expect(Math.abs(at(3200) + 0.4)).toBeLessThan(0.05);
    expect(Math.abs(at(6000))).toBeLessThan(0.05);
  });

  it('follows a small 10 cm step (the old torso gate ignored < 15 cm)', () => {
    const a = { x: 0, z: 3 }, b = { x: 0, z: 2.9 };
    const out = run([{ t: 0, spec: a }, { t: 2000, spec: a }, { t: 2400, spec: b }, { t: 5000, spec: b }]);
    expect(Math.abs(out.at(-1)!.s!.pelvis.z + 0.1)).toBeLessThan(0.035);
  });

  it('a crouch, a turn or a side-on stance lean in place is not read as a step', () => {
    for (const [a, b] of [[{ x: 0, z: 3 }, { x: 0, z: 3, crouch: 0.15 }], [{ x: 0, z: 3 }, { x: 0, z: 3, yawDeg: 30 }],
      [{ x: 0, z: 3, yawDeg: 90 }, { x: 0, z: 3, yawDeg: 90, crouch: 0.1, leanFwdDeg: 20 }]] as PersonSpec[][]) {
      const out = run([{ t: 0, spec: a }, { t: 2000, spec: a }, { t: 2600, spec: b }, { t: 5000, spec: b }]);
      expect(Math.abs(out.at(-1)!.s!.pelvis.z)).toBeLessThan(0.03);
    }
  });

  it('known limit: a lean straight toward the camera reads a little nearer (weak perspective)', () => {
    const a = { x: 0, z: 3 }, b = { x: 0, z: 3, leanFwdDeg: 10 };
    const z = run([{ t: 0, spec: a }, { t: 2000, spec: a }, { t: 2600, spec: b }, { t: 5000, spec: b }]).at(-1)!.s!.pelvis.z;
    expect(z).toBeLessThan(0.01);
    expect(z).toBeGreaterThan(-0.1);
  });

  it('a sideways step does not move depth', () => {
    for (const yawDeg of [0, 90]) {
      const a = { x: 0, z: 3, yawDeg }, b = { x: 0.4, z: 3, yawDeg };
      const s = run([{ t: 0, spec: a }, { t: 2000, spec: a }, { t: 2500, spec: b }, { t: 5000, spec: b }]).at(-1)!.s!;
      expect(Math.abs(s.pelvis.z)).toBeLessThan(0.03);
      expect(Math.abs(s.pelvis.x - 0.4)).toBeLessThan(0.03);
    }
  });

  // Head and legs hidden: fewer than 6 core joints, no whole-body fit (shoulders + hips still tracked).
  const HIDE = [0, 7, 8, 25, 26, 27, 28];
  const frames = (spec: PersonSpec, from: number, to: number, hidden: number[]) => {
    const out = [];
    for (let t = from; t < to; t += 1000 / 15) out.push(renderPerson(t, spec, {}, { ...opts, hidden, seed: Math.round(t) }));
    return out;
  };

  it('picks the body cue by capability: a start with the legs hidden does not lock the torso cue', () => {
    const r = new RootEstimator(), p = { x: 0, z: 3 };
    for (const fr of frames(p, 0, 1300, HIDE)) r.update(fr); // 20 frames without a fit
    let last = null as ReturnType<RootEstimator['update']>;
    for (const fr of frames(p, 1300, 4000, [])) last = r.update(fr);
    expect(last!.cue).toBe('body');
  });

  it('with no fit for a long time before calibration, it falls back to the torso cue (still tracks)', () => {
    const r = new RootEstimator();
    let last = null as ReturnType<RootEstimator['update']>;
    for (const fr of frames({ x: 0, z: 3 }, 0, 5000, HIDE)) last = r.update(fr);
    expect(last).not.toBeNull();
    expect(last!.cue).not.toBe('body');
  });

  it('losing the fit after calibration holds depth but sideways still follows', () => {
    const r = new RootEstimator();
    for (const fr of frames({ x: 0, z: 3 }, 0, 2000, [])) r.update(fr);
    let last = null as ReturnType<RootEstimator['update']>;
    for (const fr of frames({ x: 0.3, z: 3 }, 2000, 4500, HIDE)) last = r.update(fr);
    expect(last!.cue).toBe('body');
    expect(last!.state).toBe('tracked');
    expect(Math.abs(last!.pelvis.x - 0.3)).toBeLessThan(0.03);
    expect(Math.abs(last!.pelvis.z)).toBeLessThan(0.03);
  });

  it('without world landmarks the torso cue and its gate are unchanged', () => {
    const out = run(still({ x: 0, z: 3 }, 3000), { noise: 0.002 } as typeof opts);
    expect(out.at(-1)!.s!.cue).not.toBe('body');
  });
});
