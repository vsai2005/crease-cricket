import { describe, expect, it, vi } from 'vitest';
import { AutoGraphics, graphicsChoice, matchPlan, measuredTier, pixelRatio, RefreshPacer } from '../apps/web/src/render/graphics';

describe('graphics budget', () => {
  it('caps density before applying the tier scale', () => {
    expect(pixelRatio(3, .5)).toBe(1);
    expect(pixelRatio(1.5, .8)).toBeCloseTo(1.2);
  });

  it('uses the frame p95 and a strict 40 ms boundary', () => {
    expect(measuredTier([...Array(96).fill(40), 45, 45, 45, 45])).toBe('balanced');
    expect(measuredTier([...Array(95).fill(33), 41, 41, 41, 41, 41])).toBe('low');
  });

  it('ignores startup, samples two seconds and rechecks every fifth match', () => {
    const g = new AutoGraphics();
    expect(g.begin()).toBe('balanced');
    for (let i=0;i<10;i++) g.sample(100);
    for (let i=0;i<49;i++) expect(g.sample(40)).toBeUndefined();
    expect(g.sample(40)).toBe('balanced');
    expect(matchPlan({ matches: 3, tier: 'low' })).toEqual({ matches: 4, measure: false, start: 'low' });
    expect(matchPlan({ matches: 4, tier: 'low' })).toEqual({ matches: 5, measure: true, start: 'balanced' });
    expect(matchPlan({ matches: 9, tier: 'balanced' }).measure).toBe(true);
  });

  it('persists a slow result and starts the fifth Auto match on Balanced', () => {
    const cache = new Map<string,string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => cache.get(key),
      setItem: (key: string, value: string) => cache.set(key, value),
    });
    try {
      const first = new AutoGraphics();
      first.begin();
      for (let i=0;i<60;i++) first.sample(50);
      expect(first.tier).toBe('low');
      for (let i=2;i<5;i++) expect(new AutoGraphics().begin()).toBe('low');
      expect(new AutoGraphics().begin()).toBe('balanced');
    } finally { vi.unstubAllGlobals(); }
  });

  it('respects explicit settings and URL overrides', () => {
    expect(graphicsChoice(null, 'ultra')).toBe('ultra');
    expect(graphicsChoice('performance', 'ultra')).toBe('low');
    expect(graphicsChoice('high', 'low')).toBe('balanced');
    expect(graphicsChoice('ultra', 'auto')).toBe('ultra');
    expect(graphicsChoice('unknown', 'auto')).toBe('auto');
  });

  it('keeps the refresh phase after a dropped callback', () => {
    const p = new RefreshPacer();
    const drawn = [1,1,2,1,1,1].map(ticks => {
      p.observe(ticks*1000/60);
      return p.due(30);
    });
    expect(drawn).toEqual([true,false,true,true,false,true]);
  });

  it.each([60,90,120])('counts refreshes at %i Hz despite jitter', hz => {
    const p = new RefreshPacer();
    for (let i=0;i<30;i++) p.observe(1000/hz);
    const frames = [];
    for (let i=0;i<hz;i++) {
      p.observe(1000/hz + (i%2 ? 1 : -1));
      if (p.due(30)) frames.push(i);
    }
    expect(frames).toEqual(Array.from({length:30}, (_,i) => i*hz/30));
  });
});
