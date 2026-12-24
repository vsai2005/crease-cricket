/**
 * After a wicket the fielding side comes together, as on television: the bowler (or the man who took a deep catch) runs
 * with his arms out, the keeper and the men nearby run to him, hands meet over their heads and they close in.
 * Drawing only. The simulation's fielders walk to their next places meanwhile; these men are drawn here instead and jog
 * back to where the simulation has them before the next ball.
 * How players do it: https://www.espncricinfo.com/story/then-and-now-613112
 */
import type { FielderView } from '../../../../packages/cricket';
import { insideRope } from '../../../../packages/cricket/config';
import { cycleLength } from './gait';

/** How long the picture stays with them before the replay, and before the bowler walks back. */
export const PARTY_SECONDS = 3.6;
/** Everybody within this distance joins in, the closest first. */
const NEAR = 30, COMPANY = 6;
const RUN = 5.6, HOME_RUN = 5.8, PUSH = 9;

/** The camera of the celebration, `t` seconds in: in front of the man who took it as he runs (`from` where he was, `to` where they meet),
 * a little to the side, then slowly round the group. */
export function partyCamera(from: { x: number; z: number }, to: { x: number; z: number }, side: number, t: number): { x: number; z: number } {
  let x = to.x - from.x, z = to.z - from.z; const l = Math.hypot(x, z); if (l < .5) { x = 0; z = 1; } else { x /= l; z /= l; }
  const a = (.5 + t * .11) * side, c = Math.cos(a), n = Math.sin(a);
  return { x: to.x + (x * c + z * n) * 7.6, z: to.z + (z * c - x * n) * 7.6 };
}

export type Mood = 'star' | 'mate' | 'far';
interface Man { x: number; z: number; vx: number; vz: number; facing: number; mood: Mood; wait: number; slot: { x: number; z: number }; there: number }

export class WicketParty {
  active = false;
  clock = 0;
  /** Where they meet. */
  centre: { x: number; z: number } | null = null;
  private readonly men = new Map<number, Man>();
  private readonly shown = new Map<number, FielderView>();

  /** `star`: who took the wicket. `lying`: seconds a man still needs to get up from a dive. `holds`: how long
   * he stands with it before he runs. */
  start(fielders: readonly FielderView[], star: number, side: 1 | -1, lying: (id: number) => number = () => 0, holds = .12): void {
    this.men.clear(); this.shown.clear(); this.clock = 0;
    const hero = fielders.find(f => f.id === star), bowler = fielders.find(f => f.role === 'bowler'), keeper = fielders.find(f => f.role === 'keeper');
    if (!hero || !bowler) { this.active = false; this.centre = null; return; }
    this.active = true;
    const deep = hero !== bowler && Math.hypot(hero.x - bowler.x, hero.z - bowler.z) > 14 && hero !== keeper;
    const other = deep ? bowler : keeper ?? bowler, d = Math.hypot(other.x - hero.x, other.z - hero.z) || 1;
    // The man who did it covers up to nine metres; off the pitch, so nobody runs through the stumps.
    const go = Math.min(9, d * .42), c = { x: hero.x + (other.x - hero.x) / d * go, z: hero.z + (other.z - hero.z) / d * go };
    if (!deep) c.x = side * 3.4;
    this.centre = c;
    // Whoever would come past the camera so close that he fills the picture stays where he is.
    const lens = [0, 1.8, 3.6].map(t => partyCamera(hero, c, side, t));
    const blocks = (f: FielderView) => { const x = f.x - c.x, z = f.z - c.z, d = Math.hypot(x, z) || 1; return lens.some(p => { const px = p.x - c.x, pz = p.z - c.z, along = (px * x + pz * z) / d; return along > 0 && along < d + 1 && Math.abs(px * z - pz * x) / d < 1.7; }); };
    const near = fielders.filter(f => f !== hero && (f === keeper || f === bowler || !blocks(f))).map(f => ({ f, d: Math.hypot(f.x - c.x, f.z - c.z) }))
      .sort((a, b) => a.d - b.d).filter((m, i) => m.d < NEAR && (i < COMPANY || m.f === keeper) || m.f === bowler);
    // Each comes in from his own side; the places round the man in the middle are at least a shoulder's width apart.
    const ring = near.map(m => ({ ...m, a: Math.atan2(m.f.x - c.x, m.f.z - c.z) })).sort((p, q) => p.a - q.a), gap = 2 * Math.PI / Math.max(1, ring.length);
    const share = Math.min(gap, 1.02), mean = ring.reduce((s, m, i) => s + m.a - i * share, 0) / Math.max(1, ring.length);
    const place = (id: number, f: FielderView, mood: Mood, wait: number, slot: { x: number; z: number }) =>
      this.men.set(id, { x: f.x, z: f.z, vx: f.vx, vz: f.vz, facing: f.facing, mood, wait: wait + lying(id), slot, there: 0 });
    place(hero.id, hero, 'star', holds, c);
    ring.forEach((m, i) => { const a = mean + i * share; place(m.f.id, m.f, 'mate', .22 + .05 * (i * 5 % 4), { x: c.x + Math.sin(a) * 1.02, z: c.z + Math.cos(a) * 1.02 }); });
  }

  /** They break up; each jogs back to where the simulation has him. */
  end(): void { this.active = false; }
  /** Nobody is drawn away from his place any more (a cut in the picture, or a new ball). */
  clear(): void { this.active = false; this.centre = null; this.men.clear(); this.shown.clear(); }
  drop(id: number): void { this.men.delete(id); this.shown.delete(id); }
  has(id: number): boolean { return this.men.has(id); }
  get size(): number { return this.men.size; }
  mood(id: number): Mood { return this.men.get(id)?.mood ?? 'far'; }
  /** Seconds since he arrived at the group; 0 on the way. */
  arrived(id: number): number { return this.men.get(id)?.there ?? 0; }

  step(dt: number, fielders: readonly FielderView[]): void {
    if (!this.men.size) return;
    this.clock += dt;
    for (const f of fielders) {
      const m = this.men.get(f.id); if (!m) continue;
      const to = this.active ? m.slot : f, dx = to.x - m.x, dz = to.z - m.z, d = Math.hypot(dx, dz);
      if (!this.active && d < .12) { this.men.delete(f.id); this.shown.delete(f.id); continue; }
      const waiting = this.active && this.clock < m.wait;
      // He slows down over the last step instead of stopping dead.
      const want = waiting ? 0 : Math.min(this.active ? RUN : HOME_RUN, d * 3.2 + (this.active ? 0 : .5)), step = PUSH * dt;
      const ax = (d > 1e-4 ? dx / d * want : 0) - m.vx, az = (d > 1e-4 ? dz / d * want : 0) - m.vz, a = Math.hypot(ax, az), k = a > step ? step / a : 1;
      m.vx += ax * k; m.vz += az * k;
      m.x += m.vx * dt; m.z += m.vz * dt;
      // Whoever took it at full speed runs on a few steps, but not over the rope: that would have been six.
      if (waiting) insideRope(m, .9);
      if (this.active && !waiting && d < .3) m.there += dt;
      const c = this.centre!;
      m.facing = d > .5 && !waiting ? Math.atan2(m.vx, m.vz)
        : m.mood === 'star' && this.active ? m.facing : this.active ? Math.atan2(c.x - m.x, c.z - m.z) : f.facing;
      const v = this.shown.get(f.id) ?? { ...f };
      Object.assign(v, f, { x: m.x, z: m.z, vx: m.vx, vz: m.vz, facing: m.facing, state: 'return', hasBall: false });
      this.shown.set(f.id, v);
    }
  }

  /** The man as he is to be drawn. */
  view(f: FielderView): FielderView { return this.shown.get(f.id) ?? f; }
}

/** Where the bowler's-end umpire stands, and where he goes once the ball is hit: out to the side it went, level with the
 * crease, so that he sees the ball, the throw and the line (https://sites.google.com/site/eastridingumpiresandscorers/laws-of-the-game/the-umpires/umpires-positioning). */
export class UmpireWalk {
  x: number; z: number; yaw = 0; speed = 0; cycles = 0;
  private side = 0;
  constructor(private readonly homeX: number, private readonly homeZ: number, private readonly creaseZ: number) { this.x = homeX; this.z = homeZ; }
  step(dt: number, s: { phase: string; stage?: string; events?: readonly { type: string; t: number }[]; time: number; ball: { x: number; z: number } }, cut = false): void {
    const hit = s.stage === 'in-play' || s.stage === 'dead' ? s.events?.find(e => e.type === 'bat') : undefined;
    if (hit && s.time - hit.t > .3) { if (!this.side) this.side = Math.abs(s.ball.x) > .4 ? Math.sign(s.ball.x) : -1; }
    const away = this.side !== 0 && s.phase !== 'ready' && s.phase !== 'complete' && s.stage !== 'runup' && s.stage !== 'delivery';
    if (!away) this.side = 0;
    const tx = away ? this.side * 4.4 : this.homeX, tz = away ? this.creaseZ - .3 : this.homeZ;
    // A long wait between two drawn pictures (another screen), or the start or end of a replay: he is where he should be.
    if (cut || dt > .5 || s.stage === 'delivery') { this.x = tx; this.z = tz; }
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz), want = d < .03 || s.phase === 'result' ? 0 : Math.min(away ? 3.1 : 1.7, d * 3 + .15);
    this.speed += Math.max(-6 * dt, Math.min(6 * dt, want - this.speed)); if (d < .03) this.speed = 0;
    const go = Math.min(d, this.speed * dt);
    if (d > 1e-4) { this.x += dx / d * go; this.z += dz / d * go; }
    this.cycles += go / cycleLength(this.speed);
    // He runs out with his chest to the pitch and never turns his back on the ball.
    // There: square to the crease and the runners. His head follows the ball.
    const watch = Math.abs(this.x - this.homeX) > .3 ? Math.atan2(-this.x, (away && s.phase !== 'result' ? this.creaseZ + 3.5 : 9) - this.z) : 0;
    const travel = Math.atan2(dx, dz), face = this.speed > .5 ? travel + wrap(watch - travel) * .45 : watch;
    const turn = wrap(face - this.yaw), most = 5 * dt;
    this.yaw = wrap(this.yaw + Math.max(-most, Math.min(most, turn)));
  }
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
