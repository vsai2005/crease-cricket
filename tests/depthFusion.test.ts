import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DepthGate } from '../packages/body-tracking/track';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import type { PoseFrame } from '../packages/motion-sdk/index';

/**
 * Two-cue depth (torso length + ground contact of the feet). Synthetic cases prove the rules; the replays run the real
 * pipeline on real MediaPipe inference recorded from the game's own rendered avatar (tools/makeavatarvideo.mjs +
 * tools/recordpose.mjs; no person): still2 is a still-body run where the torso-only gate moved 12.8 cm, small is a
 * clip with 10 / 20 cm steps toward the camera and back and a swing.
 */
const SHAPE = { lean: 0.02, ratio: 0.6 };
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
function run(torso: (t: number) => number, foot: (t: number) => number, secs = 20, hz = 10) {
  const g = new DepthGate(); g.snap(0, 0); const out: { t: number; z: number }[] = [];
  for (let k = 1; k < secs * hz; k++) { const t = k * 1000 / hz; out.push({ t, z: g.update(torso(t), t, false, false, SHAPE, foot(t)) }); }
  return out;
}
const spread = (v: { z: number }[]) => Math.max(...v.map(p => p.z)) - Math.min(...v.map(p => p.z));

describe('two-cue depth gate', () => {
  it('slow torso wander alone (+/-13 cm) with a steady ground cue never moves the root', () => {
    const r = rng(5);
    expect(spread(run(t => 0.13 * Math.sin(t / 1900) + 0.03 * r(), () => 0.02 * r(), 30))).toBe(0);
  });
  it('a 10 cm step seen by both cues moves the root by about 10 cm within 1 s', () => {
    const r = rng(9), step = (t: number) => (t < 5000 ? 0 : -0.1);
    const out = run(t => step(t) * 1.3 + 0.02 * r(), t => step(t) + 0.01 * r(), 10);
    expect(out.at(-1)!.z).toBeGreaterThan(-0.13); expect(out.at(-1)!.z).toBeLessThan(-0.08);
    expect(out.find(p => p.z < -0.05)!.t - 5000).toBeLessThan(1000);
  });
  it('a ground reading that contradicts the torso by > 35 cm is ignored (misread foot at the frame edge)', () => {
    expect(spread(run(() => 0, t => (t > 3000 ? 1.2 : 0), 10))).toBe(0);
  });
  it('the ground cue dropping out mid-step finishes at the two-cue estimate, not the (overstated) torso', () => {
    const step = (t: number) => (t < 4000 ? 0 : -0.2);
    const out = run(t => step(t) * 2, t => (t > 5200 ? NaN : step(t)), 12);
    // Within the grace period (feet missing < 3 s) it holds the two-cue estimate; only feet gone for longer fall back to
    // the torso-only rule (feet out of view).
    const z = out.find(p => p.t >= 7500)!.z;
    expect(z).toBeGreaterThan(-0.3); expect(z).toBeLessThan(-0.15);
  });
});

function replay(name: string) {
  const lines = gunzipSync(readFileSync(new URL(`./fixtures/pose-${name}.jsonl.gz`, import.meta.url))).toString('utf8').trim().split('\n');
  const tracker = new FreeTracker(JSON.parse(lines[0]).options);
  const rows: { t: number; z: number }[] = [];
  let t0 = -1;
  for (const l of lines.slice(1)) {
    const f = JSON.parse(l) as PoseFrame & { landmarks: number[] };
    const frame = { ...f, landmarks: Float32Array.from(f.landmarks) };
    if (t0 < 0) t0 = frame.timestamp;
    const r = tracker.push(frame).full?.root;
    if (r) rows.push({ t: (frame.timestamp - t0) / 1000, z: r.pelvis.z });
  }
  return rows;
}

describe('two-cue depth on recorded real inference', () => {
  it('still body (a run where the torso-only gate moved 12.8 cm): root depth spread <= 2 cm', () => {
    const rows = replay('still2');
    expect(rows.length).toBeGreaterThan(300);
    expect(spread(rows)).toBeLessThanOrEqual(0.02);
  }, 30000);
  it('20 cm steps toward the camera are followed and the returns come back (not stuck forward)', () => {
    const rows = replay('small');
    // Clip aligned by fitting (rate 0.91, offset 7.45 s): 20 cm step holds at t = 7.4-9.7 s and 29.4-31.9 s.
    const at = (a: number, b: number) => { const v = rows.filter(r => r.t > a && r.t < b).map(r => r.z).sort((x, y) => x - y); return v[v.length >> 1]; };
    for (const [a, b] of [[8.2, 9.7], [30.4, 31.9]]) { const z = at(a, b); expect(z, `step hold ${a}-${b}`).toBeLessThan(-0.14); expect(z).toBeGreaterThan(-0.3); }
    // Second return: the bat tracker recognises a "swing" at 33.4-34.1 s (the camera move shifts the hands in the image)
    // and depth holds during swings, so the return completes at ~35.4 s.
    for (const [a, b] of [[12, 14], [36, 38.5]]) expect(Math.abs(at(a, b)), `back at the start ${a}-${b}`).toBeLessThan(0.06);
  }, 30000);
});
