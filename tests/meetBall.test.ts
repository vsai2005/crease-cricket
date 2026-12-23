import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { across, ACROSS, CONTACT, drawBall, type DrawnStroke, hits, meetsAt, meetsWhere, noReach, reachFor, strokeProgress, watches } from '../apps/web/src/render/meetBall';
import { CricketGame, SHOTS } from '../packages/cricket';

const stroke = (over: Partial<DrawnStroke> = {}, meet: Partial<DrawnStroke['meet']> = {}): DrawnStroke => ({ input: 4, impact: 4.09, quality: 'perfect', clip: 'straight', ...over, meet: { x: .2, y: .5, z: 8.4, vx: .1, vy: -1, vz: 25, reach: true, advance: 0, ...meet } });

describe('bat and ball meet in the picture', () => {
  it('a little after the match has it, further back for a back-foot stroke, and at once for a ball hit late', () => {
    expect(meetsAt(stroke()) - 4.09).toBeCloseTo(.35 / 25, 4); expect(meetsAt(stroke({ clip: 'pull' }))).toBeGreaterThan(meetsAt(stroke()));
    expect(meetsAt(stroke({}, { z: 9.2 }))).toBe(4.09); expect(meetsWhere(stroke(), 1, new Vector3()).z).toBeCloseTo(8.75, 3);
    // Down the pitch to a spinner: that much sooner, for him and for the ball.
    expect(meetsWhere(stroke({}, { z: 7, advance: 1.4 }), 1, new Vector3()).z).toBeCloseTo(7.35, 3);
  });
  it('a ball he misses goes past the bat, on the off side of a right-hander and of a left-hander', () => {
    const s = stroke({ quality: 'miss' }); expect(hits(s)).toBe(false); expect(hits(stroke({}, { reach: false }))).toBe(false);
    expect(meetsWhere(s, 1, new Vector3()).x).toBeLessThan(.1); expect(meetsWhere(s, -1, new Vector3()).x).toBeGreaterThan(.3);
  });
  it('the bat comes down to the ball, goes through, is held up while he watches, and never goes back', () => {
    const s = stroke(); let last = 0; expect(strokeProgress(s, 4)).toBe(0); expect(strokeProgress(s, meetsAt(s))).toBeCloseTo(CONTACT);
    for (let t = 4; t < meetsAt(s) + 1; t += .01) { const p = strokeProgress(s, t); expect(p).toBeGreaterThanOrEqual(last); expect(p).toBeLessThanOrEqual(1); last = p; }
    expect(last).toBe(1); expect(watches(s, 4.6)).toBe(false); expect(strokeProgress(s, 6)).toBe(0); expect(watches(s, 6)).toBe(true); expect(watches(null, 6)).toBe(false);
  });
  it('his feet take him to the line of the ball in time, no further than a batter moves, and not for a ball at his legs', () => {
    const a = { contact: 4, last: 4.1, x: .3 }; expect(across(a, 1, -.65, 3.5)).toBe(0); expect(across(a, 1, -.65, 3.95)).toBe(ACROSS);
    expect(across({ ...a, x: -.6 }, 1, -.65, 4)).toBe(0); expect(across({ ...a, x: -.3 }, -1, -.65, 4)).toBe(ACROSS); expect(across(null, 1, -.65, 4)).toBe(0);
    let last = 0; for (let t = 3.5; t < 4.2; t += 1 / 60) { const d = across(a, 1, -.65, t); expect((d - last) * 60).toBeLessThan(2.5); last = d; }
  });
  it('body and arms share the way to the ball, the mirror picture for a left-hander, and let go of it afterwards', () => {
    const s = stroke({}, { x: .5 }), at = meetsAt(s), r = reachFor(s, 1, { x: -.15, y: 0, z: 9.5 }, at, noReach()), off = r.off, arms = r.arms.clone();
    expect(r.weight).toBe(1); expect(r.exact).toBe(1); expect(off).toBeGreaterThan(.2); expect(r.arms.x).toBeLessThan(0); // to his right
    const l = reachFor(stroke({}, { x: -.5, vx: -.1 }), -1, { x: .15, y: 0, z: 9.5 }, at, noReach()); expect(l.off).toBeCloseTo(off); expect(l.arms.distanceTo(arms)).toBeLessThan(1e-6);
    expect(reachFor(s, 1, { x: -.15, y: 0, z: 9.5 }, at + .5, noReach()).weight).toBe(0); expect(reachFor(s, 1, { x: -.15, y: 0, z: 9.5 }, 4, noReach()).weight).toBe(0);
  });
  it('the ball goes on to the bat, off it, and is where the match has it soon after, never through the ground', () => {
    const s = stroke(), v = { x: 2, y: 3, z: -30 }, was = new Vector3(), ball = new Vector3(), step = 1 / 240; let far = 0;
    const truth = (t: number) => t < s.impact ? { x: .2 + .1 * (t - s.impact), y: .5 - (t - s.impact), z: 8.4 + 25 * (t - s.impact) } : { x: .2 + 2 * (t - s.impact), y: .5 + 3 * (t - s.impact), z: 8.4 - 30 * (t - s.impact) };
    for (let t = 4; t < 5; t += step) { const now = truth(t); ball.set(now.x, now.y, now.z); drawBall(s, t >= s.impact ? v : null, 1, t, now, ball); if (t > 4) far = Math.max(far, ball.distanceTo(was) / step); was.copy(ball); expect(ball.y).toBeGreaterThan(.03); if (t > 4.5) expect(ball.distanceTo(new Vector3(now.x, now.y, now.z))).toBeLessThan(.01); }
    expect(far).toBeLessThan(75); // twice its speed for a moment, no jump
    ball.set(1, 1, 1); drawBall(stroke({ quality: 'miss' }), v, 1, 4.2, ball, ball); expect(ball.toArray()).toEqual([1, 1, 1]);
  });
});

it('the match says beforehand where they will meet, and that is where they do', () => {
  let met = 0;
  for (let seed = 1; seed < 13; seed++) {
    const g = new CricketGame({ seed, difficulty: 'club', batControl: 'classic', manualBatting: { inputOffsetMs: 0 } }), clip = SHOTS[seed % 6]; g.start(); let done = false, said: DrawnStroke | null = null;
    for (let i = 0; i < 900; i++) { g.update(1 / 120); const s = g.getSnapshot(), c = s.manualBatting?.arrival?.contact; if (c && !done && s.time >= c - .1) done = g.swingManual(clip, clip, 0, c - .09, 1); const e = s.events?.find(x => x.type === 'bat'); if (!e && s.stroke) said = s.stroke; if (e && said) { met++; expect(Math.hypot(e.x! - said.meet.x, e.y! - said.meet.y, e.z! - said.meet.z)).toBeLessThan(.002); expect(said.meet.vz).toBeGreaterThan(5); break; } }
  }
  expect(met).toBeGreaterThan(7);
});
