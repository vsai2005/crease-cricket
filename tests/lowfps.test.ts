import { describe, expect, it } from 'vitest';
import { readBody, StanceCalibration, StanceFilter, SwingDetector } from '../packages/motion/index.ts';
import { adaptivePoseGapMs } from '../packages/motion-core/index.ts';
import { generateShotTrajectory, SHOTS } from '../packages/cricket-motion/index.ts';
import type { PoseFrame } from '../packages/motion-sdk/index.ts';

function pose(t: number, dx = 0, dy = 0): PoseFrame {
  const l = new Float32Array(33 * 4);
  l.set([0.65, 0.32, 0, 0.95], 44); l.set([0.35, 0.32, 0, 0.95], 48); l.set([0.51 + dx, 0.53 + dy, 0, 0.9], 60); l.set([0.45 + dx, 0.54 + dy, 0, 0.9], 64);
  l.set([0.62, 0.61, 0, 0.94], 92); l.set([0.38, 0.61, 0, 0.94], 96); l.set([0.61, 0.9, 0, 0.93], 108); l.set([0.37, 0.9, 0, 0.93], 112);
  return { timestamp: t, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: l };
}

/** Feed the six-shot synthetic swings at a reduced pose rate (every Nth 40 ms sample), with the device-adaptive gap. */
function rates(every: number) {
  const cal = new StanceCalibration();
  for (let t = 0; t < 800; t += 40) cal.push(readBody(pose(t), 'compact').sample);
  const stance = cal.stance!, step = 40 * every, gap = adaptivePoseGapMs(Array(10).fill(step));
  let detected = 0, correct = 0, n = 0;
  for (const shot of SHOTS) for (let s = 0; s < 20; s++) {
    const tr = generateShotTrajectory(shot, 'right', 100 + s * 7 + SHOTS.indexOf(shot) * 1000, { noise: 0.05 });
    const f = new StanceFilter(), d = new SwingDetector('right', 'compact'); f.maxGapMs = d.maxGapMs = gap;
    let t = 760, got: string | null = null; n++;
    const push = (dx = 0, dy = 0) => { t += step; const e = d.push(f.push(readBody(pose(t, dx, dy), 'compact').sample!, stance)); if (e && !got) got = e.shot; };
    for (let i = 0; i < 6; i++) push();
    for (let i = 0; i < tr.length; i += every) push(-tr[i].x * 0.3, tr[i].y * 0.4);
    for (let i = 0; i < 4; i++) push();
    if (got) detected++; if (got === shot) correct++;
  }
  return { detected: detected / n, correct: correct / n };
}

describe('swing recognition at real device pose rates', () => {
  it('detects and classifies at 25 and ~8 poses/s', () => {
    for (const every of [1, 3]) {
      const r = rates(every);
      expect(r.detected).toBeGreaterThanOrEqual(0.95);
      expect(r.correct).toBeGreaterThanOrEqual(0.9);
    }
  });
  it('still detects swings at 5 poses/s once the gap adapts (shot type is unreliable there, documented limit)', () => {
    expect(rates(5).detected).toBeGreaterThanOrEqual(0.9);
  });
});
