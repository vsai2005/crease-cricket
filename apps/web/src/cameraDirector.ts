/**
 * Dynamic cricket camera (Stage F). A separate controller that reads authoritative snapshots (never the reverse: the
 * camera cannot change any gameplay result) and picks a shot: batting, delivery, ball-follow (ground / lofted),
 * fielding, catch, throw, wicket, running, result, boundary celebration, field inspection, replay.
 *
 * Comfort rules: the camera never rolls (lookAt keeps the horizon level), position and aim move with bounded speed and
 * acceleration through a critically damped spring, zoom (fov) changes slowly, and the camera stays above head height
 * and inside the ground (never through the stands). During batting the view is fixed so the player can judge the ball;
 * the motion-input mapping never depends on the camera.
 */
import * as THREE from 'three';
import { insideRope, type GameSnapshot } from '../../../packages/cricket';

export type CamState =
  | 'lobby' | 'batting' | 'delivery' | 'ball-follow' | 'ground-shot' | 'lofted' | 'fielding' | 'catch' | 'throw'
  | 'wicket' | 'running' | 'result' | 'celebrate' | 'inspect' | 'replay';

const BATTING_POS = new THREE.Vector3(1.8, 4.3, 19.8);
const BATTING_LOOK = new THREE.Vector3(0, 1, -3);
/** Batting views. 'broadcast': high and wide behind the striker (the original). 'close' (Playability V4): low behind
 * the batter's off-side shoulder, as in batting cameras of modern cricket games; the ball near the bat is ~2.4x larger
 * on screen (about 6.6 m away instead of 15.5 m), which camera play needs at its reduced render scale. */
export type BattingView = 'broadcast' | 'close';
const BATTING_FRAMES: Record<BattingView, { pos: THREE.Vector3; look: THREE.Vector3; fov: number }> = {
  broadcast: { pos: BATTING_POS, look: BATTING_LOOK, fov: 47 },
  close: { pos: new THREE.Vector3(1.1, 2.35, 14.6), look: new THREE.Vector3(-0.1, 0.95, -3), fov: 42 },
};
/** The camera stays this far inside the rope: never in the stands. */
const ROPE_MARGIN = 1;
const MIN_HEIGHT = 2.2;

/** Critically damped spring with a speed cap, per axis vector. */
class Spring {
  readonly value = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  constructor(public stiffness: number, public maxSpeed: number) {}
  step(target: THREE.Vector3, dt: number): THREE.Vector3 {
    const w = this.stiffness, x = this.tmp.copy(this.value).sub(target);
    // Analytic critically damped step: x(t) = (x0 + (v0 + w x0) t) e^{-wt}
    const e = Math.exp(-w * dt);
    const vx = this.velocity.clone();
    const c = vx.clone().addScaledVector(x, w).multiplyScalar(dt);
    const nx = x.clone().add(c).multiplyScalar(e);
    this.velocity.copy(vx.addScaledVector(c, -w).multiplyScalar(e));
    const next = target.clone().add(nx);
    // Speed cap: no whip pans.
    const move = next.clone().sub(this.value);
    const maxMove = this.maxSpeed * dt;
    if (move.length() > maxMove) { move.setLength(maxMove); this.velocity.clampLength(0, this.maxSpeed); }
    this.value.add(move);
    return this.value;
  }
  snap(v: THREE.Vector3) { this.value.copy(v); this.velocity.set(0, 0, 0); }
}

export class CameraDirector {
  state: CamState = 'lobby';
  stateTime = 0;
  private readonly pos = new Spring(3.2, 40);
  private readonly look = new Spring(4.5, 70);
  private fov = 47;
  private battingAspect = 1;
  private lastEventCount = 0;
  private holdUntil = 0;
  private clock = 0;
  private focus: { kind: 'stumps'; end: 'striker' | 'bowler' } | { kind: 'fielder'; id: number } | null = null;
  inspectBearing: number | null = null;
  battingView: BattingView = 'broadcast';
  private get frame() { return BATTING_FRAMES[this.battingView]; }
  /** Replay (Stage 8A): side-on at the striker until the ball has passed the bat and left, then follow the ball. */
  private replayShot: 'side' | 'follow' = 'side';
  private readonly wantPos = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();

  constructor() { this.pos.snap(BATTING_POS); this.look.snap(BATTING_LOOK); }

  private set(state: CamState, hold = 0) {
    if (state !== this.state) { this.state = state; this.stateTime = 0; }
    if (hold > 0) this.holdUntil = this.clock + hold;
  }

  /** Read new authoritative events and choose the shot. */
  private choose(s: GameSnapshot, lobby: boolean, hand: number) {
    if (lobby) { this.set('lobby'); return; }
    if (this.inspectBearing !== null && (s.phase === 'ready' || s.stage === 'runup' && s.time < 0.05)) { this.set('inspect'); return; }
    const events = s.events ?? [];
    if (events.length < this.lastEventCount) this.lastEventCount = 0; // new delivery
    const fresh = events.slice(this.lastEventCount);
    this.lastEventCount = events.length;
    const holding = this.clock < this.holdUntil;
    for (const e of fresh) {
      if (e.type === 'dismissal' || e.type === 'wicket-broken') { this.focus = { kind: 'stumps', end: e.end ?? 'striker' }; this.set('wicket', 1.6); return; }
      if (e.type === 'catch' || e.type === 'drop') { this.focus = { kind: 'fielder', id: e.fielder ?? -1 }; this.set('catch', 1.1); return; }
      if (e.type === 'throw') { this.focus = { kind: 'stumps', end: e.end ?? 'striker' }; this.set('throw', 0.6); return; }
      if ((e.type === 'collect' || e.type === 'dive' || e.type === 'misfield') && s.contact !== undefined) { this.focus = { kind: 'fielder', id: e.fielder ?? -1 }; if (!holding) this.set('fielding', 0.5); }
      if (e.type === 'bat') {
        const v = s.launchVelocity;
        const speed = v ? Math.hypot(v.x, v.y, v.z) : 0, elev = v ? Math.atan2(v.y, Math.hypot(v.x, v.z)) : 0;
        if (speed > 15 && elev > 0.26) this.set('lofted');
        else if (speed > 6) this.set('ground-shot');
        else this.set('batting');
      }
    }
    if (holding) return;
    if (s.phase === 'result') {
      // Stage 8A: a four or six cuts to a tight shot of the striker with the crowd behind (broadcast grammar).
      const last = s.history.at(-1);
      this.set(last && !last.wicket && last.runs >= 4 ? 'celebrate' : 'result'); return;
    }
    if (s.phase === 'complete') { this.set('result'); return; }
    if (s.phase === 'ready' || s.stage === 'runup') { this.set('batting'); void hand; return; }
    if (s.stage === 'delivery') { this.set('delivery'); return; }
    const running = (s.runners ?? []).some(r => r.state === 'running' || r.state === 'turning');
    const held = (s.ballHeld ?? -1) >= 0;
    if (held && running) { this.set('running'); return; }
    if (held) { this.focus = { kind: 'fielder', id: s.ballHeld! }; this.set('fielding'); return; }
    if (this.state === 'batting' || this.state === 'delivery') {
      // Unstruck ball past the batter (keeper / byes), or a slow defensive shot: follow the ball gently.
      this.set(s.launchVelocity ? 'ground-shot' : 'ball-follow');
    }
  }

  update(s: GameSnapshot, dt: number, opts: { lobby: boolean; hand: 'left' | 'right'; aspect: number; replay?: boolean }): { position: THREE.Vector3; look: THREE.Vector3; fov: number } {
    this.clock += dt; this.stateTime += dt;
    const hand = opts.hand === 'left' ? -1 : 1;
    if (s.stage !== 'delivery') this.battingAspect = opts.aspect;
    const previous = this.state;
    if (opts.replay) this.set('replay'); else this.choose(s, opts.lobby, hand);
    const ball = new THREE.Vector3(s.ball.x, s.ball.y, s.ball.z);
    let fov = 47, cut = false;
    if (this.state === 'replay' && previous !== 'replay') { this.replayShot = 'side'; cut = true; }
    switch (this.state) {
      case 'lobby': this.wantPos.set(15, 9, 26); this.wantLook.set(0, 0.4, -7); fov = 47; cut = true; break;
      case 'batting': case 'delivery': {
        // Leave room at the striker's side for the batter and bat on narrow screens.
        const portrait = 1 - THREE.MathUtils.smoothstep(this.battingAspect, .46, .9);
        const f = this.frame;
        this.wantPos.set(f.pos.x * hand, f.pos.y, f.pos.z + portrait);
        this.wantLook.copy(f.look); this.wantLook.x *= hand;
        fov = f.fov;
        this.wantLook.x -= .42 * hand * portrait;
        this.wantLook.y -= .32 * portrait;
        break;
      }
      case 'replay': {
        // Broadcast replay grammar: a low, long-lens side-on view from square leg through the slow-motion contact,
        // then a cut to following the ball once it is struck and 12 m clear of the striker. Each change is a cut, never a
        // glide. The bat event decides (clip frames from before the delivery can hold a ball resting near the striker).
        const st = (s.runners ?? []).find(r => r.striker);
        const sx = st ? st.x : -0.65 * hand, sz = st ? st.z : 9.5;
        const d = Math.hypot(ball.x - sx, ball.z - sz);
        const bat = (s.events ?? []).find(e => e.type === 'bat');
        if (this.replayShot === 'side' && bat && s.time - bat.t > 0.5 && d > 12) { this.replayShot = 'follow'; cut = true; }
        if (this.replayShot === 'side') {
          this.wantPos.set(sx - 8.5 * hand, 2.3, sz - 0.6);
          this.wantLook.set(sx + 0.3 * hand, 0.95, sz - 0.4);
          fov = 30; break;
        }
        const v = s.launchVelocity ?? { x: 0, y: 0, z: 0 };
        this.wantLook.set(ball.x + v.x * 0.15, Math.max(0.5, ball.y * 0.6), ball.z + v.z * 0.15);
        this.clampField(this.wantLook, 3);
        this.followFrom(this.wantLook, ball.y > 4 ? 11 : 8, 0.3);
        fov = this.fovFor(this.wantPos.distanceTo(this.wantLook), 30, 52);
        break;
      }
      case 'ball-follow': case 'ground-shot': case 'lofted': {
        const v = s.launchVelocity ?? { x: 0, y: 0, z: 0 };
        const lead = this.state === 'lofted' ? 0.55 : 0.35;
        this.wantLook.set(ball.x + v.x * lead * 0.3, Math.max(0.5, ball.y * 0.6), ball.z + v.z * lead * 0.3);
        this.clampField(this.wantLook, 3);
        this.followFrom(this.wantLook, this.state === 'lofted' ? 11 : 8, 0.3);
        fov = this.fovFor(this.wantPos.distanceTo(this.wantLook), 30, 52);
        break;
      }
      case 'fielding': case 'catch': {
        const f = this.fielder(s);
        if (f) this.wantLook.set((f.x + ball.x) / 2, 1.0, (f.z + ball.z) / 2); else this.wantLook.copy(ball);
        this.clampField(this.wantLook, 2);
        this.followFrom(this.wantLook, this.state === 'catch' ? 6 : 7, this.state === 'catch' ? 0.5 : 0.4);
        fov = this.fovFor(this.wantPos.distanceTo(this.wantLook), 28, 50);
        break;
      }
      case 'throw': {
        const end = this.focus?.kind === 'stumps' ? this.focus.end : 'striker';
        const sz = end === 'striker' ? 10.06 : -10.06;
        this.wantLook.set(ball.x * 0.5, 1, (ball.z + sz) / 2);
        this.followFrom(this.wantLook, 8, 0.3);
        fov = 50; break;
      }
      case 'wicket': {
        const end = this.focus?.kind === 'stumps' ? this.focus.end : 'striker';
        const sz = end === 'striker' ? 10.06 : -10.06;
        // Side-on, low and close: the crease and the stumps for a close decision.
        this.wantLook.set(0, 0.5, sz);
        this.wantPos.set(9 * hand, 2.6, sz + (end === 'striker' ? -2.5 : 2.5));
        fov = 40; break;
      }
      case 'running': {
        const rs = s.runners ?? [];
        const mz = rs.length ? rs.reduce((a, r) => a + r.z, 0) / rs.length : 0;
        this.wantLook.set(0, 0.9, mz * 0.6);
        this.wantPos.set(-17 * hand, 6, mz * 0.6 + 4);
        fov = 46; break;
      }
      case 'result':
        this.wantLook.lerp(new THREE.Vector3(this.frame.look.x * hand, this.frame.look.y, this.frame.look.z), Math.min(1, dt * 0.8));
        this.wantPos.lerp(new THREE.Vector3(this.frame.pos.x * hand, this.frame.pos.y, this.frame.pos.z), Math.min(1, dt * 0.8));
        fov = this.frame.fov; break;
      case 'celebrate': {
        // Slow orbit (0.1 rad/s) on the striker from the bowler's side, low and long-lens; the stands behind the striker
        // fill the background.
        const st = (s.runners ?? []).find(r => r.striker);
        const bx = st ? st.x : -0.65 * hand, bz = st ? st.z : 9.5;
        const a = 0.45 * hand + this.stateTime * 0.1 * hand;
        this.wantLook.set(bx, 1.25, bz);
        this.wantPos.set(bx + Math.sin(a) * 6.5, 2.4, bz - Math.cos(a) * 6.5);
        fov = 32; break;
      }
      case 'inspect': {
        // Stand at the striker's end and turn toward the indicated part of the field (bearing: 0 toward the bowler,
        // +90 off side). Off side is +x for a right-hander.
        const b = (this.inspectBearing ?? 0) * Math.PI / 180;
        const dir = new THREE.Vector3(Math.sin(b) * hand, 0, -Math.cos(b));
        this.wantPos.set(-dir.x * 6, 7, 10.06 - dir.z * 6);
        this.wantLook.set(dir.x * 30, 0, 10.06 + dir.z * 30);
        this.clampField(this.wantLook, 1);
        fov = 55; break;
      }
    }
    this.keepInside(this.wantPos);
    // Set the batting frame at entry and by the start of the run-up, including after field inspection.
    // A cut (not a glide) into the celebration: the ball can be 60+ m from the batter, and a spring move that far is a
    // whip pan.
    if (this.state === 'celebrate' && previous !== 'celebrate') cut = true;
    if (cut || this.state === 'delivery' || (this.state === 'batting' && (previous === 'lobby' || s.stage === 'runup'))) {
      this.pos.snap(this.wantPos);
      this.look.snap(this.wantLook);
      this.fov = fov;
    } else {
      this.pos.step(this.wantPos, dt);
      this.look.step(this.wantLook, dt);
      this.fov += (fov - this.fov) * Math.min(1, dt * 1.6);
    }
    return { position: this.pos.value, look: this.look.value, fov: this.fov };
  }

  /**
   * Broadcast framing: the camera rides from a high anchor behind one end (the end opposite the subject) toward the
   * subject by a fraction `approach`. Wide, horizon level, ball and field in view; never in the stands.
   */
  private followFrom(subject: THREE.Vector3, height: number, approach: number) {
    const behindStriker = subject.z < 6;
    const anchor = this.anchor.set(subject.x * 0.25, height + 4, behindStriker ? 30 : -30);
    this.wantPos.copy(anchor).lerp(subject, approach);
    this.wantPos.y = Math.max(height, this.wantPos.y);
  }
  private readonly anchor = new THREE.Vector3();

  private fielder(s: GameSnapshot) {
    const id = this.focus?.kind === 'fielder' ? this.focus.id : s.ballHeld ?? -1;
    return (s.fielders ?? []).find(f => f.id === id) ?? null;
  }

  private fovFor(distance: number, near: number, far: number) { return Math.max(near, Math.min(far, 30 + distance * 0.6)); }
  /** Keep a point `margin` metres inside the boundary rope (the playing area's oval, packages/cricket/config BOUNDARY). */
  private clampField(v: THREE.Vector3, margin: number) { insideRope(v, margin); }
  private keepInside(v: THREE.Vector3) { this.clampField(v, ROPE_MARGIN); if (v.y < MIN_HEIGHT) v.y = MIN_HEIGHT; }
  snapBatting(hand: 'left' | 'right') { const h = hand === 'left' ? -1 : 1, f = this.frame; this.pos.snap(new THREE.Vector3(f.pos.x * h, f.pos.y, f.pos.z)); this.look.snap(new THREE.Vector3(f.look.x * h, f.look.y, f.look.z)); this.fov = f.fov; this.set('batting'); }
}
