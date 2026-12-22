/**
 * Reads a batting stroke out of the way a phone, held like a bat, is swung. No camera takes part: the bat's direction and
 * how fast it turns are all there is (protocol.ts PhoneBatModel). Game frame: x right, y up, the bowler at -z.
 *
 * The stroke is decided a moment into the swing, before the bat gets to where it would meet the ball, so that the batter on
 * the screen can still meet it with him. Lifting the bat back is not a stroke, whatever its speed.
 */
import type { Vec3 } from './protocol';

export interface PhoneStroke {
  /** When the swing began and when the bat would meet the ball (phone clock, ms). */
  startTime: number;
  contactTime: number;
  /** Where the bat is going at contact: 0 = straight at the bowler, + = right of him on the screen, - = left (deg). */
  angleDeg: number;
  /** A push at the ball rather than a swing. */
  soft: boolean;
  /** How fast the bat was turning when the stroke was decided (deg/s). */
  dps: number;
}

/** Turning faster than this (deg/s) is a movement, and faster than that a swing. */
export const MOVE_DPS = 220, SWING_DPS = 380;
/** The stroke is decided this long into the swing, and the bat meets the ball this long into it (ms). */
export const DECIDE_MS = 60, CONTACT_MS = 110;
/** After a stroke the follow-through is not another one (ms). */
const FOLLOW_THROUGH_MS = 500;
/** The speed is measured over this long (ms). */
const SPAN_MS = 28;

const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

export class StrokeReader {
  private recent: { ts: number; dir: Vec3 }[] = [];
  private start: number | null = null;
  private softTold = false;
  private quietUntil = -Infinity;

  /** One reading of the bat (unit direction, grip to toe). A stroke once it is decided, otherwise null. */
  push(ts: number, dir: Vec3): PhoneStroke | null {
    const last = this.recent.at(-1);
    if (last && ts <= last.ts) return null;
    if (last && ts - last.ts > 120) this.reset(); // a gap: whatever was going on is over
    this.recent.push({ ts, dir });
    while (this.recent.length > 2 && ts - this.recent[1].ts >= SPAN_MS) this.recent.shift();
    const from = this.recent[0], dt = (ts - from.ts) / 1000;
    if (dt < SPAN_MS / 2000) return null;
    const axis = cross(from.dir, dir), sin = Math.hypot(axis.x, axis.y, axis.z), turned = Math.atan2(sin, dot(from.dir, dir));
    const dps = turned / dt * 180 / Math.PI;
    if (dps < MOVE_DPS || sin < 1e-6) { this.start = null; this.softTold = false; return null; }
    // Where the toe of the bat will be going when it meets the ball, if it keeps turning about the same axis.
    const u = { x: axis.x / sin, y: axis.y / sin, z: axis.z / sin }, began = this.start ?? ts;
    const ahead = Math.min(Math.PI / 3, turned / dt * Math.max(0, began + CONTACT_MS - ts) / 1000);
    const v = cross(u, dir), w = cross(u, v), c = Math.cos(ahead), s = Math.sin(ahead);
    const going = { x: v.x * c + w.x * s, y: v.y * c + w.y * s, z: v.z * c + w.z * s };
    // A straight bat turns toward the bowler (about +x, seen from behind the batter). The other way is lifting it back, and
    // past the shoulder the stroke is over: nothing is played in either.
    if ((u.x < -0.3 && Math.abs(u.y) < 0.85) || (going.z > 0.35 && Math.abs(going.x) < 0.8)) { this.start = null; this.softTold = false; return null; }
    this.start ??= ts;
    if (ts < this.quietUntil || ts - this.start < DECIDE_MS) return null;
    const soft = dps < SWING_DPS;
    if (soft && this.softTold) return null;
    if (soft) this.softTold = true; else this.quietUntil = ts + FOLLOW_THROUGH_MS;
    return { startTime: this.start, contactTime: this.start + CONTACT_MS, angleDeg: Math.atan2(going.x, -going.z) * 180 / Math.PI, soft, dps };
  }

  reset(): void { this.recent = []; this.start = null; this.softTold = false; this.quietUntil = -Infinity; }
}
