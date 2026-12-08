import { describe, expect, it } from 'vitest';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import { shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic';
import { BAT_LENGTH_T, BatTracker, bodyFrame, ScaleTracker, type BatPose } from '../packages/bat-tracking';

// Stage 5.2 bat filter guard (synthetic swings; NOT real-camera accuracy). Distances in cm assume a 0.5 m torso.
const tip = (p: BatPose) => ({ x: p.grip.x + p.dir.x * BAT_LENGTH_T, y: p.grip.y + p.dir.y * BAT_LENGTH_T });
const SPEC: BodySpec = { cx: 0.5, cy: 0.35, torso: 0.24, yawDeg: 70, hand: 'right', noise: 0.008 };

function stationaryJitterCm(fps: number) {
  const tr = new FreeTracker({ hand: 'right', movement: 'compact', control: 'natural' });
  const xs: number[] = [];
  shotFrames('straight', SPEC, { fps, idleMs: 3000 }).forEach(f => { const o = tr.push(f); if (o.pose && f.timestamp > 1500 && f.timestamp < 3900) xs.push(tip(o.pose).x); });
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) * 50;
}
/** Mean distance between the filtered bat tip and an unfiltered estimate of the same frame, during the swing. */
function swingLagCm(fps: number) {
  let e = 0, n = 0;
  for (const shot of ['straight', 'cover', 'pull', 'sweep', 'loft', 'cut'] as const) {
    const tr = new FreeTracker({ hand: 'right', movement: 'compact', control: 'natural' }), sc = new ScaleTracker();
    shotFrames(shot, { ...SPEC, noise: 0 }, { fps, idleMs: 900 }).forEach(f => {
      const o = tr.push(f), body = bodyFrame(f, 'right', sc.update(f, false));
      if (!o.pose || !body || f.timestamp < 1900 || f.timestamp > 2420) return;
      const raw = new BatTracker().update(f, body)!, a = tip(o.pose), r = tip(raw);
      e += Math.hypot(a.x - r.x, a.y - r.y); n++;
    });
  }
  return e / n * 50;
}

describe('bat filter responsiveness vs jitter (synthetic)', () => {
  it('mid-swing tip lag stays low at the real pose rate and at 30 poses/s (was 17.5 / 34.5 cm, now 9.0 / 15.0 cm)', () => {
    expect(swingLagCm(7)).toBeLessThan(10);
    expect(swingLagCm(30)).toBeLessThan(16);
  });
  it('stationary tip jitter stays bounded under heavy landmark noise (measured 3.9 / 2.5 cm at 7 / 30 poses/s)', () => {
    expect(stationaryJitterCm(7)).toBeLessThan(4.5);
    expect(stationaryJitterCm(30)).toBeLessThan(3);
  });
});
