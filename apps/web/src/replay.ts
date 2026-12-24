/**
 * Replay (Stage F). Stores a bounded history of authoritative snapshots (ball, bat, characters, events) and plays
 * them back through the renderer. Playback never re-simulates and never touches the engine, so it cannot change a
 * result. Memory is bounded: SAMPLE_HZ x SECONDS snapshots, stripped of history/debug fields.
 */
import type { GameSnapshot } from '../../../packages/cricket';

type Point = { x: number; y: number; z: number };
type Quat = Point & { w: number };

const SAMPLE_HZ = 30;
const SECONDS = 12;

export interface ReplayFrame { t: number; snap: GameSnapshot; bat: { grip: Point; tip: Point } | null }

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixPoint = (a: Point, b: Point, k: number): Point => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k) });
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** The short way round between two headings (rad). */
const mixAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
function mixQuat(a: Quat, b: Quat, k: number): Quat {
  const side = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const q = { x: mix(a.x, b.x * side, k), y: mix(a.y, b.y * side, k), z: mix(a.z, b.z * side, k), w: mix(a.w, b.w * side, k) };
  const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}

/** The ball's path between two samples goes through where it met the bat, the ground or a pad, instead of cutting the corner. */
function ballAt(a: GameSnapshot, b: GameSnapshot, from: Point, to: Point, time: number): Point {
  const way: { t: number; at: Point }[] = [{ t: a.time, at: from }];
  for (const e of b.events ?? []) {
    if (e.t <= way.at(-1)!.t || e.t >= b.time || e.x === undefined || e.y === undefined || e.z === undefined) continue;
    const at = { x: e.x, y: e.y, z: e.z };
    if (apart(at, from) < 3 && apart(at, to) < 3) way.push({ t: e.t, at });
  }
  way.push({ t: b.time, at: to });
  let i = 1;
  while (i < way.length - 1 && way[i].t <= time) i++;
  return mixPoint(way[i - 1].at, way[i].at, Math.min(1, Math.max(0, (time - way[i - 1].t) / (way[i].t - way[i - 1].t))));
}

/**
 * The picture between two recorded ones. Slow motion used to hold each sample for up to 14 screen frames. Everything that
 * moves is blended; states, scores and calls stay those of the earlier sample. Two samples of different balls are not mixed.
 */
export function between(a: ReplayFrame, b: ReplayFrame, k: number): ReplayFrame {
  const p = a.snap, q = b.snap;
  if (k <= 0 || q.time <= p.time || (p.stage !== 'runup' && q.stage === 'runup') || (p.phase === 'ready') !== (q.phase === 'ready')) return a;
  const time = mix(p.time, q.time, k), snap: GameSnapshot = { ...p, time };
  snap.ball = ballAt(p, q, p.ball, q.ball, time);
  if (p.ballRender && q.ballRender) snap.ballRender = ballAt(p, q, p.ballRender, q.ballRender, time);
  if (p.ballOrientation && q.ballOrientation) snap.ballOrientation = mixQuat(p.ballOrientation, q.ballOrientation, k);
  if (p.ballOrientationRender && q.ballOrientationRender) snap.ballOrientationRender = mixQuat(p.ballOrientationRender, q.ballOrientationRender, k);
  if (q.swingProgress >= p.swingProgress && p.shot === q.shot) snap.swingProgress = mix(p.swingProgress, q.swingProgress, k);
  if (p.manualBatting && q.manualBatting) snap.manualBatting = { ...p.manualBatting, advance: mix(p.manualBatting.advance, q.manualBatting.advance, k) };
  snap.fielders = p.fielders?.map((f, i) => {
    const g = q.fielders?.[i];
    // At the release the match moves the bowler from the action's mark to where the action has carried him.
    if (!g || g.id !== f.id || (f.state === 'bowl' && g.state !== 'bowl') || Math.hypot(g.x - f.x, g.z - f.z) > 2) return f;
    return { ...f, x: mix(f.x, g.x, k), z: mix(f.z, g.z, k), vx: mix(f.vx, g.vx, k), vz: mix(f.vz, g.vz, k), facing: mixAngle(f.facing, g.facing, k),
      stateTime: f.state === g.state && g.stateTime >= f.stateTime ? mix(f.stateTime, g.stateTime, k) : f.stateTime + (time - p.time) };
  });
  snap.runners = p.runners?.map((r, i) => {
    const n = q.runners?.[i];
    if (!n || n.id !== r.id || Math.hypot(n.x - r.x, n.z - r.z) > 2) return r;
    return { ...r, x: mix(r.x, n.x, k), z: mix(r.z, n.z, k), v: mix(r.v, n.v, k) };
  });
  if (p.wicketPoses && q.wicketPoses) {
    const body = (u: { position: Point; rotation: Quat }, v: { position: Point; rotation: Quat } | undefined) => v ? { position: mixPoint(u.position, v.position, k), rotation: mixQuat(u.rotation, v.rotation, k) } : u;
    const end = (e: 'striker' | 'bowler') => ({ stumps: p.wicketPoses![e].stumps.map((u, i) => body(u, q.wicketPoses![e].stumps[i])), bails: p.wicketPoses![e].bails.map((u, i) => body(u, q.wicketPoses![e].bails[i])) });
    snap.wicketPoses = { striker: end('striker'), bowler: end('bowler') };
  }
  return { t: mix(a.t, b.t, k), snap, bat: a.bat && b.bat ? { grip: mixPoint(a.bat.grip, b.bat.grip, k), tip: mixPoint(a.bat.tip, b.bat.tip, k) } : a.bat };
}

/** The picture at one moment of the ball that was recorded last (`time`: the match's own clock); null when there is none. */
export function frameAt(clip: readonly ReplayFrame[], time: number): ReplayFrame | null {
  let i = clip.length - 1;
  // The clock starts again with every ball: not past the last one's start.
  while (i > 0 && clip[i].snap.time > time && clip[i - 1].snap.time <= clip[i].snap.time) i--;
  const a = clip[i], b = clip[i + 1];
  if (!a) return null;
  return b && b.snap.time > a.snap.time && time > a.snap.time ? between(a, b, Math.min(1, (time - a.snap.time) / (b.snap.time - a.snap.time))) : a;
}

export class ReplayRecorder {
  private frames: ReplayFrame[] = [];
  private lastT = -1;
  enabled = true;
  push(t: number, snap: GameSnapshot, bat: ReplayFrame['bat']) {
    if (!this.enabled || t - this.lastT < 1 / SAMPLE_HZ - 1e-4) return;
    this.lastT = t;
    // Drop the heavy, unneeded parts.
    const lite: GameSnapshot = { ...snap, history: [], debug: undefined, batters: undefined };
    this.frames.push({ t, snap: lite, bat: bat ? { grip: { ...bat.grip }, tip: { ...bat.tip } } : null });
    while (this.frames.length > SAMPLE_HZ * SECONDS) this.frames.shift();
  }
  clear() { this.frames = []; this.lastT = -1; }
  /** Frames from `before` seconds before the latest frame. */
  clip(before: number): ReplayFrame[] {
    const end = this.frames.at(-1)?.t ?? 0;
    return this.frames.filter(f => f.t >= end - before);
  }
  get size() { return this.frames.length; }
}

/** Plays a clip with slow motion around the bat contact. */
export class ReplayPlayer {
  private clip: ReplayFrame[] = [];
  private t = 0;
  private at = 0;
  active = false;
  private slowFrom = -1;
  private slowTo = -1;
  start(clip: ReplayFrame[], contactTime: number | null) {
    if (clip.length < 2) return false;
    this.clip = clip; this.t = clip[0].t; this.at = 0; this.active = true;
    if (contactTime !== null) { this.slowFrom = contactTime - 0.35; this.slowTo = contactTime + 0.5; } else { this.slowFrom = this.slowTo = -1; }
    return true;
  }
  stop() { this.active = false; this.clip = []; }
  /** Seconds until the live picture comes back (it runs at its own speed by then). */
  get left() { return this.active ? this.clip[this.clip.length - 1].t - this.t : 0; }
  /** Advance by real seconds; returns the frame to draw or null when finished. */
  step(dt: number): ReplayFrame | null {
    if (!this.active) return null;
    // Into and out of slow motion over 0.15 s rather than in one frame.
    const slow = Math.min(1, Math.max(0, Math.min(this.t - this.slowFrom, this.slowTo - this.t) / 0.15));
    this.t += dt * mix(1, 0.3, slow);
    const end = this.clip[this.clip.length - 1].t;
    if (this.t >= end) { this.stop(); return null; }
    while (this.clip[this.at + 1].t <= this.t) this.at++;
    const a = this.clip[this.at], b = this.clip[this.at + 1];
    return between(a, b, (this.t - a.t) / (b.t - a.t));
  }
}
