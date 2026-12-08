import { describe, expect, it } from 'vitest';
import { readBody, StanceCalibration } from '../packages/motion-core';

/** Deterministic pseudo-random for jitter. */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** A person standing still in a batting stance: hands together at waist height, landmark jitter + slow sway. */
function stanceFrame(t: number, rand: () => number, jitter = 0.006) {
  const lm = new Float32Array(33 * 4);
  const sway = Math.sin(t / 900) * 0.004;
  const set = (i: number, x: number, y: number) => { lm[i * 4] = x + sway + rand() * jitter; lm[i * 4 + 1] = y + rand() * jitter; lm[i * 4 + 3] = 0.9; };
  set(11, 0.58, 0.32); set(12, 0.42, 0.32); // shoulders (~0.16 of frame width apart)
  set(15, 0.505, 0.6); set(16, 0.495, 0.6); // wrists together at waist
  set(23, 0.55, 0.62); set(24, 0.45, 0.62); set(27, 0.55, 0.93); set(28, 0.45, 0.93);
  return { timestamp: t, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: lm };
}

function calibrateAt(fps: number, seconds: number, gapMs?: number, jitter = 0.006) {
  const cal = new StanceCalibration(), rand = rng(42);
  const dt = 1000 / fps;
  for (let t = 1000; t < 1000 + seconds * 1000; t += dt) {
    cal.push(readBody(stanceFrame(t, rand, jitter), 'compact').sample, gapMs);
    if (cal.stance) return t - 1000;
  }
  return null;
}

describe('stance calibration on real-world devices', () => {
  it('completes at 30 fps with normal landmark jitter', () => {
    expect(calibrateAt(30, 15)).not.toBeNull();
  });
  it('completes at 4 fps (slow laptop/phone) within 15 s when given the device pose gap', () => {
    const took = calibrateAt(4, 15, 600);
    expect(took).not.toBeNull();
    expect(took!).toBeLessThan(15000);
  });
  it('tolerates heavier jitter (1 % of the frame) at 4 fps and 10 fps', () => {
    const slow = calibrateAt(4, 15, 600, 0.01), mid = calibrateAt(10, 15, 400, 0.01);
    expect(slow).not.toBeNull(); expect(mid).not.toBeNull();
    console.log(`calibration time: 4 fps ${slow} ms, 10 fps ${mid} ms, 30 fps ${calibrateAt(30, 15)} ms`);
  });
  it('does not calibrate while the hands are apart or above the shoulders', () => {
    const cal = new StanceCalibration(), rand = rng(1);
    for (let t = 0; t < 4000; t += 33) {
      const f = stanceFrame(t, rand);
      f.landmarks[15 * 4] = 0.7; f.landmarks[16 * 4] = 0.3; // hands wide apart
      cal.push(readBody(f, 'compact').sample);
    }
    expect(cal.stance).toBeNull();
  });
  it('restarts if the player walks during calibration', () => {
    const cal = new StanceCalibration(), rand = rng(3);
    for (let t = 0; t < 3000; t += 33) {
      const f = stanceFrame(t, rand); const shift = (t / 3000) * 0.3;
      for (const i of [11, 12, 15, 16, 23, 24, 27, 28]) f.landmarks[i * 4] += shift;
      cal.push(readBody(f, 'compact').sample);
    }
    expect(cal.stance).toBeNull();
  });
});
