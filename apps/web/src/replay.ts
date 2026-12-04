/**
 * Replay (Stage F). Stores a bounded history of authoritative snapshots (ball, bat, characters, events) and plays
 * them back through the renderer. Playback never re-simulates and never touches the engine, so it cannot change a
 * result. Memory is bounded: SAMPLE_HZ x SECONDS snapshots, stripped of history/debug fields.
 */
import type { GameSnapshot } from '../../../packages/cricket';

const SAMPLE_HZ = 30;
const SECONDS = 12;

export interface ReplayFrame { t: number; snap: GameSnapshot; bat: { grip: { x: number; y: number; z: number }; tip: { x: number; y: number; z: number } } | null }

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
  active = false;
  private slowFrom = -1;
  private slowTo = -1;
  start(clip: ReplayFrame[], contactTime: number | null) {
    if (clip.length < 2) return false;
    this.clip = clip; this.t = clip[0].t; this.active = true;
    if (contactTime !== null) { this.slowFrom = contactTime - 0.35; this.slowTo = contactTime + 0.5; } else { this.slowFrom = this.slowTo = -1; }
    return true;
  }
  stop() { this.active = false; this.clip = []; }
  /** Advance by real seconds; returns the frame to draw or null when finished. */
  step(dt: number): ReplayFrame | null {
    if (!this.active) return null;
    const slow = this.t >= this.slowFrom && this.t <= this.slowTo;
    this.t += dt * (slow ? 0.3 : 1);
    const end = this.clip[this.clip.length - 1].t;
    if (this.t >= end) { this.stop(); return null; }
    let f = this.clip[0];
    for (const c of this.clip) { if (c.t <= this.t) f = c; else break; }
    return f;
  }
}
