import { describe, expect, it } from 'vitest';
import { planReload, ScreenAwake, takeResume } from '../apps/web/src/recovery';

const store = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const MIN = 60_000;

describe('lost graphics', () => {
  it('goes back into the match once after the reload', () => {
    const s = store();
    expect(takeResume(s)).toBe(false);
    expect(planReload(s, true, 0)).toBe(true);
    expect(takeResume(s)).toBe(true);
    expect(takeResume(s)).toBe(false);
    expect(planReload(s, false, MIN)).toBe(true);
    expect(takeResume(s)).toBe(false);
  });

  it('stops reloading when it does not help, and starts afresh later', () => {
    const s = store();
    expect([0, 1, 2, 3].map(m => planReload(s, true, m * MIN))).toEqual([true, true, false, false]);
    expect(planReload(s, true, 7 * MIN)).toBe(true);
  });

  it('never throws on a damaged or locked store', () => {
    const s = store(); s.m.set('crease.recover', '{oops');
    expect(takeResume(s)).toBe(false);
    expect(planReload(s, true, 0)).toBe(true);
    s.m.set('crease.recover', JSON.stringify({ resume: 'yes', reloads: 'x' }));
    expect(takeResume(s)).toBe(false);
    const locked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(takeResume(locked)).toBe(false);
    expect(planReload(locked, true)).toBe(false);
  });
});

describe('the screen stays on', () => {
  function phone(refuse = false) {
    const locks: { released: boolean; release(): Promise<void> }[] = [];
    const request = async () => {
      if (refuse) throw new Error('battery low');
      const lock = { released: false, async release() { lock.released = true; } };
      locks.push(lock);
      return lock;
    };
    return { locks, nav: { wakeLock: { request } } as unknown as Navigator };
  }

  it('during play only, with one lock at a time', async () => {
    const p = phone(), a = new ScreenAwake(p.nav);
    await a.set(true); await a.set(true);
    expect(p.locks.map(l => l.released)).toEqual([false]);
    await a.set(false);
    expect(p.locks.map(l => l.released)).toEqual([true]);
  });

  it('asks again after the browser let go in the background', async () => {
    const p = phone(), a = new ScreenAwake(p.nav);
    await a.set(true);
    p.locks[0].released = true;
    await a.set(true);
    expect(p.locks).toHaveLength(2);
  });

  it('lets go when play ended while the browser was still answering', async () => {
    const p = phone(), a = new ScreenAwake(p.nav), asked = a.set(true);
    await a.set(false); await asked;
    expect(p.locks.map(l => l.released)).toEqual([true]);
  });

  it('is only a wish: no support or a refusal changes nothing', async () => {
    await expect(new ScreenAwake({}).set(true)).resolves.toBeUndefined();
    const a = new ScreenAwake(phone(true).nav);
    await expect(a.set(true)).resolves.toBeUndefined();
    await expect(a.set(false)).resolves.toBeUndefined();
  });
});
