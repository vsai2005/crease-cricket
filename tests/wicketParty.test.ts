import { describe, expect, it } from 'vitest';
import { UmpireWalk, WicketParty } from '../apps/web/src/render/wicketParty';
import { CameraDirector } from '../apps/web/src/cameraDirector';
import { CricketGame, type FielderView } from '../packages/cricket';

const field = (): FielderView[] => { const g = new CricketGame({ seed: 5, difficulty: 'club' }); g.start(); g.update(1 / 60); return g.getSnapshot().fielders!; };
const DT = 1 / 60;

describe('the celebration after a wicket', () => {
  it('brings the bowler, the keeper and the men nearby together without anybody jumping or standing in another', () => {
    const fs = field(), p = new WicketParty(), bowler = fs.find(f => f.role === 'bowler')!, keeper = fs.find(f => f.role === 'keeper')!;
    p.start(fs, bowler.id, 1);
    expect(p.has(bowler.id) && p.has(keeper.id)).toBe(true);
    expect(p.size).toBeGreaterThanOrEqual(4); expect(p.size).toBeLessThanOrEqual(8);
    const was = new Map(fs.map(f => [f.id, { x: f.x, z: f.z }]));
    for (let t = 0; t < 3.6; t += DT) {
      p.step(DT, fs);
      for (const f of fs) { const v = p.view(f), w = was.get(f.id)!; expect(Math.hypot(v.x - w.x, v.z - w.z)).toBeLessThan(6 * DT + 1e-6); was.set(f.id, { x: v.x, z: v.z }); }
    }
    const star = p.view(bowler), there = fs.filter(f => p.has(f.id) && f !== bowler).map(f => p.view(f)).filter(v => Math.hypot(v.x - star.x, v.z - star.z) < 1.5);
    expect(there.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < there.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(there[i].x - there[j].x, there[i].z - there[j].z)).toBeGreaterThan(.5);
    // Then everybody goes back to where the simulation has him.
    p.end(); for (let t = 0; t < 9; t += DT) p.step(DT, fs);
    expect(p.size).toBe(0); expect(p.view(keeper)).toBe(keeper);
  });
  it('goes to the man who took a catch in the deep', () => {
    const fs = field(), p = new WicketParty(), bowler = fs.find(f => f.role === 'bowler')!;
    const deep = fs.filter(f => f.role === 'fielder').sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
    p.start(fs, deep.id, 1);
    expect(p.mood(deep.id)).toBe('star'); expect(p.has(bowler.id)).toBe(true);
    expect(Math.hypot(p.centre!.x - deep.x, p.centre!.z - deep.z)).toBeLessThanOrEqual(9.01);
  });
  it('lets the man who caught it draw the ball in before he runs', () => {
    const fs = field(), deep = fs.filter(f => f.role === 'fielder')[4], run = (holds?: number) => { const p = new WicketParty(); p.start(fs, deep.id, 1, undefined, holds); for (let t = 0; t < .5; t += DT) p.step(DT, fs); const v = p.view(deep); return Math.hypot(v.x - deep.x, v.z - deep.z); };
    expect(run(.54)).toBeLessThan(.01); expect(run()).toBeGreaterThan(.4);
  });
  it('has its own camera, and gives the picture back', () => {
    const g = new CricketGame({ seed: 5, difficulty: 'club' }), d = new CameraDirector(), s = { ...g.getSnapshot(), phase: 'result' as const, stage: 'result' as const };
    const view = { lobby: false, hand: 'right' as const, aspect: 2, replay: false };
    d.update(s, DT, view);
    d.party = { at: { x: 0, z: -6 }, to: { x: 3.4, z: 1 } }; d.update(s, DT, view);
    expect(d.state).toBe('huddle');
    d.party = null; d.update(s, DT, view);
    expect(d.state).not.toBe('huddle');
  });
});

describe("the bowler's-end umpire", () => {
  const ball = { x: 12, z: -4 };
  it('goes out to the side of the ball once it is hit, level with the crease, and is back for the next ball', () => {
    const u = new UmpireWalk(-.45, -12.24, -8.84), hit = { phase: 'flight', stage: 'in-play', events: [{ type: 'bat', t: 1 }], ball };
    let most = 0, x = u.x, z = u.z;
    for (let t = 1; t < 5; t += DT) { u.step(DT, { ...hit, time: t }); most = Math.max(most, Math.hypot(u.x - x, u.z - z) / DT); x = u.x; z = u.z; }
    expect(u.x).toBeCloseTo(4.4, 1); expect(u.z).toBeCloseTo(-9.14, 1); expect(most).toBeLessThan(3.3);
    expect(Math.abs(Math.atan2(Math.sin(u.yaw + Math.PI / 2), Math.cos(u.yaw + Math.PI / 2)))).toBeLessThan(1); // facing the wicket
    for (let t = 0; t < 6; t += DT) u.step(DT, { phase: 'ready', time: 5 + t, ball });
    expect(Math.hypot(u.x + .45, u.z + 12.24)).toBeLessThan(.05); expect(u.yaw).toBeCloseTo(0, 1);
  });
  it('stands still when the ball is not hit', () => {
    const u = new UmpireWalk(-.45, -12.24, -8.84);
    for (let t = 0; t < 3; t += DT) u.step(DT, { phase: 'bowling', stage: 'in-play', events: [], time: t, ball });
    expect(u.x).toBe(-.45); expect(u.speed).toBe(0);
  });
});
