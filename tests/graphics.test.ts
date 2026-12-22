import { describe, expect, it, vi } from 'vitest';
import { AutoGraphics, desktopTier, graphicsChoice, matchPlan, measuredTier, pixelRatio, RefreshPacer, usesFullBatter } from '../apps/web/src/render/graphics';

describe('graphics budget', () => {
  it('caps density before applying the tier scale', () => {
    expect(pixelRatio(3, .5)).toBe(1);
    expect(pixelRatio(1.5, .8)).toBeCloseTo(1.2);
  });

  it('drops Balanced on a draw p95 above 40 ms and lifts Low only at a callback p95 of 20 ms or less', () => {
    expect(measuredTier('balanced', [], [...Array(96).fill(40), 45, 45, 45, 45])).toBe('balanced');
    expect(measuredTier('balanced', [], [...Array(95).fill(33), 41, 41, 41, 41, 41])).toBe('low');
    expect(measuredTier('low', Array(100).fill(16.7), Array(50).fill(33.3))).toBe('balanced');
    expect(measuredTier('low', [...Array(90).fill(16.7), ...Array(10).fill(33.3)], [])).toBe('low');
    // Draw work (high-end step 1): a fast phone on Low (9 ms) moves up; a 2x slower one (17 ms) does not.
    expect(measuredTier('low', Array(100).fill(16.7), Array(50).fill(33.3), Array(50).fill(9))).toBe('balanced');
    expect(measuredTier('low', Array(100).fill(16.7), Array(50).fill(33.3), Array(50).fill(17))).toBe('low');
    // Full-scene Balanced: 18 ms work with a 42 ms gap p95 stays; 42 ms work (2x slower phone) or stalls drop to Low.
    expect(measuredTier('balanced', [], Array(50).fill(42), Array(50).fill(18))).toBe('balanced');
    expect(measuredTier('balanced', [], Array(50).fill(45), Array(50).fill(42))).toBe('low');
    expect(measuredTier('balanced', [], Array(50).fill(60), Array(50).fill(18))).toBe('low');
  });

  it('keeps a desktop on Balanced through a few long frames, and drops it only when the typical frame is slow', () => {
    // Measured on a 2015 laptop in the first seconds of play: 26 ms typical, 63 ms p95. It had dropped to Low for good.
    expect(desktopTier([...Array(90).fill(26), ...Array(10).fill(63)])).toBe('balanced');
    expect(desktopTier(Array(50).fill(45))).toBe('low');
    expect(desktopTier([])).toBe('balanced');
    const g = new AutoGraphics();
    g.begin();
    for (let i=0;i<200;i++) expect(g.sample(i % 8 ? 25 : 70, i % 8 ? 25 : 70, 20)).toBeUndefined();
    expect(g.tier).toBe('balanced');
  });

  it('starts touch devices on Low and desktops on Balanced, then rechecks every fifth match', () => {
    expect(new AutoGraphics(true).begin()).toBe('low');
    const g = new AutoGraphics();
    expect(g.begin()).toBe('balanced');
    for (let i=0;i<10;i++) g.sample(100, 100);
    for (let i=0;i<50;i++) expect(g.sample(40, 40)).toBeUndefined();
    expect(g.tier).toBe('balanced');
    const slow = new AutoGraphics();
    slow.begin();
    for (let i=0;i<59;i++) expect(slow.sample(50, 50)).toBeUndefined();
    expect(slow.sample(50, 50)).toBe('low');
    expect(matchPlan({ matches: 3, tier: 'low' })).toEqual({ matches: 4, measure: false, start: 'low' });
    expect(matchPlan({ matches: 4, tier: 'low' })).toEqual({ matches: 5, measure: true, start: 'low' });
    expect(matchPlan({ matches: 0 }, 'low')).toEqual({ matches: 1, measure: true, start: 'low' });
    expect(matchPlan({ matches: 9, tier: 'balanced' }).measure).toBe(true);
  });

  it('remembers the result: a slow desktop stays Low, a fast phone moves up', () => {
    const cache = new Map<string,string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => cache.get(key),
      setItem: (key: string, value: string) => cache.set(key, value),
    });
    try {
      const desk = new AutoGraphics();
      desk.begin();
      for (let i=0;i<60;i++) desk.sample(50, 50);
      expect(desk.tier).toBe('low');
      for (let i=2;i<=5;i++) expect(new AutoGraphics().begin()).toBe('low');
      cache.clear();
      const phone = new AutoGraphics(true);
      phone.begin();
      // 30 fps cap at 60 Hz: every other callback draws; all fit one refresh.
      const decisions = [];
      for (let i=0;i<200;i++) decisions.push(phone.sample(16.7, i % 2 ? 33.4 : undefined));
      // The upgrade is remembered but not applied mid-session, including at the next match.
      expect(decisions.filter(Boolean)).toEqual([]);
      expect(phone.tier).toBe('low');
      expect(phone.begin()).toBe('low');
      expect(new AutoGraphics(true).begin()).toBe('balanced');
      // A demotion is final for Auto: a later fast Low measurement does not promote again.
      cache.set('cricket.graphics.auto.v5', JSON.stringify({ matches: 4, tier: 'balanced' }));
      const flaky = new AutoGraphics(true);
      expect(flaky.begin()).toBe('balanced');
      for (let i=0;i<60;i++) flaky.sample(50, 50);
      expect(flaky.tier).toBe('low');
      cache.set('cricket.graphics.auto.v5', JSON.stringify({ ...JSON.parse(cache.get('cricket.graphics.auto.v5')!), matches: 9 }));
      const again = new AutoGraphics(true);
      expect(again.begin()).toBe('low');
      for (let i=0;i<200;i++) again.sample(16.7, i % 2 ? 33.4 : undefined);
      expect(JSON.parse(cache.get('cricket.graphics.auto.v5')!)).toEqual({ matches: 10, tier: 'low', demoted: true });
    } finally { vi.unstubAllGlobals(); }
  });

  it('promotes only measured touch sessions, validates High after reload and remembers a failed trial', () => {
    const cache = new Map<string,string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => cache.get(key),
      setItem: (key: string, value: string) => cache.set(key, value),
    });
    try {
      const run = (g: AutoGraphics, ms=16.7) => {
        g.begin();
        for (let i=0; i<200; i++) g.sample(ms, i % 2 ? ms*2 : undefined);
      };
      const desktop = new AutoGraphics();
      run(desktop);
      expect(new AutoGraphics().tier).toBe('balanced');
      cache.clear();
      const low = new AutoGraphics(true);
      run(low);
      expect(low.begin()).toBe('low');
      const balanced = new AutoGraphics(true);
      expect(balanced.tier).toBe('balanced');
      run(balanced);
      expect(balanced.begin()).toBe('balanced');
      const high = new AutoGraphics(true);
      expect(high.tier).toBe('high');
      run(high, 24);
      expect(high.tier).toBe('balanced');
      for (let i=0; i<10; i++) run(new AutoGraphics(true));
      expect(new AutoGraphics(true).tier).toBe('balanced');
      expect(measuredTier('balanced', [15], [30], [], true)).toBe('balanced');
      expect(measuredTier('balanced', Array(120).fill(19), Array(60).fill(33), [], true)).toBe('balanced');
      // Fast callbacks are not enough: the full scene must also be cheap to draw.
      expect(measuredTier('balanced', Array(120).fill(16.7), Array(60).fill(33), Array(60).fill(25), true)).toBe('balanced');
      expect(measuredTier('balanced', Array(120).fill(16.7), Array(60).fill(33), Array(60).fill(17), true)).toBe('high');
      expect(measuredTier('high', Array(120).fill(16.7), Array(60).fill(33), Array(60).fill(35), true)).toBe('balanced');
    } finally { vi.unstubAllGlobals(); }
  });

  it('respects explicit settings and URL overrides', () => {
    expect(graphicsChoice(null, 'ultra')).toBe('ultra');
    expect(graphicsChoice('performance', 'ultra')).toBe('low');
    expect(graphicsChoice('high', 'low')).toBe('balanced');
    expect(graphicsChoice('phone-high', 'low')).toBe('high');
    expect(graphicsChoice(null, 'high')).toBe('high');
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

it('downloads the full-detail batter only where it is drawn with its textures', () => {
  for (const touch of [true, false]) {
    expect(usesFullBatter('low', touch)).toBe(false);
    expect(usesFullBatter('high', touch)).toBe(true);
    expect(usesFullBatter('ultra', touch)).toBe(true);
  }
  expect(usesFullBatter('balanced', true)).toBe(false);
  expect(usesFullBatter('balanced', false)).toBe(true);
});

it.each([[30,60],[60,120],[120,90],[90,60],[60,144]])('keeps camera draws capped across %i to %i Hz', (from,to)=>{
  const p=new RefreshPacer();
  const run=(hz:number,count:number)=>{
    let draws=0;
    for(let i=0;i<count;i++){
      p.observe(1000/hz,true);
      if(p.due(30))draws++;
    }
    return draws;
  };
  run(from,60);
  run(to,30);
  expect(run(to,to*2)).toBe(60);
});
