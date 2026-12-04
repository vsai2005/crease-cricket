import { describe, expect, it } from 'vitest';
import { DepthGate } from '../packages/body-tracking/track';
import { FootTracker } from '../packages/body-tracking/feet';
import { RootEstimator } from '../packages/body-tracking/root';
import { renderPerson, sequence, type PersonSpec } from '../packages/body-tracking/synthetic3d';

// Stage 5.3 root stability. Noise models are taken from real MediaPipe inference of a rendered avatar (docs/
// ROOT_TRACKING.md): depth wanders slowly by ~+/-10 cm with white noise on top; a still ankle jumps ~11.5 cm (p95).
// Synthetic: proves the rules, not real-human accuracy.
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
const SHAPE = { lean: 0.02, ratio: 0.6 };

function runGate(depth: (t: number) => number, opts: { hz?: number; secs?: number; hold?: (t: number) => boolean; shape?: (t: number) => typeof SHAPE } = {}) {
  const g = new DepthGate(), hz = opts.hz ?? 9, out: { t: number; z: number }[] = [];
  for (let k = 0; k < (opts.secs ?? 30) * hz; k++) {
    const t = k * 1000 / hz;
    out.push({ t, z: g.update(depth(t), t, false, opts.hold?.(t) ?? false, opts.shape?.(t) ?? SHAPE) });
  }
  return out;
}
const spread = (v: { z: number }[]) => Math.max(...v.map(p => p.z)) - Math.min(...v.map(p => p.z));

describe('Stage 5.3 evidence-gated depth', () => {
  it('still body: slow +/-10 cm wander plus 5 cm noise -> output spread <= 2 cm over 30 s', () => {
    const r = rng(3);
    const out = runGate(t => 0.1 * Math.sin(t / 2300) * Math.sin(t / 3700) + 0.05 * r());
    expect(spread(out.slice(20))).toBeLessThanOrEqual(0.02);
  });
  it('a brief 25 cm excursion (200 ms) does not move the root', () => {
    const out = runGate(t => (t > 10000 && t < 10200 ? 0.25 : 0), { secs: 15 });
    expect(spread(out)).toBe(0);
  });
  it('a real 0.5 m step is followed within 3 cm, and the onset delay is bounded (< 1.2 s after the step starts)', () => {
    const out = runGate(t => (t < 5000 ? 0 : t < 5600 ? -0.5 * (t - 5000) / 600 : -0.5), { secs: 12 });
    expect(out.at(-1)!.z).toBeCloseTo(-0.5, 1);
    expect(Math.abs(out.at(-1)!.z + 0.5)).toBeLessThan(0.03);
    const onset = out.find(p => p.z < -0.05)!.t - 5000;
    expect(onset).toBeLessThan(1200);
  });
  it('a recognised swing (hold) with a large apparent depth change does not move the root, during or after', () => {
    const swing = (t: number) => t > 6000 && t < 7500;
    const out = runGate(t => (swing(t) ? -0.37 : 0), { secs: 12, hold: swing });
    expect(spread(out)).toBe(0);
  });
  it('a held, different pose (follow-through) cannot move the root; returning to stance keeps it', () => {
    const follow = (t: number) => t > 6000 && t < 9000;
    const out = runGate(t => (follow(t) ? -0.3 : 0), { secs: 12, shape: t => (follow(t) ? { lean: 0.3, ratio: 0.45 } : SHAPE) });
    expect(spread(out)).toBe(0);
  });
  it('recovers after a tracking gap without a jump (no samples for 1 s, then the same position)', () => {
    const g = new DepthGate(); let last = 0;
    for (let k = 0; k < 60; k++) last = g.update(0, k * 111, false, false, SHAPE);
    for (let k = 70; k < 120; k++) { const z = g.update(0.02, k * 111, false, false, SHAPE); expect(Math.abs(z - last)).toBeLessThan(0.03); last = z; }
  });
});

describe('Stage 5.3 root estimator (synthetic pinhole) with realistic noise', () => {
  const BASE: PersonSpec = { x: 0, z: 2.6, yawDeg: -90 };
  it('standing still with heavy landmark noise: root depth spread <= 2 cm, lateral <= 2 cm', () => {
    const root = new RootEstimator();
    const zs: number[] = [], xs: number[] = [];
    for (let k = 0; k < 270; k++) { const s = root.update(renderPerson(k * 111, BASE, {}, { noise: 0.004, seed: 100 + k })); if (s && k > 20) { zs.push(s.pelvis.z); xs.push(s.pelvis.x); } }
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThanOrEqual(0.02);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(0.02);
  });
  it('stance width change and torso rotation without translation keep the root depth', () => {
    const fr = sequence([{ t: 0, spec: BASE }, { t: 1000, spec: BASE }, { t: 1800, spec: { ...BASE, yawDeg: -60, footL: { x: 0.15, y: 0, z: 0 }, footR: { x: -0.15, y: 0, z: 0 } } }, { t: 3500, spec: { ...BASE, yawDeg: -60, footL: { x: 0.15, y: 0, z: 0 }, footR: { x: -0.15, y: 0, z: 0 } } }], 9, {}, { noise: 0.003 });
    const root = new RootEstimator(); let s = null as ReturnType<RootEstimator['update']>;
    fr.forEach(f => { s = root.update(f) ?? s; });
    expect(Math.abs(s!.pelvis.z)).toBeLessThan(0.05);
  });
});

describe('Stage 5.3 feet', () => {
  /** Feed a foot sequence through the tracker via the root estimator's camera model. */
  function feet(spec: (t: number) => PersonSpec, frames: number, hidden?: (t: number) => number[], noise = 0.012) {
    const root = new RootEstimator(), ft = new FootTracker(), planted: boolean[] = [], tracked: boolean[] = [];
    for (let k = 0; k < frames; k++) {
      const t = k * 111, f = renderPerson(t, spec(t), {}, { noise, seed: 7 + k, hidden: hidden?.(t) });
      root.update(f); const [l] = ft.update(f, root);
      planted.push(!!l?.planted); tracked.push(l?.state === 'tracked');
    }
    return { planted, tracked };
  }
  it('a still front foot with ~11 cm landmark jitter stays planted >= 90 % of the time (was 66 % before 5.3)', () => {
    const { planted } = feet(() => ({ x: 0, z: 2.6, yawDeg: -90 }), 270);
    expect(planted.slice(20).filter(Boolean).length / 250).toBeGreaterThanOrEqual(0.9);
  });
  it('a real 0.35 m stride releases the lock and re-plants at the new place', () => {
    const { planted } = feet(t => ({ x: 0, z: 2.6, yawDeg: -90, footL: { x: 0, y: t > 4000 && t < 4600 ? 0.12 : 0, z: t < 4000 ? 0 : t < 4600 ? 0.35 * (t - 4000) / 600 : 0.35 } }), 90, undefined, 0.003);
    expect(planted.slice(36, 42).some(p => !p)).toBe(true);
    expect(planted.slice(-10).every(Boolean)).toBe(true);
  });
  it('a hidden ankle flickering in at low visibility is not (re)acquired (no leg jumps)', () => {
    const root = new RootEstimator(), ft = new FootTracker(); let acquired = 0, prev = false;
    for (let k = 0; k < 120; k++) {
      const f = renderPerson(k * 111, { x: 0, z: 2.6, yawDeg: -90 }, {}, { noise: 0.003, seed: k });
      if (k > 10) f.landmarks[27 * 4 + 3] = k % 5 === 0 ? 0.6 : 0.3; // flickers at 0.6 (above keep, below acquire)
      root.update(f); const [l] = ft.update(f, root);
      const tr = l?.state === 'tracked'; if (k > 12 && tr && !prev) acquired++; prev = tr;
    }
    expect(acquired).toBe(0);
  });
});
