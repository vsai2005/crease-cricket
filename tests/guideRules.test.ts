import { describe, expect, it } from 'vitest';
import { guideFor } from '../apps/web/src/guideRules';

type Pt = [number, number, number?];
function frame(pts: Record<number, Pt>): any {
  const lm = new Float32Array(33 * 4);
  for (const [i, [x, y, vis]] of Object.entries(pts)) { const k = Number(i) * 4; lm[k] = x; lm[k + 1] = y; lm[k + 3] = vis ?? 0.95; }
  return { timestamp: 1, aspectRatio: 1.33, capabilities: { image2D: true, estimatedDepth: true }, landmarks: lm };
}
const good = (cx = 0.5, sw = 0.18): Record<number, Pt> => ({ 11: [cx + sw / 2, 0.3], 12: [cx - sw / 2, 0.3], 15: [cx + 0.03, 0.62], 16: [cx - 0.03, 0.62], 23: [cx + 0.05, 0.6], 24: [cx - 0.05, 0.6], 27: [cx + 0.05, 0.92], 28: [cx - 0.05, 0.92] });

describe('position guide', () => {
  it('asks to step in when no person is detected', () => {
    expect(guideFor(null, 'compact', null, false).code).toBe('no-person');
    expect(guideFor(frame({}), 'compact', null, false).code).toBe('no-person');
  });
  it('accepts a well-placed person and reports hold while calibrating', () => {
    expect(guideFor(frame(good()), 'compact', 120, false)).toMatchObject({ code: 'good', ok: true });
    expect(guideFor(frame(good()), 'compact', 120, true)).toMatchObject({ code: 'hold', ok: true });
  });
  it('says move closer when small and back when large or cut off at the bottom', () => {
    expect(guideFor(frame(good(0.5, 0.06)), 'compact', null, false).code).toBe('closer');
    expect(guideFor(frame(good(0.5, 0.4)), 'compact', null, false).code).toBe('back');
    const cut = good(); cut[15] = [0.53, 0.99]; cut[16] = [0.47, 0.99];
    expect(guideFor(frame(cut), 'compact', null, false).code).toBe('back');
  });
  it('needs feet in full-body mode', () => {
    const f = good(); f[27] = [0.55, 0.99]; f[28] = [0.45, 0.99];
    expect(guideFor(frame(f), 'full', null, false).code).toBe('feet');
    expect(guideFor(frame(good()), 'full', null, false).ok).toBe(true);
  });
  it('is mirror-aware for sideways guidance', () => {
    // Person at raw right (x=0.75) appears at displayed left -> step to your right to recentre.
    expect(guideFor(frame(good(0.75)), 'compact', null, false).code).toBe('right');
    expect(guideFor(frame(good(0.25)), 'compact', null, false).code).toBe('left');
  });
  it('asks compact players to step back until the waist is visible', () => {
    const f = good(); f[23] = [0.55, 0.6, 0.1]; f[24] = [0.45, 0.6, 0.1];
    expect(guideFor(frame(f), 'compact', null, false)).toMatchObject({ code: 'back', ok: false });
    expect(guideFor(frame(f), 'compact', null, false).message).toContain('waist');
  });
  it('asks for hands together and lowered, matching calibration rules', () => {
    const apart = good(); apart[15] = [0.62, 0.62]; apart[16] = [0.38, 0.62];
    expect(guideFor(frame(apart), 'compact', null, false).message).toContain('hands together');
    const high = good(); high[15] = [0.52, 0.15]; high[16] = [0.48, 0.15];
    expect(guideFor(frame(high), 'compact', null, false).message).toContain('Lower your hands');
  });
  it('warns when too dark', () => {
    expect(guideFor(frame(good()), 'compact', 20, false).code).toBe('light');
  });
  it('asks for hands when wrists are hidden', () => {
    const f = good(); f[15] = [0.53, 0.62, 0.1]; f[16] = [0.47, 0.62, 0.1];
    expect(guideFor(frame(f), 'compact', null, false).code).toBe('hands');
  });
});
