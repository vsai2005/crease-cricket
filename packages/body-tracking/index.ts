/**
 * Motion V3 full-body tracking. One pose-inference result per camera frame feeds every stage (no extra models):
 *
 *   frame -> identity gate -> root position (pelvis + shoulder midpoint, camera frame metres)
 *         -> foot contact / foot lock -> body + head orientation -> wrists
 *         -> toWorld(): ONE mapping into game-world offsets used by the character, the bat and the engine.
 *
 * The bat pipeline (packages/bat-tracking) is unchanged and does not wait for anything here: FreeTracker runs this
 * after the bat pose, and the only coupling is `BatPose.root` (a world offset added once in batToWorld).
 *
 * Frames: camera frame x = camera right, y = up, z = away from the camera. The camera stands at the bowler's end, so
 * game world x = -camera x, world z = +camera z (away from the bowler), y = y. This is the same for both batting hands
 * (a step to the player's physical left is a step to the same side on screen); handedness only changes the stance.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { DEPTH_TRUST, landmark, MIN_VISIBILITY, type Vec3 } from '../bat-tracking/index.ts';
import { FootTracker, type FootState } from './feet.ts';
import { IdentityGate, type IdentityResult } from './identity.ts';
import { OrientationEstimator, type Orientation } from './retarget.ts';
import { RootEstimator, type RootSample } from './root.ts';
import { clamp, JointTrack, type TrackState } from './track.ts';

export { RootEstimator, type RootSample } from './root.ts';
export { FootTracker, type FootState } from './feet.ts';
export { IdentityGate, type IdentityResult } from './identity.ts';
export { OrientationEstimator, LIMITS, wrapDeg, type Orientation } from './retarget.ts';
export { JointTrack, SlowChannel, type TrackState } from './track.ts';

/** Body tracking detail: 'off' = Motion V2 behaviour (bat only, character follows the bat); 'balanced' = V3. */
export type BodyMode = 'off' | 'balanced';

export interface BodyState {
  t: number;
  identity: IdentityResult;
  root: RootSample | null;
  orientation: Orientation | null;
  feet: [FootState | null, FootState | null];
  /** Wrists relative to the shoulder midpoint, camera frame metres (null when not reliable). */
  wrists: [Vec3 | null, Vec3 | null];
  wristStates: [TrackState, TrackState];
  /** Weight distribution 0 = over the left foot .. 1 = over the right foot (null without both feet). */
  weight: number | null;
  /** Software processing time for this frame (ms), excluding pose inference. */
  processMs: number;
}

export class BodyTracker {
  readonly identity = new IdentityGate();
  readonly root = new RootEstimator();
  readonly feet = new FootTracker();
  readonly orientation = new OrientationEstimator();
  private wristTracks: [JointTrack<Vec3>, JointTrack<Vec3>] = [new JointTrack(), new JointTrack()];
  last: BodyState | null = null;
  set frozen(v: boolean) { this.root.frozen = v; }

  reset() { this.identity.reset(); this.root.reset(); this.feet.reset(); this.orientation.reset(); this.wristTracks.forEach(w => w.reset()); this.last = null; }

  /** @param batBusy the bat is swinging (from the bat tracker): root depth holds (see DepthGate). */
  update(frame: PoseFrame, batBusy = false): BodyState {
    const t0 = performance.now();
    const t = frame.timestamp;
    const identity = this.identity.update(frame);
    if (!identity.accept) {
      // Another body (or nobody): nothing here moves. Holds age into 'estimated' / 'lost' on the next accepted frame.
      return this.last = { ...(this.last ?? empty(t)), t, identity, processMs: performance.now() - t0 };
    }
    // Foot-stepping evidence is not passed (see DepthGate): the hidden back foot made it unreliable on real inference.
    const root = this.root.update(frame, this.feet.planted, false, batBusy);
    const feet = this.feet.update(frame, this.root);
    const orientation = this.orientation.update(frame, root?.scale ?? null);
    const wrists = this.wristsOf(frame, root?.scale ?? null);
    let weight: number | null = null;
    if (root && feet[0] && feet[1]) {
      const a = feet[0].position, b = feet[1].position, p = root.pelvis;
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
      weight = L2 > 1e-4 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, 0, 1) : 0.5;
    }
    return this.last = {
      t, identity, root, orientation, feet, wrists, wristStates: [this.wristTracks[0].state, this.wristTracks[1].state], weight,
      processMs: performance.now() - t0,
    };
  }

  private wristsOf(frame: PoseFrame, scale: number | null): [Vec3 | null, Vec3 | null] {
    const t = frame.timestamp;
    const ls = landmark(frame, 11), rs = landmark(frame, 12);
    const ok = scale && scale > 0 && ls.v >= MIN_VISIBILITY && rs.v >= MIN_VISIBILITY;
    const sm = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2, z: (ls.z + rs.z) / 2 };
    return ([15, 16] as const).map((id, i) => {
      const w = landmark(frame, id);
      const v = ok && w.v >= MIN_VISIBILITY ? { x: (w.x - sm.x) / scale!, y: -(w.y - sm.y) / scale!, z: clamp((w.z - sm.z) / scale! * DEPTH_TRUST, -0.8, 0.8) } : null;
      return this.wristTracks[i].update(v, w.v, t);
    }) as [Vec3 | null, Vec3 | null];
  }
}

const empty = (t: number): BodyState => ({ t, identity: { accept: false, state: 'searching' }, root: null, orientation: null, feet: [null, null], wrists: [null, null], wristStates: ['lost', 'lost'], weight: null, processMs: 0 });

// ---------------------------------------------------------------------------------------------------------------
// Physical play space -> game world (the single mapping shared by the character, the bat and the engine)

/** Allowed root movement around the batter's stance spot (world metres). Physical movement maps 1:1 inside it. */
export const PLAY_SPACE = {
  x: [-1.0, 1.0] as const,
  /** Toward the bowler is -z. The striker can walk ~1.3 m down the pitch (out of the crease) and 0.45 m back. */
  z: [-1.3, 0.45] as const,
  drop: [0, 0.55] as const,
};

export interface WorldBody {
  /** Pelvis ground offset from the stance spot (world metres; y unused). Clamped to PLAY_SPACE. */
  root: Vec3;
  /** Offset to add to the tracked bat grip and tip (world metres): the shoulder-midpoint displacement, consistent with
   * the clamped root. The bat grip is measured relative to the shoulders, so this is the right point to move it by. */
  bat: Vec3;
  /** Pelvis drop (m) from knee bend / crouch. */
  drop: number;
  /** Character-frame turns (radians, 0 = facing the bowler, negative = toward the character's right). */
  hipsTurn: number; shouldersTurn: number;
  leanFwd: number; leanSide: number;
  /** Head angles in the character frame (radians): yaw absolute (0 = looking at the bowler), pitch + down, roll. */
  headYaw: number; headPitch: number; headRoll: number;
  /** Foot positions as world offsets from the stance spot (y = lift above the turf), or null (not tracked). */
  feet: [Vec3 | null, Vec3 | null];
  planted: [boolean, boolean];
  /** Wrists relative to the shoulder midpoint in world axes (m), or null. */
  wrists: [Vec3 | null, Vec3 | null];
  confidence: number;
  state: TrackState;
  nearEdge: boolean;
  edge: RootSample['edge'];
}

const D2R = Math.PI / 180;
const toWorldAxes = (p: Vec3): Vec3 => ({ x: -p.x, y: p.y, z: p.z });

/** Map a body state into game-world offsets. Returns null until the root is calibrated. */
export function toWorld(s: BodyState | null): WorldBody | null {
  const r = s?.root;
  if (!s || !r) return null;
  const pw = toWorldAxes(r.pelvis), sw = toWorldAxes(r.shoulders);
  const root = { x: clamp(pw.x, PLAY_SPACE.x[0], PLAY_SPACE.x[1]), y: 0, z: clamp(pw.z, PLAY_SPACE.z[0], PLAY_SPACE.z[1]) };
  const drop = clamp(-pw.y, PLAY_SPACE.drop[0], PLAY_SPACE.drop[1]);
  // The bat moves with the shoulders: clamped root + (shoulders - pelvis) torso displacement (bounded) + vertical.
  const bat = {
    x: root.x + clamp(sw.x - pw.x, -0.5, 0.5),
    y: clamp(sw.y, -0.7, 0.2),
    z: root.z + clamp(sw.z - pw.z, -0.5, 0.5),
  };
  const o = s.orientation;
  const feet = s.feet.map(f => f && f.state !== 'lost' ? { x: clamp(-f.position.x, root.x - 0.8, root.x + 0.8), y: Math.max(0, f.lift), z: clamp(f.position.z, root.z - 0.8, root.z + 0.8) } : null) as [Vec3 | null, Vec3 | null];
  return {
    root, bat, drop,
    hipsTurn: (o?.hipsYaw ?? 0) * D2R, shouldersTurn: (o?.shouldersYaw ?? 0) * D2R,
    leanFwd: (o?.leanFwd ?? 0) * D2R, leanSide: (o?.leanSide ?? 0) * D2R,
    headYaw: ((o?.shouldersYaw ?? 0) + (o?.head.yaw ?? 0)) * D2R, headPitch: (o?.head.pitch ?? 0) * D2R, headRoll: (o?.head.roll ?? 0) * D2R,
    feet, planted: [!!s.feet[0]?.planted, !!s.feet[1]?.planted],
    wrists: s.wrists.map(w => w ? toWorldAxes(w) : null) as [Vec3 | null, Vec3 | null],
    confidence: r.confidence, state: r.state, nearEdge: r.nearEdge, edge: r.edge,
  };
}
