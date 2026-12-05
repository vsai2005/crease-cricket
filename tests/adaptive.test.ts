import { describe, expect, it } from 'vitest';
import { ADAPT, AdaptiveRender, TIERS } from '../apps/web/src/adaptive';

describe('hardware-adaptive render tier', () => {
  it('steps decorative cost down under sustained low pose rate, one tier per window, crowd before shadows before scale', () => {
    const a = new AdaptiveRender(); let t = 0; const names: string[] = [];
    for (let i = 0; i < 20; i++) { t += 1000; const r = a.update({ posesPerSec: 9, ageP95Ms: 210 }, t); if (r) names.push(r.name); }
    expect(names).toEqual(['lean', 'minimal']);
    expect(TIERS[1].crowd).toBe(false); expect(TIERS[1].shadows).toBe(true); expect(TIERS[2].shadows).toBe(false);
    expect(TIERS[3].scale).toBeLessThan(TIERS[2].scale);
  });
  it('does not react to a single bad second, and steps back up only after sustained headroom', () => {
    const a = new AdaptiveRender();
    expect(a.update({ posesPerSec: 5, ageP95Ms: 300 }, 1000)).toBeNull();
    expect(a.update({ posesPerSec: 18, ageP95Ms: 150 }, 2000)).toBeNull();
    expect(a.tier.name).toBe('balanced');
    let up = null; for (let t = 3000; t <= 3000 + ADAPT.upAfterMs + 1000 && !up; t += 1000) up = a.update({ posesPerSec: 24, ageP95Ms: 120 }, t);
    expect(up?.name).toBe('full');
  });
  it('the graphics setting is a ceiling: Performance never renders above lean, Ultra may reach full; both still step down', () => {
    const a = new AdaptiveRender();
    expect(a.setCeiling(2)?.name).toBe('lean');
    let t = 0; for (let i = 0; i < 40; i++) a.update({ posesPerSec: 25, ageP95Ms: 100 }, (t += 1000));
    expect(a.tier.name).toBe('lean');
    for (let i = 0; i < 6; i++) a.update({ posesPerSec: 8, ageP95Ms: 260 }, (t += 1000));
    expect(a.tier.name).toBe('minimal');
    const u = new AdaptiveRender(); u.setCeiling(0); t = 0;
    for (let i = 0; i < 40; i++) u.update({ posesPerSec: 25, ageP95Ms: 100 }, (t += 1000));
    expect(u.tier.name).toBe('full');
  });
});
