/**
 * The moment of a stroke, told as early as a camera can tell it.
 *
 * SwingIntent (swing.ts) names a swing after it has ended, and it gives up on one that lasts over 1.3 s from the first
 * movement of the backlift. With a real person's full swing that was 1.0-1.4 s after the bat had met the ball, or never.
 * The batter in the game only needs the strike itself, so this looks for nothing else: the hands come down (or straight
 * across the body) fast. It reports at the bottom of that movement, where a bat meets a ball, without waiting for the
 * follow-through. Hands going up are a backlift, never a stroke.
 *
 * Distances are torso lengths from the middle of the shoulders (x + = off side, y + = up), as in BatPose.grip. Depth is
 * not used: it is the least reliable number a single camera gives.
 */
import type { BatPose, Vec3 } from './index.ts';

export interface Strike {
  /** When the bat would meet the ball: the bottom of the swing (capture clock, ms). */
  time: number;
  /** 0 = straight back past the bowler, + = off side, - = leg side. */
  angleDeg: number;
  /** Fastest hand speed on the way down (torso lengths/s). */
  speed: number;
  /** The hands were above the shoulders before a hard swing: the ball goes in the air. */
  high: boolean;
  /** Lowered gently: a defensive bat. */
  soft: boolean;
}

/** What the hands are doing: nothing, lifted or moving (a stroke may come), or coming down now. */
export type StrikeStage = 'still' | 'up' | 'down';

export const STRIKE = {
  /** How far back the start of the movement is looked for (ms). */
  look: 450,
  /** Down: this far, at this mean speed. */
  drop: .5, dropSpeed: 2.6,
  /** Across the body to the leg side / to the off side (a backlift starts low toward the off side, so more is asked). */
  leg: .6, off: 1, acrossSpeed: 2.4,
  /** A gentle version of the same: a defensive bat. */
  softDrop: .35, softSpeed: 1.1,
  /** One more look at the hands after the movement is recognised, for its direction (ms). */
  settle: 60,
  /** No second stroke within this time of the first (ms). */
  rest: 700,
  /** Hands this far above their usual place are lifted. */
  lifted: .35,
  high: .1, hard: 5.5,
} as const;

type P = { t: number; x: number; y: number };
const USUAL_Y = -1.15;

export class StrikeSense {
  private ring: P[] = [];
  private found: { from: P; at: number; across: boolean } | null = null;
  private restUntil = -Infinity;
  private stageNow: StrikeStage = 'still';
  /** 0.6 (big swings only) to 1.8 (small swings count). */
  sensitivity = 1;

  get stage(): StrikeStage { return this.stageNow; }
  reset(): void { this.ring = []; this.found = null; this.stageNow = 'still'; }
  forget(): void { this.reset(); this.restUntil = -Infinity; }

  /** Feed every bat pose in order. `usual`: where this player's hands rest (AutoCalibration.neutral). */
  push(pose: BatPose, usual?: Vec3 | null): Strike | null {
    const now: P = { t: pose.timestamp, x: pose.grip.x, y: pose.grip.y }, last = this.ring.at(-1);
    if (!pose.trusted) { this.reset(); return null; }
    if (last && now.t <= last.t) return null;
    if (last && now.t - last.t > 400) this.reset();
    this.ring.push(now);
    while (now.t - this.ring[0].t > STRIKE.look + 250) this.ring.shift();
    const restY = usual?.y ?? USUAL_Y;
    this.stageNow = this.found ? 'down' : now.y > restY + STRIKE.lifted ? 'up' : 'still';
    if (now.t < this.restUntil) { this.found = null; return null; }
    if (!this.found) {
      const k = Math.min(1.8, Math.max(.6, this.sensitivity)), from = this.start(now, k, restY);
      if (!from) return this.gentle(now, restY);
      this.found = { ...from, at: now.t }; this.stageNow = 'down';
    }
    const { from, at, across } = this.found, before = this.ring.at(-2) ?? from, vy = (now.y - before.y) / Math.max(1, now.t - before.t);
    // The bottom is reached, or one more look has been had.
    const done = now.t - at >= STRIKE.settle || (across ? Math.abs(now.x - from.x) > 1.1 : now.y < restY + .2 || vy > -.001);
    return done ? this.report(now, from, across, restY) : null;
  }

  /** Lifted in two pictures in a row: hands that the camera misplaced in one are no backlift. */
  private lifted(i: number, restY: number): boolean { return i > 0 && this.ring[i].y > restY + .15 && this.ring[i - 1].y > restY + .15; }

  /** The start of a movement fast and long enough to be a stroke, if one leads up to now. */
  private start(now: P, k: number, restY: number): { from: P; across: boolean } | null {
    let top: P | null = null, side: P | null = null;
    for (const [i, p] of this.ring.entries()) {
      const dt = now.t - p.t;
      if (dt > STRIKE.look || dt <= 0) continue;
      const drop = p.y - now.y, dx = now.x - p.x, s = dt / 1000;
      if (drop * k >= STRIKE.drop && drop / s * k >= STRIKE.dropSpeed && this.lifted(i, restY) && (!top || p.y >= top.y)) top = p;
      if (Math.abs(dx) * k >= (dx < 0 ? STRIKE.leg : STRIKE.off) && Math.abs(dx) / s * k >= STRIKE.acrossSpeed && Math.abs(drop) <= Math.abs(dx) * (dx < 0 ? .6 : .35)) side = p; // the latest: a backlift before it does not count
    }
    return top ? { from: top, across: false } : side ? { from: side, across: true } : null;
  }

  /** Hands lowered gently to the bat's place and held there. */
  private gentle(now: P, restY: number): Strike | null {
    if (now.y > restY + .3 || this.ring.length < 3) return null;
    const held = this.ring.filter(p => now.t - p.t <= 90), still = held.length > 1 && held.every(p => Math.hypot(p.x - now.x, p.y - now.y) < .1);
    if (!still) return null;
    let from: P | null = null;
    for (const [i, p] of this.ring.entries()) if (this.lifted(i, restY) && p.y - now.y >= STRIKE.softDrop && (!from || p.y >= from.y)) from = p;
    if (!from || (from.y - now.y) / (held[0].t - from.t) * 1000 < STRIKE.softSpeed) return null;
    this.restUntil = now.t + STRIKE.rest;
    return { time: held[0].t, angleDeg: 0, speed: STRIKE.softSpeed, high: false, soft: true };
  }

  private report(now: P, from: P, across: boolean, restY: number): Strike {
    const way = this.ring.filter(p => p.t >= from.t);
    let speed = 0, fastest = now.t, low = way[0];
    for (let i = 1; i < way.length; i++) {
      const a = way[i - 1], b = way[i], v = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(20, b.t - a.t) * 1000;
      if (v > speed) { speed = v; fastest = (a.t + b.t) / 2; }
      if (b.y < low.y) low = b;
    }
    // Still on the way down at the last look: the bottom is as far ahead as the hands are above their usual place.
    const before = way.at(-2) ?? from, vy = (now.y - before.y) / Math.max(1, now.t - before.t);
    const ahead = low === now && vy < -.0015 ? Math.min(110, Math.max(0, (now.y - (restY + .1)) / -vy)) : 0;
    const dx = now.x - from.x, drop = across ? .2 : Math.max(.35, from.y - low.y);
    this.found = null; this.restUntil = now.t + STRIKE.rest; this.stageNow = 'still';
    return {
      time: across ? fastest : low.t + ahead, angleDeg: Math.max(-110, Math.min(80, Math.atan2(dx, drop) * 180 / Math.PI * 1.25)),
      speed, high: from.y > STRIKE.high && speed >= STRIKE.hard, soft: false,
    };
  }
}
