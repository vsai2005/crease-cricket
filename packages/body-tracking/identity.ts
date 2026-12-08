/**
 * Active-player identity lock (Motion V3). MediaPipe runs with numPoses = 1, so when a second person walks into view
 * the model may silently switch to them. This gate keeps the identity of the player using only continuity: image
 * position, body scale (torso length) and shoulder-width proportion. No face recognition and no stored biometrics: the
 * gate keeps a few numbers in memory for the session only. (Hip-width ratios were rejected as a proportion cue: they
 * change strongly as a batter turns side-on.)
 *
 *   accept   - continuous with the active player: the frame drives the game.
 *   reject   - a jump in position or scale that a person cannot make between frames: the frame is ignored (it cannot
 *              move the bat or create contact); the previous player stays active.
 *   confirm  - the active player has been gone and a body that does not match them has been stable for a while:
 *              the game asks for explicit confirmation (`confirm()`) before it accepts the new body.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { landmark, MIN_VISIBILITY } from '../bat-tracking/index.ts';

export type IdentityState = 'searching' | 'locked' | 'confirm';
export interface IdentityResult { accept: boolean; state: IdentityState; reason?: 'jump' | 'scale' | 'absent' | 'unconfirmed' }

/** Allowed hip-midpoint travel per frame, in torso lengths: base + rate * dt (a fast step is ~4 torso lengths/s). */
const JUMP_BASE = 0.35, JUMP_RATE = 5;
/** Allowed torso-length change per frame: base + rate * dt (ratio). */
const SCALE_BASE = 0.12, SCALE_RATE = 0.8;
/** A different-looking body must be stable this long before confirmation is offered (ms). */
const CANDIDATE_MS = 900;
/** After this absence (ms) a returning body is matched on scale only (it may come back anywhere in view). */
const ABSENT_MS = 1500;

/** Position = shoulder midpoint (always available when observed). Torso scale comes from the hips when visible
 * ('hips') or from the nose ('nose'); scales of different kinds are never compared with each other (hips flickering
 * at the frame edge otherwise looked like a scale jump: measured 52 of 79 frames lost). */
interface Obs { x: number; y: number; torso: number; t: number; kind: 'hips' | 'nose' }

export class IdentityGate {
  state: IdentityState = 'searching';
  private ref: Obs | null = null;
  private last: Obs | null = null;
  private candidate: Obs | null = null;
  private candidateSince = -Infinity;
  rejected = 0;
  reset() { this.state = 'searching'; this.ref = this.last = this.candidate = null; this.lastKind = {}; this.candidateSince = -Infinity; this.rejected = 0; }
  /** The player confirms the current body is them (button / key). */
  confirm() { if (this.candidate) this.lock(this.candidate); this.state = 'locked'; this.candidate = null; }

  private observe(frame: PoseFrame): Obs | null {
    if (!frame.landmarks || frame.landmarks.length < 33 * 4) return null;
    const ls = landmark(frame, 11), rs = landmark(frame, 12), lh = landmark(frame, 23), rh = landmark(frame, 24);
    if (ls.v < MIN_VISIBILITY || rs.v < MIN_VISIBILITY) return null;
    const sm = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    if (lh.v >= MIN_VISIBILITY && rh.v >= MIN_VISIBILITY) {
      const hm = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
      return { x: sm.x, y: sm.y, torso: Math.hypot(sm.x - hm.x, sm.y - hm.y), t: frame.timestamp, kind: 'hips' };
    }
    const nose = landmark(frame, 0);
    if (nose.v < MIN_VISIBILITY) return null;
    return { x: sm.x, y: sm.y, torso: Math.hypot(sm.x - nose.x, sm.y - nose.y) * 3.1, t: frame.timestamp, kind: 'nose' };
  }

  /** Last accepted observation of each scale kind (scale is only compared like-for-like). */
  private lastKind: Partial<Record<Obs['kind'], Obs>> = {};
  private lock(o: Obs) { this.ref = o; this.last = o; this.lastKind = { [o.kind]: o }; this.state = 'locked'; }

  private continuous(a: Obs, b: Obs): IdentityResult['reason'] | null {
    // The allowance grows with elapsed time only up to 200 ms: otherwise, while another body is being rejected, the
    // window would keep widening until it accepted them (found by tests/bodyFeetIdentity.test.ts).
    const dt = Math.min(0.2, Math.max(0, (b.t - a.t) / 1000));
    const ref = this.lastKind[b.kind] && a === this.last ? this.lastKind[b.kind]! : a;
    const jump = Math.hypot(b.x - a.x, b.y - a.y) / ref.torso;
    if (jump > JUMP_BASE + JUMP_RATE * dt) return 'jump';
    if (ref.kind !== b.kind) return null;
    const sdt = Math.min(0.2, Math.max(0, (b.t - ref.t) / 1000));
    if (Math.abs(Math.log(b.torso / ref.torso)) > Math.log(1 + SCALE_BASE + SCALE_RATE * sdt)) return 'scale';
    return null;
  }

  update(frame: PoseFrame): IdentityResult {
    const o = this.observe(frame);
    if (!o) return { accept: false, state: this.state, reason: 'absent' };
    if (this.state === 'searching' || !this.last) { this.lock(o); return { accept: true, state: this.state }; }
    const gap = o.t - this.last.t;
    const why = gap > ABSENT_MS ? this.returning(o) : this.continuous(this.last, o);
    if (!why) {
      this.last = o; this.lastKind[o.kind] = o; this.candidate = null; this.state = 'locked';
      return { accept: true, state: this.state };
    }
    this.rejected++;
    // Track the other body: if it stays stable (and the player does not return) offer confirmation.
    if (!this.candidate || this.continuous(this.candidate, o)) { this.candidate = o; this.candidateSince = o.t; }
    else this.candidate = o;
    if (o.t - this.candidateSince >= CANDIDATE_MS && o.t - this.last.t >= CANDIDATE_MS) this.state = 'confirm';
    return { accept: false, state: this.state, reason: this.state === 'confirm' ? 'unconfirmed' : why };
  }

  /** A body appearing after an absence is accepted if its scale (distance / size) matches the locked player's. */
  private returning(o: Obs): IdentityResult['reason'] | null {
    const same = this.lastKind[o.kind];
    return same && Math.abs(Math.log(o.torso / same.torso)) > Math.log(1.3) ? 'scale' : null;
  }
}
