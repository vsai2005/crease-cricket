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

  it('without world landmarks the torso cue and its gate are unchanged', () => {
    const out = run(still({ x: 0, z: 3 }, 3000), { noise: 0.002 } as typeof opts);
    expect(out.at(-1)!.s!.cue).not.toBe('body');
  });
});
