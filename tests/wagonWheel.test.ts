import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CricketGame, type DeliveryResult } from '../packages/cricket';
import { inningsStats, wagonLines, WagonWheel } from '../apps/web/src/WagonWheel';

const r = (runs: number, angleDeg: number, distance: number, extra: Partial<DeliveryResult> = {}) => ({ runs, wicket: false, quality: 'good', shot: 'straight', legal: true, shotDir: { angleDeg, distance }, ...extra }) as DeliveryResult;

describe('wagon wheel (round 3 presentation)', () => {
  it('the engine records where a struck ball went (aimed off side -> positive angle)', () => {
    const g = new CricketGame({ seed: 11, difficulty: 'practice' }); g.start();
    let s = g.getSnapshot();
    while (s.time < s.contactTime - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 240, s.contactTime - s.time)); s = g.getSnapshot(); }
    g.swing('cover', 0.8, 0, { angleDeg: 50, elevDeg: 4, speed: 22 });
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    const d = g.getSnapshot().lastResult?.shotDir;
    expect(d).toBeTruthy(); expect(d!.angleDeg).toBeGreaterThan(15); expect(d!.distance).toBeGreaterThan(5);
  });
  it('maps shots into the circle (straight = up, off = right, capped at the rope) and summarises the innings', () => {
    const lines = wagonLines([r(1, 0, 35), r(4, 90, 80), { ...r(0, 0, 0), shotDir: null }]);
    expect(lines).toHaveLength(2);
    expect(lines[0].x).toBeCloseTo(0, 6); expect(lines[0].y).toBeCloseTo(-0.5, 6);
    expect(lines[1].x).toBeCloseTo(1, 6);
    const st = inningsStats([r(1, 0, 35), r(4, 90, 80, { outcome: 'four' }), r(0, 0, 0, { shotDir: null }), r(6, -20, 90, { outcome: 'six' })]);
    expect(st).toMatchObject({ balls: 4, runs: 11, strikeRate: 275, dots: 25, fours: 1, sixes: 1 });
  });
  it('renders an SVG wheel with a line per shot and the stats', () => {
    const html = renderToStaticMarkup(createElement(WagonWheel, { history: [r(1, 0, 35), r(4, 45, 75, { outcome: 'four' }), r(0, 10, 20, { wicket: true })] }));
    expect(html).toContain('<svg'); expect((html.match(/<line /g) ?? []).length).toBe(2); expect(html).toContain('✕'); expect(html).toContain('STRIKE RATE');
  });
});
