import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { decideLbw } from '../packages/cricket/lbw';
import { WICKET_Z } from '../packages/cricket/config';
import { ballAt } from '../packages/cricket/physics';
import { BallTracking, scoreBug, trackingRows } from '../apps/web/src/BallTracking';

// Round 3 presentation: the LBW ball-tracking panel must always agree with the engine's own decision.
const ball = (x: number, z: number, vx = 0) => ballAt({ x, y: 0.4, z }, { x: vx, y: -0.5, z: 25 });
const decide = (pitchX: number, impactX: number, opts: { batFirst?: boolean; stroke?: boolean; vx?: number } = {}) =>
  decideLbw({ pitch: { x: pitchX, y: 0, z: 4 }, impact: { x: impactX, y: 0.4, z: WICKET_Z - 1.5 }, ballAtImpact: ball(impactX, WICKET_Z - 1.5, opts.vx ?? 0),
    hand: 1, batFirst: !!opts.batFirst, strokeAttempted: opts.stroke ?? true }, ball(0, 0));

describe('LBW ball tracking (round 3 presentation)', () => {
  it('in line, hitting: three red rows and OUT, matching the engine', () => {
    const d = decide(0, 0);
    const r = trackingRows(d)!;
    expect(r).toMatchObject({ pitching: 'IN LINE', impact: 'IN LINE', wickets: d.wouldHit ? 'HITTING' : 'MISSING', out: d.out });
    if (d.out) expect(r.against).toEqual({ pitching: true, impact: true, wickets: true });
  });

  it('pitched outside leg: shown and NOT OUT (right-hander: leg side is negative x)', () => {
    const d = decide(-0.5, 0);
    const r = trackingRows(d)!;
    expect(r.pitching).toBe('OUTSIDE LEG');
    expect(r.against.pitching).toBe(false);
    expect(r.out).toBe(false);
  });

  it('impact outside off with a shot offered: NOT OUT', () => {
    const r = trackingRows(decide(0.3, 0.4))!;
    expect(r.impact).toBe('OUTSIDE OFF');
    expect(r.out).toBe(false);
  });

  it('bat first or no decision: no panel', () => {
    expect(trackingRows(decide(0, 0, { batFirst: true }))).toBeNull();
    expect(trackingRows(null)).toBeNull();
    expect(renderToStaticMarkup(createElement(BallTracking, { lbw: null }))).toBe('');
  });

  it('renders the rows and the verdict', () => {
    const html = renderToStaticMarkup(createElement(BallTracking, { lbw: decide(0, 0) }));
    expect(html).toContain('PITCHING');
    expect(html).toContain('WICKETS');
    expect(html).toMatch(/NOT OUT|OUT/);
  });

  it('score bug: run rate and required rate', () => {
    expect(scoreBug(12, 4, null, 6)).toMatchObject({ crr: 18, need: null });
    const b = scoreBug(10, 3, 24, 6);
    expect(b).toMatchObject({ need: 14, left: 3 });
    expect(b.rrr).toBeCloseTo(28);
    expect(scoreBug(0, 0, 24, 6).crr).toBe(0);
  });
});
