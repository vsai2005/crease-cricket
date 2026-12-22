/**
 * Motion SDK V4: the drawn bat, built on the one authoritative bat trajectory.
 *
 * Authoritative (MEASURED) trajectory: the camera bat samples the physics receives, swept between consecutive samples
 * exactly as the collision does (grip linear, blade slerped: livebat.ts `batAt`). Only this trajectory ever touches the
 * ball, so nothing drawn here can create a hit.
 *
 * Drawing: the playout clock runs in real time from the newest capture (no added delay). Up to the newest sample the
 * bat is the measured trajectory; beyond it, for at most one pose interval, the bat continues with its last measured
 * velocity, damped (25 ms time constant) - this part is INFERRED and flagged (`inferredMs`). When the next measurement
 * arrives the drawn bat does not snap: the difference is blended out over ~60 ms.
 *
 * Measured on real-inference swing recordings (30 Hz render, poses ~118 ms old), against the Sim V3 playout (one pose
 * interval behind the newest sample, no prediction): visual delay ~210-218 -> ~118 ms; render frames with no bat
 * motion 4-15 % -> 0-1 %; p95 per-frame jump 34-38 -> 38-41 cm; error vs the real-time bat unchanged (median 22-36 cm).
 * Without prediction, zero delay meant 66-73 % still frames (the bat stepped at the pose rate).
 *
 * Sim V3.2 sweep (3 real-inference recordings, ~10 poses/s, 118 ms latency, error of the drawn tip vs the bat at the
 * same real time = the collision bat at that instant): this setting, moving-bat median 28 / 30 / 50 cm. Leading toward
 * real time does not help: +60-118 ms with 50-80 ms damping 30-51 cm; undamped linear or rotational (swing-arc)
 * extrapolation to real time 39-56 cm, with p95 frame jumps doubling (27-47 cm). At this pose rate the swing changes
 * direction between samples, so the remaining error is set by pose latency and rate, not by the playout.
 */
import { batAt, BAT_GEOMETRY, type BatSample } from './livebat';
import type { Point } from './physics';

export interface PlayoutSample { t: number; grip: Point; tip: Point; /** How far (ms) beyond the newest measurement the
 * drawn bat is (0 = measured trajectory; > 0 = inferred). The correction blend after a new measurement is also counted
 * as inferred while its offset exceeds 5 mm. */ inferredMs: number }

const dot = (a:Point,b:Point) => a.x*b.x+a.y*b.y+a.z*b.z;
const cross = (a:Point,b:Point) => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
function unit(v:Point):Point {
  const n=Math.hypot(v.x,v.y,v.z);
  return n>1e-9 ? {x:v.x/n,y:v.y/n,z:v.z/n} : {x:0,y:-1,z:0};
}
const direction = ({grip:g,tip:t}:{grip:Point;tip:Point}) => unit({x:t.x-g.x,y:t.y-g.y,z:t.z-g.z});

export class BatPlayout {
  private hist: BatSample[] = [];
  private intervals: number[] = [];
  private clock: number | null = null;
  private lastRender = -Infinity;
  private lastArrival = -Infinity;
  /** Bounded inferred extension beyond the newest sample (ms): the median recent pose interval, bounded. */
  predictMs = 90;
  static readonly MIN_PREDICT = 40;
  static readonly MAX_PREDICT = 160;
  /** Damping time constant of the inferred extension (ms) and the correction blend time constant (ms). */
  static readonly DAMP_MS = 25;
  static readonly BLEND_MS = 60;
  private offGrip: Point = { x: 0, y: 0, z: 0 };
  private axis: Point = { x: 0, y: 0, z: 0 };
  private angle = 0;
  private shown: { grip: Point; tip: Point } | null = null;
  private shownNewest = -Infinity;
  /** A pause in samples longer than this restarts the playout at the newest sample (no slow-motion catch-up). */
  static readonly GAP_MS = 350;

  private lostAt:number|null=null;
  get missing(){return this.lostAt!==null;}
  /** Freeze the last display pose through a brief dropout. Never use motion
   * across a missing observation as velocity for extrapolation. */
  lost(nowMs:number){
    if(this.lostAt!==null)return;
    this.lostAt=nowMs;
    this.hist=[];
    this.intervals=[];
    this.clock=null;
  }
  reset(): void { this.lostAt=null; this.hist = []; this.intervals = []; this.clock = null; this.lastRender = this.lastArrival = this.lastShownAt = -Infinity; this.shown = null; this.shownNewest = -Infinity; this.offGrip = { x: 0, y: 0, z: 0 }; this.angle = 0; this.predictMs = 90; }

  /** A trusted camera bat sample (wall-clock capture time, ms) as sent to the physics. Untrusted samples are not drawn
   * from either: the playout holds the last trusted pose. */
  push(tMs: number, grip: Point, tip: Point, arrivalMs: number): void {
    if(this.lostAt!==null){
      if(arrivalMs-this.lostAt>150)this.reset();
      this.lostAt=null;
    }
    const last = this.hist.at(-1);
    if (last && tMs <= last.t) return;
    if (last) {
      const dt = tMs - last.t;
      if (dt > BatPlayout.GAP_MS) this.reset();
      else { this.intervals.push(dt); if (this.intervals.length > 15) this.intervals.shift(); }
      const s = [...this.intervals].sort((a, b) => a - b);
      if (s.length >= 3) this.predictMs = Math.min(BatPlayout.MAX_PREDICT, Math.max(BatPlayout.MIN_PREDICT, s[s.length >> 1]));
    }
    this.hist.push({ t: tMs, grip: { ...grip }, tip: { ...tip }, trusted: true });
    if (this.hist.length > 16) this.hist.shift();
    this.lastArrival = arrivalMs;
  }

  /** Playout time (wall clock of capture, ms) for render time `nowMs`, or null without samples. */
  timeAt(nowMs: number): number | null {
    const newest = this.hist.at(-1);
    if (!newest) return null;
    // Target: the newest capture time advanced in real time since it arrived (no added delay).
    const target = newest.t + (nowMs - this.lastArrival);
    if (this.clock === null || nowMs - this.lastRender > BatPlayout.GAP_MS) this.clock = target;
    else {
      const dt = Math.max(0, nowMs - this.lastRender);
      this.clock += dt;
      const err = target - this.clock, slew = 0.15 * dt;
      this.clock += Math.max(-slew, Math.min(slew, err));
      if (Math.abs(err) > 200) this.clock = target;
    }
    this.lastRender = nowMs;
    // Bounded: at most one pose interval beyond the newest measurement, never before the oldest kept one.
    this.clock = Math.min(newest.t + this.predictMs, Math.max(this.hist[0].t, this.clock));
    return this.clock;
  }

  /** The drawn bat at render time `nowMs`: measured trajectory, bounded damped extension, smooth reconciliation. */
  sample(nowMs: number): PlayoutSample | null {
    if(this.lostAt!==null){
      if(!this.shown || nowMs-this.lostAt>150)return null;
      return {...this.shown,t:this.shownNewest,inferredMs:Math.max(1,nowMs-this.lostAt)};
    }
    const t = this.timeAt(nowMs);
    if (t === null) return null;
    const newest = this.hist[this.hist.length - 1];
    let raw: PlayoutSample, ahead = 0;
    if (t <= newest.t || this.hist.length < 2) raw = this.at(t)!;
    else {
      const a = this.hist[this.hist.length - 2], dt = newest.t - a.t;
      ahead = t - newest.t;
      // Damped constant velocity: displacement = v * tau * (1 - e^(-h / tau)); the blade keeps its length.
      const disp = dt > 0 && dt < BatPlayout.GAP_MS ? BatPlayout.DAMP_MS * (1 - Math.exp(-ahead / BatPlayout.DAMP_MS)) / dt : 0;
      const grip = { x: newest.grip.x + (newest.grip.x - a.grip.x) * disp, y: newest.grip.y + (newest.grip.y - a.grip.y) * disp, z: newest.grip.z + (newest.grip.z - a.grip.z) * disp };
      const tip0 = { x: newest.tip.x + (newest.tip.x - a.tip.x) * disp, y: newest.tip.y + (newest.tip.y - a.tip.y) * disp, z: newest.tip.z + (newest.tip.z - a.tip.z) * disp };
      const L = Math.hypot(newest.tip.x - newest.grip.x, newest.tip.y - newest.grip.y, newest.tip.z - newest.grip.z);
      const d = { x: tip0.x - grip.x, y: tip0.y - grip.y, z: tip0.z - grip.z }, dl = Math.hypot(d.x, d.y, d.z) || 1;
      raw = { t, grip, tip: { x: grip.x + d.x / dl * L, y: grip.y + d.y / dl * L, z: grip.z + d.z / dl * L }, inferredMs: ahead };
    }
    // Reconciliation: a new measurement re-bases the trajectory; keep the drawn bat where it was and blend the
    // difference out (no snap).
    const d = direction(raw);
    if (newest.t !== this.shownNewest && this.shown) {
      this.offGrip = { x: this.shown.grip.x - raw.grip.x, y: this.shown.grip.y - raw.grip.y, z: this.shown.grip.z - raw.grip.z };
      // Reconcile a rotation, not two independent endpoints. The old linear
      // correction could collapse the blade to zero halfway through a reversal.
      const previous = direction(this.shown);
      let axis = cross(d, previous);
      const sin = Math.hypot(axis.x,axis.y,axis.z);
      this.angle = Math.atan2(sin,dot(d,previous));
      if (sin < 1e-7) {
        // A half turn has no unique plane. Continue in the previous plane if possible.
        axis = cross(d,cross(this.axis,d));
        if (Math.hypot(axis.x,axis.y,axis.z) < 1e-7)
          axis = cross(d, Math.abs(d.x)<.9 ? {x:1,y:0,z:0} : {x:0,y:1,z:0});
      }
      this.axis = unit(axis);
    }
    this.shownNewest = newest.t;
    const k = this.shown ? Math.exp(-Math.max(0, nowMs - this.lastShownAt) / BatPlayout.BLEND_MS) : 0;
    this.lastShownAt = nowMs;
    const mulP = (p: Point) => ({ x: p.x * k, y: p.y * k, z: p.z * k });
    this.offGrip = mulP(this.offGrip); this.angle *= k;
    const grip = { x: raw.grip.x + this.offGrip.x, y: raw.grip.y + this.offGrip.y, z: raw.grip.z + this.offGrip.z };
    const axis = this.axis, tangent = cross(axis,d);
    const c = Math.cos(this.angle), s = Math.sin(this.angle), parallel = dot(axis,d)*(1-c);
    const toe = (i:'x'|'y'|'z') => grip[i] + BAT_GEOMETRY.toe*(d[i]*c+tangent[i]*s+axis[i]*parallel);
    const tip = { x:toe('x'), y:toe('y'), z:toe('z') };
    this.shown = { grip, tip };
    const blending = Math.hypot(this.offGrip.x,this.offGrip.y,this.offGrip.z) > .005 || this.angle*BAT_GEOMETRY.toe > .005;
    return { t, grip, tip, inferredMs: ahead > 0 ? ahead : blending ? 1 : 0 };
  }
  private lastShownAt = -Infinity;

  /** Interpolated bat at a capture time inside the kept history (grip linear, blade slerped, bat length kept). */
  at(t: number): PlayoutSample | null {
    const h = this.hist;
    if (!h.length) return null;
    if (t <= h[0].t) return { t: h[0].t, grip: { ...h[0].grip }, tip: { ...h[0].tip }, inferredMs: 0 };
    for (let i = 1; i < h.length; i++) {
      if (h[i].t >= t) { const b = batAt(h[i - 1], h[i], t); return { t, grip: b.grip, tip: b.tip, inferredMs: 0 }; }
    }
    const n = h[h.length - 1];
    return { t: n.t, grip: { ...n.grip }, tip: { ...n.tip }, inferredMs: 0 };
  }
}
