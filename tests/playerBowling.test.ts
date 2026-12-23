import { describe, expect, it } from 'vitest';
import { CricketGame, type BowlLine } from '../packages/cricket';
import { aiBat, AI_BATTERS } from '../packages/cricket/aiBatter';
import type { LengthKind } from '../packages/cricket/bowling';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe('AI batter decisions (round 3 player bowling)', () => {
  it('leaves a good-length ball well outside off; pulls a short ball; defends a good ball on the stumps', () => {
    expect(aiBat({ length: 'good', variation: 'seam-up', offX: 0.4, height: 0.7, needRate: 0 }, AI_BATTERS.pro, seq(0.1)).action).toBe('leave');
    const pull = aiBat({ length: 'short', variation: 'seam-up', offX: 0, height: 1.0, needRate: 0 }, AI_BATTERS.club, seq(0.9, 0.5, 0.5));
    expect(pull.action === 'swing' && pull.shot).toBe('pull');
    const block = aiBat({ length: 'good', variation: 'seam-up', offX: 0.02, height: 0.5, needRate: 0 }, AI_BATTERS.club, seq(0.99, 0.5, 0.5));
    expect(block.action === 'swing' && block.shot).toBe('defend');
  });
  it('is early on a slower ball and chases harder when the rate is high', () => {
    let early = 0;
    for (let k = 0; k < 200; k++) { let s = k * 9301 + 49297; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); const d = aiBat({ length: 'full', variation: 'slower-ball', offX: 0, height: 0.5, needRate: 0 }, AI_BATTERS.club, r); if (d.action === 'swing') early += d.timingError; }
    expect(early / 200).toBeLessThan(-0.02);
    const relaxed = aiBat({ length: 'good', variation: 'seam-up', offX: 0.4, height: 0.7, needRate: 0 }, AI_BATTERS.club, seq(0.5));
    const chasing = aiBat({ length: 'good', variation: 'seam-up', offX: 0.4, height: 0.7, needRate: 3 }, AI_BATTERS.club, seq(0.5, 0.5, 0.5));
    expect(relaxed.action).toBe('leave'); expect(chasing.action).toBe('swing');
  });
});

describe('player bowling through the engine', () => {
  const ball = (length: LengthKind, line: BowlLine, seed: number) => {
    const g = new CricketGame({ seed, difficulty: 'club', bowler: 'swing', aiBatter: 'club' });
    g.requestDelivery({ length, line }); g.start();
    const d = (g as unknown as { delivery: { length: string } }).delivery;
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    return { length: d.length, r: g.getSnapshot().lastResult };
  };
  it('bowls the requested length', () => {
    for (const l of ['yorker', 'good', 'short', 'bouncer'] as const) expect(['full-toss', l]).toContain(ball(l, 'off', 8100).length);
  });
  it('good length on off is far cheaper than short or full on the stumps (80 balls each)', () => {
    // 20 balls used to sit one single from the limit; over 160 balls the gaps are 1.4 and 1.1 runs a ball.
    const rate = (length: LengthKind, line: BowlLine) => { let runs = 0; for (let k = 0; k < 80; k++) runs += ball(length, line, 8200 + k).r?.runs ?? 0; return runs / 80; };
    const good = rate('good', 'off');
    expect(good).toBeLessThan(1.1);
    expect(rate('full', 'middle')).toBeGreaterThan(good + 0.8);
    expect(rate('short', 'middle')).toBeGreaterThan(good + 0.5);
  }, 120_000);
});

import { decisionText } from '../apps/web/src/BowlPanel';
describe('bowling panel feedback', () => {
  it('tells the player what the batter did with the last ball', () => {
    expect(decisionText(null)).toMatch(/waits/);
    expect(decisionText({ action: 'leave' })).toMatch(/left alone/);
    expect(decisionText({ action: 'swing', shot: 'defend', power: 0.1, timingError: 0, shape: { angleDeg: 0, elevDeg: -4, speed: 2 } })).toMatch(/defended/);
    expect(decisionText({ action: 'swing', shot: 'pull', power: 0.9, timingError: 0, shape: { angleDeg: -90, elevDeg: 8, speed: 24 } })).toMatch(/pull/);
  });
});

describe('captain\'s field (round 3)', () => {
  // 40 balls until 2026-12-23. The defensive field now has five men on the rope: it gives singles and saves fours, which 40
  // balls (33 runs against 32) cannot show. Over 200 it conceded 145 and 2 boundaries against 177 and 13.
  it('a defensive field concedes no more runs, and fewer boundaries, off good-length balls than auto (same deliveries, 200 balls)', () => {
    const rate = (field: 'auto' | 'defend') => { let runs = 0, fours = 0; for (let k = 0; k < 200; k++) { const g = new CricketGame({ seed: 9000 + k, difficulty: 'club', bowler: 'swing', aiBatter: 'good' }); g.setField(field); g.requestDelivery({ length: 'good', line: 'off' }); g.start(); for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120); const r = g.getSnapshot().lastResult?.runs ?? 0; runs += r; if (r >= 4) fours++; } return { runs, fours }; };
    const defend = rate('defend'), auto = rate('auto');
    expect(defend.runs).toBeLessThanOrEqual(auto.runs);
    expect(defend.fours).toBeLessThan(auto.fours);
  }, 120_000);
});

describe('a match of one over', () => {
  const innings = (seed: number, target: number) => {
    const g = new CricketGame({ seed, difficulty: 'club', overs: 1, target, aiBatter: 'good' });
    for (let ball = 0; ball < 12 && g.getSnapshot().phase !== 'complete'; ball++) {
      g.requestDelivery({ length: 'good', line: 'middle' }); g.start();
      for (let i = 0; i < 60 * 40; i++) { g.update(1 / 60); const { phase } = g.getSnapshot(); if (phase === 'ready' || phase === 'complete') break; }
    }
    return g.getSnapshot().score;
  };
  // The computer used to block all six balls, batting first or needing one run to win.
  it('is all hitting for the computer, even off good balls on the stumps', () => {
    const scores = Array.from({ length: 12 }, (_, k) => innings(300 + k, 0));
    expect(scores.reduce((a, b) => a + b) / 12).toBeGreaterThan(4.5);
    expect(scores.filter(s => s === 0)).toEqual([]);
  }, 60_000);
  it('knocks off a tiny target', () => {
    const won = Array.from({ length: 12 }, (_, k) => innings(400 + k, 2) >= 2).filter(Boolean).length;
    expect(won).toBeGreaterThanOrEqual(11);
  }, 60_000);
});
