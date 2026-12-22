import { describe, expect, it, vi } from 'vitest';
import { AutoGraphics, desktopTier, graphicsChoice, matchPlan, PHONE_RATE, PhoneRate, pixelRatio, RefreshPacer, usesFullBatter } from '../apps/web/src/render/graphics';

describe('graphics budget', () => {
  it('caps density before applying the tier scale', () => {
    expect(pixelRatio(3, .5)).toBe(1);
    expect(pixelRatio(1.5, .8)).toBeCloseTo(1.2);
  });

  it('keeps a desktop on Balanced through a few long frames, and drops it only when the typical frame is slow', () => {
    // Measured on a 2015 laptop in the first seconds of play: 26 ms typical, 63 ms p95. It had dropped to Low for good.
    expect(desktopTier([...Array(90).fill(26), ...Array(10).fill(63)])).toBe('balanced');
    expect(desktopTier(Array(50).fill(45))).toBe('low');
    expect(desktopTier([])).toBe('balanced');
    const g = new AutoGraphics();
    g.begin();
    for (let i=0;i<200;i++) expect(g.sample(i % 8 ? 25 : 70, i % 8 ? 25 : 70)).toBeUndefined();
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

  const withStorage = (run: (cache: Map<string,string>) => void) => {
    const cache = new Map<string,string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => cache.get(key), setItem: (key: string, value: string) => cache.set(key, value) });
    try { run(cache); } finally { vi.unstubAllGlobals(); }
  };

  it('remembers a slow desktop for good', () => withStorage(() => {
    const desk = new AutoGraphics();
    desk.begin();
    for (let i=0;i<60;i++) desk.sample(50, 50);
    expect(desk.tier).toBe('low');
    for (let i=2;i<=12;i++) {
      const next = new AutoGraphics();
      expect(next.begin()).toBe('low');
      for (let k=0;k<200;k++) next.sample(16.7, 16.7);
      expect(next.tier).toBe('low');
    }
  }));

  // Phones used to be measured and moved to Balanced or High after a reload. Performance now draws the same players, crowd,
  // turf and shadows, so a phone stays there and spends spare power on frame rate and sharpness (PhoneRate, FrameScaler).
  it('keeps every phone on the one-draw picture, however fast it is and whatever was remembered', () => withStorage(cache => {
    cache.set('cricket.graphics.auto.v6', JSON.stringify({ matches: 4, tier: 'balanced' }));
    const phone = new AutoGraphics(true);
    expect(phone.begin()).toBe('low');
    for (let i=0;i<400;i++) expect(phone.sample(8.3, 16.7)).toBeUndefined();
    expect(new AutoGraphics(true).begin()).toBe('low');
  }));

  it('draws 60 frames a second on a phone that keeps up, through a few late ones', () => withStorage(() => {
    const rate = new PhoneRate();
    rate.begin();
    for (let i=0;i<2000;i++) expect(rate.sample(i % 6 ? 16.7 : 33.4, 7)).toBe(false);
    expect(rate.fps).toBe(60);
  }));

  it('settles on a steady 30 when a phone misses frames, remembers it, and tries again some matches later', () => withStorage(() => {
    const slow = (rate: PhoneRate, frames: number) => { let changes = 0; for (let i=0;i<frames;i++) if (rate.sample(i % 3 ? 16.7 : 33.4, 14)) changes++; return changes; };
    const rate = new PhoneRate();
    rate.begin();
    expect(slow(rate, PHONE_RATE.window * PHONE_RATE.badWindows - 1)).toBe(0);
    expect(slow(rate, 1)).toBe(1);
    expect(rate.fps).toBe(30);
    expect(slow(rate, 3000)).toBe(0); // busy frames: it stays
    const tried: number[] = [];
    for (let i=0;i<4;i++) { const next = new PhoneRate(); next.begin(); tried.push(next.fps); }
    expect(tried.slice(0, 2)).toEqual([30, 30]);
    expect(tried).toContain(60);
  }));

  it('goes back up when 30 turns out to be easy, but not after two drops in one sitting', () => withStorage(() => {
    const rate = new PhoneRate();
    rate.begin();
    const drop = () => { for (let i=0;i<PHONE_RATE.window*PHONE_RATE.badWindows;i++) rate.sample(33.4, 3); };
    const easy = () => { for (let i=0;i<PHONE_RATE.window*PHONE_RATE.easyWindows;i++) rate.sample(33.4, 3); };
    drop(); expect(rate.fps).toBe(30);
    easy(); expect(rate.fps).toBe(60);
    drop(); expect(rate.fps).toBe(30);
    easy(); easy(); expect(rate.fps).toBe(30);
  }));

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
  // Phones draw it with its textures on every setting now (render/onePiece.ts: one call a player).
  for (const tier of ['low', 'balanced', 'high', 'ultra']) expect(usesFullBatter(tier, true)).toBe(true);
  for (const tier of ['balanced', 'high', 'ultra']) expect(usesFullBatter(tier, false)).toBe(true);
  expect(usesFullBatter('low', false)).toBe(false);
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
