import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CricketGame } from '../packages/cricket';
import { SIDE_STEP, STEP } from '../packages/cricket/config';
import { MANUAL_WIND_UP_MS } from '../packages/cricket/timing';
import { footing, idealLine } from '../packages/cricket/stroke';
import { stepToward } from '../apps/web/src/BattingControls';
import { BattingInput, BINDINGS_KEY, DEFAULT_BINDINGS } from '../apps/web/src/input/battingInput';
import { SIDE_STRIDE, sideFoot, SideStep } from '../apps/web/src/render/sideStep';

const match = (hand: 'left' | 'right' = 'right', manual = true, seed = 20) => {
  const g = new CricketGame({ seed, difficulty: 'club', runup: 'none', handedness: hand, ...(manual ? { manualBatting: { format: 'open' as const, inputOffsetMs: 0 } } : {}), autoRun: false });
  g.start(); return g;
};
const shift = (g: CricketGame) => g.getSnapshot().manualBatting!.shift;

describe('moving across the crease', () => {
  it('goes while it is held, at a walking pace, and no further than a stride from the guard', () => {
    for (const hand of ['right', 'left'] as const) for (const way of [-1, 1]) {
      const g = match(hand); expect(shift(g)).toBeCloseTo(0, 9);
      g.moveStriker(way); g.update(.1); expect(shift(g)).toBeCloseTo(way * SIDE_STEP.speed * .1, 1);
      g.moveStriker(0); const there = shift(g); g.update(.1); expect(shift(g)).toBeCloseTo(there, 9);
      g.moveStriker(way); g.update(.5); expect(shift(g)).toBeCloseTo(way * SIDE_STEP.reach, 6);
    }
  });

  it('stops with the stroke, and the next ball begins at the guard', () => {
    const g = match(); while (!g.getSnapshot().manualBatting!.arrival) g.update(STEP);
    g.moveStriker(1); g.update(.12);
    const press = g.getSnapshot().manualBatting!.arrival!.contact - MANUAL_WIND_UP_MS / 1000;
    g.update(press - g.getSnapshot().time); const there = shift(g); expect(there).toBeGreaterThan(.15);
    expect(g.swingManual('straight', 'straight', 0, press)).toBe(true);
    g.update(.05); expect(shift(g)).toBeCloseTo(there, 6);
    g.moveStriker(0);
    for (let i = 0; i < 900 && g.getSnapshot().phase !== 'ready'; i++) g.update(1 / 30);
    g.start(); expect(shift(g)).toBeCloseTo(0, 9);
  });

  it('takes his pads and his reach with him', () => {
    // The same balls, left alone by a batter on his guard, across his stumps, and away to leg.
    const pads = (way: number) => { let hits = 0; for (let seed = 40; seed < 64; seed++) { const g = match('right', true, seed); g.moveStriker(way); for (let i = 0; i < 400 && !g.getSnapshot().verdict; i++) { g.update(STEP * 2); if (g.getSnapshot().events?.some(e => e.type === 'pad')) { hits++; break; } } } return hits; };
    const guard = pads(0), across = pads(1), away = pads(-1);
    expect(across).toBeGreaterThan(guard); expect(away).toBeLessThanOrEqual(guard);
  });

  it('does not exist for the camera bat or the computer\'s batter', () => {
    const g = match('right', false); g.moveStriker(1); g.update(.3);
    expect(g.getSnapshot().manualBatting).toBeUndefined();
  });

  it('gives more bat for the right place, less for the wrong one, and changes nothing for a batter who stays', () => {
    for (const angle of [-120, -60, 0, 45, 90]) for (const line of [-.2, 0, .2, .5]) expect(footing(angle, line, 0)).toBe(1);
    expect(footing(60, .1, -.3)).toBeGreaterThan(1.05); // made room for the cover drive
    expect(footing(-90, .3, .3)).toBeGreaterThan(1.05); // across, to pull it from off stump
    expect(footing(60, .1, .3)).toBeLessThan(.95); // cramped
    for (let s = -.45; s <= .45; s += .05) { const k = footing(20, .7, s); expect(k).toBeGreaterThanOrEqual(.85); expect(k).toBeLessThanOrEqual(1.1); }
    expect(idealLine(90)).toBeGreaterThan(idealLine(0)); expect(idealLine(0)).toBeGreaterThan(idealLine(-90));
  });

  it('shows the way to a better place once the ball is on its way, on the side of the screen it is', () => {
    const s = (x: number, at: number, more = {}) => ({ stage: 'delivery', manualBatting: { arrival: { contact: 1, last: 1.1, x }, shift: at, ...more } }) as never;
    expect(stepToward(s(.6, 0), 0, 'right')).toBe(1); expect(stepToward(s(.6, .4), 0, 'right')).toBe(0);
    expect(stepToward(s(-.6, 0), 0, 'left')).toBe(-1); expect(stepToward(s(.18, 0), 0, 'right')).toBe(0);
    expect(stepToward(s(.1, 0), 60, 'right')).toBe(-1); // room for the off side
    expect(stepToward(s(1.2, SIDE_STEP.reach), 0, 'right')).toBe(0); // no further to go
    expect(stepToward(s(.6, 0, { timing: {} }), 0, 'right')).toBe(0);
  });

  it('is held on keys, a finger or the right stick', () => {
    const input = new BattingInput(() => {});
    input.keyDown('KeyE', 1); expect(input.move).toBe(1); input.keyDown('KeyQ', 1); expect(input.move).toBe(0); input.keyUp('KeyE'); expect(input.move).toBe(-1); input.clearKeys(); expect(input.move).toBe(0);
    input.setMove(1); expect(input.move).toBe(1); expect(input.lastDevice).toBe('pointer'); input.setMove(0); expect(input.move).toBe(0);
    const pad = { mapping: 'standard' as const, index: 0, axes: [0, 0, -.8, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })) };
    input.pollGamepad(pad, 1); expect(input.move).toBe(-1); expect(input.aim).toEqual({ x: 0, y: 0 });
    input.pollGamepad(pad, 2, false); expect(input.move).toBe(0);
  });

  it('keeps the keys a player chose before moving had its own', () => {
    const { moveLeft: _l, moveRight: _r, ...old } = { ...DEFAULT_BINDINGS, front: 'KeyE' as string }, data = JSON.stringify(old);
    const kept = new BattingInput(() => {}, { getItem: k => k === BINDINGS_KEY ? data : null, setItem: () => {} }).keyboardBindings;
    expect(kept.front).toBe('KeyE'); expect(kept.moveLeft).toBe('KeyQ'); expect(kept.moveRight).not.toBe('KeyE');
    expect(new Set(Object.values(kept)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
  });
});

describe('his feet as he moves across', () => {
  it('step one after the other, the back foot first, and stand between steps', () => {
    expect(sideFoot(true, SIDE_STRIDE * .25).up).toBeGreaterThan(.5); expect(sideFoot(false, SIDE_STRIDE * .25)).toEqual({ at: 0, up: 0 });
    expect(sideFoot(false, SIDE_STRIDE * .75).up).toBeGreaterThan(.5); expect(sideFoot(true, SIDE_STRIDE * .75)).toEqual({ at: SIDE_STRIDE, up: 0 });
    for (const back of [true, false]) { let was = sideFoot(back, -.45).at; for (let x = -.45; x <= .45; x += .001) { const { at } = sideFoot(back, x); expect(at).toBeGreaterThanOrEqual(was - 1e-9); expect(Math.abs(at - x)).toBeLessThan(SIDE_STRIDE * .76); was = at; } }
  });

  it('come to rest under him when he stops in mid-step', () => {
    const side = new SideStep(), pinned: THREE.Vector3[] = [];
    const leg = (z: number) => ({ foot: { getWorldPosition: (v: THREE.Vector3) => v.set(0, .1, z) }, lock: { pin: (v: THREE.Vector3) => { pinned.push(v.clone()); } } }) as never;
    const legs = [leg(9.2), leg(9.8)]; let x = 0;
    side.apply(legs, 0, 1 / 60); expect(pinned).toHaveLength(0); expect(side.moving).toBe(false);
    for (let i = 0; i < 12; i++) side.apply(legs, x += 1.35 / 60, 1 / 60);
    expect(side.moving).toBe(true); expect(Math.max(...pinned.map(v => v.y))).toBeGreaterThan(.13);
    for (let i = 0; i < 20; i++) side.apply(legs, x, 1 / 60);
    expect(side.moving).toBe(false);
  });
});
