import { describe, expect, it } from 'vitest';
import { StrokeReader, type PhoneStroke } from '../packages/phone-link/stroke';

type V = { x: number; y: number; z: number };
const D = Math.PI / 180;
/** Down the pitch and up again: 0 = the bat hangs down, + = its toe toward the bowler, - = lifted back; turned `aside`
 * degrees to the right of the bowler's line. */
const upright = (deg: number, aside = 0): V => ({ x: Math.sin(deg * D) * Math.sin(aside * D), y: -Math.cos(deg * D), z: -Math.sin(deg * D) * Math.cos(aside * D) });
/** A flat bat: 0 = pointing at the bowler, + = to the right on the screen. */
const flat = (deg: number): V => ({ x: Math.sin(deg * D), y: 0, z: -Math.cos(deg * D) });

/** Swing from one angle to another in `ms`, speeding up and slowing down like an arm does, read 60 times a second. */
function swing(pose: (deg: number) => V, from: number, to: number, ms: number, reader = new StrokeReader(), t0 = 0): PhoneStroke[] {
  const out: PhoneStroke[] = [];
  for (let t = -100; t <= ms + 100; t += 1000 / 60) {
    const k = Math.max(0, Math.min(1, t / ms)), s = reader.push(t0 + t, pose(from + (to - from) * (k * k * (3 - 2 * k))));
    if (s) out.push(s);
  }
  return out;
}

describe('a stroke from a phone held like a bat', () => {
  it('reads a straight drive once, early enough to meet the ball', () => {
    const got = swing(d => upright(d), -100, 80, 280);
    expect(got).toHaveLength(1);
    expect(got[0].soft).toBe(false);
    expect(Math.abs(got[0].angleDeg)).toBeLessThan(10);
    // The bat is really fastest at 140 ms; the stroke is known before that.
    expect(got[0].startTime).toBeGreaterThanOrEqual(0);
    expect(got[0].contactTime).toBeGreaterThan(110);
    expect(got[0].contactTime).toBeLessThan(190);
  });

  it('knows which side of the bowler the bat is swung to', () => {
    expect(swing(d => upright(d, 40), -90, 80, 260)[0].angleDeg).toBeCloseTo(40, -1);
    expect(swing(d => upright(d, -40), -90, 80, 260)[0].angleDeg).toBeCloseTo(-40, -1);
    expect(swing(flat, 110, -60, 300)[0].angleDeg).toBeLessThan(-30); // a pull, right to left
    expect(swing(flat, -80, 80, 300)[0].angleDeg).toBeGreaterThan(30); // a left-hander's
  });

  it('does not take the backlift for a stroke, and is ready for the one that follows', () => {
    const reader = new StrokeReader();
    expect(swing(d => upright(d), 0, -120, 260, reader)).toHaveLength(0);
    expect(swing(d => upright(d), -120, 70, 260, reader, 480)).toHaveLength(1);
  });

  it('does not count the follow-through or small movements', () => {
    expect(swing(d => upright(d), 0, 25, 400)).toHaveLength(0); // tapping the bat, shifting the grip
    const reader = new StrokeReader();
    expect(swing(d => upright(d), -100, 100, 260, reader)).toHaveLength(1);
    expect(swing(d => upright(d), 100, 0, 250, reader, 470)).toHaveLength(0); // back to the stance
  });

  it('calls a gentle push soft', () => {
    const got = swing(d => upright(d), -30, 45, 340);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every(s => s.soft)).toBe(true);
  });

  it('starts afresh after a gap in the readings', () => {
    const reader = new StrokeReader();
    reader.push(0, upright(-90)); reader.push(16, upright(-80));
    expect(reader.push(400, upright(60))).toBeNull();
    expect(reader.push(400, upright(70))).toBeNull(); // the same moment twice
  });
});
