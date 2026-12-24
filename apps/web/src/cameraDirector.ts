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
import { partyCamera } from './render/wicketParty';
import * as THREE from 'three';
import { insideRope, type GameSnapshot } from '../../../packages/cricket';
import { ropeScale } from '../../../packages/cricket/config';
import { REPLAY_ANGLES, replayShot, type Shot } from './render/scenes';

export type CamState =
  | 'lobby' | 'batting' | 'delivery' | 'ball-follow' | 'ground-shot' | 'lofted' | 'fielding' | 'catch' | 'throw'
  | 'wicket' | 'huddle' | 'running' | 'result' | 'celebrate' | 'inspect' | 'replay' | 'opening' | 'over-break' | 'shot';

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
/** The close view when the keeper stands up to the stumps, for a spinner: over his head, so the batter, the stumps and the ball stay in sight. */
const OVER_KEEPER = { pos: new THREE.Vector3(1.5, 3.9, 15.2), look: new THREE.Vector3(-0.05, 0.3, 0), fov: 43 };
/** Nearer than this (z) he stands up; back for the quick bowlers he is behind the camera. */
const KEEPER_UP = 14;
/** After the hit: 'follow' rides behind the ball like a television camera; 'still' stays behind the batter and only turns. */
export type BallView = 'follow' | 'still';
/** Seconds of the batting view after the hit, so the ball is seen leaving the bat; less for a ball hit square or behind,
 * which leaves that picture sooner. */
const LEAVES_BAT = 0.26, LEAVES_BAT_SQUARE = 0.1;
/** A move longer than this is a cut to another camera, as on television, never a flight across the ground. */
const CUT_DISTANCE = 15;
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
  private readonly look = new Spring(4.5, 90);
  private fov = 47;
  private battingAspect = 1;
  private lastEventCount = 0;
  private holdUntil = 0;
  private clock = 0;
  private focus: { kind: 'stumps'; end: 'striker' | 'bowler' } | { kind: 'fielder'; id: number } | null = null;
  inspectBearing: number | null = null;
  /** The fielding side celebrating a wicket: who took it (where he is now) and where they meet. */
  party: { at: { x: number; z: number }; to: { x: number; z: number } } | null = null;
  private readonly partyFrom = new THREE.Vector3();
  battingView: BattingView = 'close';
  private keeperUp = false;
  ballView: BallView = 'follow';
  /** The follow camera: direction of travel on the ground, when the ball was hit, the ball's measured velocity. */
  private readonly along = new THREE.Vector3(0, 0, -1);
  private hitAt = -1;
  private overShown = 0;
  private struck = false;
  private readonly ballVel = new THREE.Vector3();
  private readonly ballWas = new THREE.Vector3();
  private readonly raw = new THREE.Vector3();
  private readonly hitFrom = new THREE.Vector3(0, 1, 9.3);
  private get frame() { return this.battingView === 'close' && this.keeperUp ? OVER_KEEPER : BATTING_FRAMES[this.battingView]; }
  /** Replay (Stage 8A): side-on at the striker until the ball has passed the bat and left, then follow the ball. */
  private replayShot: 'side' | 'follow' = 'side';
  private replays = 0;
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
    const between = this.state === 'opening' || this.state === 'over-break';
    const holding = this.clock < this.holdUntil && s.stage !== 'runup' && s.stage !== 'delivery' && (!between || s.phase === 'ready');
    for (const e of fresh) {
      if (e.type === 'dismissal' && e.detail === 'caught') { this.set('catch', 1.6); return; }
      if (e.type === 'dismissal' || e.type === 'wicket-broken') { this.focus = { kind: 'stumps', end: e.end ?? 'striker' }; this.set('wicket', 1.6); return; }
      if (e.type === 'catch' || e.type === 'drop') { this.focus = { kind: 'fielder', id: e.fielder ?? -1 }; this.set('catch', 1.1); return; }
      if (e.type === 'throw' && e.detail !== 'relay') { this.focus = { kind: 'stumps', end: e.end ?? 'striker' }; this.thrownFrom.set(e.x ?? 0, 0, e.z ?? 0); this.set('throw', 0.6); return; }
      // A dive or a fumble leaves the ball running: the camera stays with the ball.
      if (e.type === 'collect' && s.contact !== undefined && (s.launchVelocity || (s.fielders ?? []).find(f => f.id === e.fielder)?.role !== 'keeper')) { this.focus = { kind: 'fielder', id: e.fielder ?? -1 }; if (!holding) this.set('fielding', 0.5); }
      if (e.type === 'bat') {
        const v = s.launchVelocity;
        const speed = v ? Math.hypot(v.x, v.y, v.z) : 0, elev = v ? Math.atan2(v.y, Math.hypot(v.x, v.z)) : 0;
        this.hitAt = this.clock; this.struck = true;
        const flat = v ? Math.hypot(v.x, v.z) : 0;
        if (flat > 1) this.along.set(v!.x / flat, 0, v!.z / flat);
        this.hitFrom.set(e.x ?? 0, 0, e.z ?? 9.3);
        if (speed > 15 && elev > 0.26) this.set('lofted');
        else if (speed > 6) this.set('ground-shot');
        else this.set('batting');
      }
    }
    if (this.party && !(holding && this.stateTime < 0.9)) {
      if (this.state !== 'huddle') this.partyFrom.set(this.party.at.x, 0, this.party.at.z);
      this.set('huddle'); return;
    }
    if (holding) return;
    if (s.phase === 'result') {
      // Stage 8A: a four or six cuts to a tight shot of the striker with the crowd behind (broadcast grammar).
      const last = s.history.at(-1);
      // First the ball crosses the rope, or drops into the crowd.
      if ((this.state === 'lofted' || this.state === 'ground-shot') && this.struck) { this.struck = false; this.holdUntil = this.clock + 0.7; return; }
      this.set(last && !last.wicket && last.runs >= 4 ? 'celebrate' : 'result'); return;
    }
    if (s.phase === 'complete') { this.set('result'); return; }
    if (s.phase === 'ready' && s.stage !== 'runup' && this.ballView === 'follow') {
      // The match opens with a slow look over the ground, and so does the change of ends after an over.
      if (this.state === 'lobby') { this.set('opening', 1.9); return; }
      const legal = s.balls ?? 0;
      if (legal > 0 && legal % 6 === 0 && legal !== this.overShown && legal < (s.overs ?? 1) * 6) { this.overShown = legal; this.set('over-break', 2.6); return; }
    }
    if (s.phase === 'ready' || s.stage === 'runup') { this.set('batting'); this.struck = false; void hand; return; }
    if (s.stage === 'delivery') { this.set('delivery'); return; }
    const running = (s.runners ?? []).some(r => r.state === 'running' || r.state === 'turning');
    const held = (s.ballHeld ?? -1) >= 0;
    // Nothing hit, no run, the keeper has it: no other picture is needed. The non-striker always "runs" then, back into his ground: only
    // the striker tells whether they are taking a bye. (The close camera turned round and looked down at the keeper after every ball he left.)
    const off = (s.runners ?? []).some(r => r.striker && (r.state === 'running' || r.state === 'turning'));
    if (held && !off && !s.launchVelocity && (s.fielders ?? []).find(f => f.id === s.ballHeld)?.role === 'keeper') { this.set('ball-follow'); return; }
    // Held at the stumps with the batters still running: the side-on view of the crease. In the field: stay with the thrower.
    if (held && running) {
      const f = (s.fielders ?? []).find(f => f.id === s.ballHeld);
      if (!f || Math.hypot(f.x, Math.abs(f.z) - 10.06) < 4) { this.set('running'); return; }
    }
    if (held) { this.focus = { kind: 'fielder', id: s.ballHeld! }; this.set('fielding'); return; }
    if (this.state === 'fielding' || this.state === 'catch') { this.set('ground-shot'); return; } // dropped or let through
    if (this.state === 'batting' || this.state === 'delivery') {
      // Unstruck ball past the batter (keeper / byes), or a slow defensive shot: follow the ball gently.
      this.set(s.launchVelocity ? 'ground-shot' : 'ball-follow');
    }
  }

  update(s: GameSnapshot, dt: number, opts: { lobby: boolean; hand: 'left' | 'right'; aspect: number; replay?: boolean; newPair?: boolean; shot?: Shot }): { position: THREE.Vector3; look: THREE.Vector3; fov: number } {
    this.clock += dt; this.stateTime += dt;
    const hand = opts.hand === 'left' ? -1 : 1;
    if (s.stage !== 'delivery') this.battingAspect = opts.aspect;
    // Settled before the ball is on its way: the picture never moves while it is judged.
    if (!opts.replay && (s.phase === 'ready' || s.stage === 'runup')) { const keeper = s.fielders?.find(f => f.role === 'keeper'); if (keeper) this.keeperUp = keeper.z < KEEPER_UP; }
    const previous = this.state;
    if (opts.shot) {
      // A shot of the television director (render/scenes.ts) says exactly where the camera is; another one is a cut.
      const { id, pos, look, fov, focus } = opts.shot;
      if (this.state !== 'shot' || this.shotId !== id) this.cutAt = this.clock;
      this.set('shot'); this.shotId = id; this.shotFocus = !!focus;
      this.pos.snap(this.wantPos.set(pos[0], Math.max(.35, pos[1]), pos[2])); this.look.snap(this.wantLook.set(look[0], look[1], look[2])); this.fov = fov;
      this.lastEventCount = s.events?.length ?? 0;
      return { position: this.pos.value, look: this.look.value, fov };
    }
    if (opts.replay) this.set('replay'); else this.choose(s, opts.lobby, hand);
    const ball = new THREE.Vector3(s.ball.x, s.ball.y, s.ball.z);
    if (dt > 0) {
      this.raw.copy(ball).sub(this.ballWas).divideScalar(dt);
      if (this.raw.length() < 70) this.ballVel.lerp(this.raw, 1 - Math.exp(-dt / 0.05)); else this.ballVel.set(0, 0, 0);
      this.ballWas.copy(ball);
    }
    this.look.stiffness = 4.5; this.pos.stiffness = 3.2;
    let fov = 47, cut = previous === 'shot';
    if (this.state === 'replay' && previous !== 'replay') { this.replayShot = 'side'; this.replays++; cut = true; }
    switch (this.state) {
      case 'lobby': {
        // The front page: the striker in his stance, looking at you, on the right of the title; on an upright phone under it.
        const wide = THREE.MathUtils.smoothstep(opts.aspect, .6, 1.6), side = hand < 0 ? 1.3 : 0, { lerp } = THREE.MathUtils;
        this.wantPos.set(-.2 + side, lerp(1.35, 1.15, wide), lerp(3.4, 5.8, wide)); this.wantLook.set(lerp(-.62, .74, THREE.MathUtils.smoothstep(opts.aspect, .6, 2.15)) + side, lerp(1.95, 1.12, wide), 9.5);
        fov = lerp(40, 32, wide); cut = true; break;
      }
      case 'opening': case 'over-break': {
        // Round and down over the ground, ending near the batting view so the last part is a short glide.
        const opening = this.state === 'opening', k = Math.min(1, this.stateTime / (opening ? 1.9 : 2.6)), e = k * k * (3 - 2 * k);
        const a = (opening ? 0.62 : -0.75) * (1 - e) * hand, d = THREE.MathUtils.lerp(opening ? 44 : 40, 24, e);
        this.wantPos.set(Math.sin(a) * d, THREE.MathUtils.lerp(opening ? 17 : 13, 5.5, e), Math.cos(a) * d);
        this.wantLook.set(0, 1, -3);
        fov = 47; cut = true; break; // it follows this path exactly
      }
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
          // Another camera every time.
          const { pos, look, fov: zoom, focus } = replayShot(REPLAY_ANGLES[(this.replays - 1) % REPLAY_ANGLES.length], hand, { x: sx, z: sz });
          this.wantPos.set(pos[0], pos[1], pos[2]); this.wantLook.set(look[0], look[1], look[2]); this.shotFocus = !!focus;
          // Below head height only here: nobody walks through this picture.
          this.pos.snap(this.wantPos); this.look.snap(this.wantLook); this.fov = zoom;
          if (cut) this.cutAt = this.clock;
          return { position: this.pos.value, look: this.look.value, fov: zoom };
        }
        const v = s.launchVelocity ?? { x: 0, y: 0, z: 0 };
        this.wantLook.set(ball.x + v.x * 0.15, Math.max(0.5, ball.y * 0.6), ball.z + v.z * 0.15);
        this.clampField(this.wantLook, 3);
        fov = this.follow(ball, ball.y > 3 ? 1 : 0);
        this.wantPos.y = Math.max(8, this.wantPos.y);
        break;
      }
      case 'ball-follow': {
        // Past the bat and through to the keeper, who stands under this camera: it stays where it is. Flying after the ball it
        // turned over his head and looked at the grass.
        const f = this.frame; this.wantPos.set(f.pos.x * hand, f.pos.y, f.pos.z); this.wantLook.set(f.look.x * hand, f.look.y, f.look.z + 1.2);
        fov = f.fov; break;
      }
      case 'ground-shot': case 'lofted': {
        if (this.struck && this.clock - this.hitAt < (this.along.z < -0.6 ? LEAVES_BAT : LEAVES_BAT_SQUARE)) {
          // Still the batting camera: it only starts to turn after the ball.
          const f = this.frame;
          this.wantPos.set(f.pos.x * hand, f.pos.y, f.pos.z);
          this.wantLook.set(f.look.x * hand, f.look.y, f.look.z).lerp(ball, 0.25);
          fov = f.fov; break;
        }
        fov = this.follow(ball, this.state === 'lofted' ? 1 : 0);
        break;
      }
      case 'fielding': case 'catch': {
        const f = this.fielder(s);
        // He turns to throw towards the wicket, so the camera stays on the wicket's side of him and sees his face.
        this.wantLook.set(f ? f.x : ball.x, f ? (ball.y > 1.6 ? 1.5 : 1) : ball.y, f ? f.z : ball.z);
        fov = this.follow(this.wantLook.clone(), 0, this.state === 'catch' ? 8.5 : 10);
        break;
      }
      case 'throw': {
        // Behind the stumps the ball is thrown to: the thrower far off, the ball coming in, the man over the stumps ready.
        const end = this.focus?.kind === 'stumps' ? this.focus.end : 'striker', sz = end === 'striker' ? 10.06 : -10.06;
        if (this.ballView === 'still') { fov = this.follow(ball, 0); break; }
        const u = this.along.set(this.thrownFrom.x, 0, this.thrownFrom.z - sz);
        if (u.lengthSq() < 1) u.set(0, 0, -1); u.normalize();
        // A little to the side, so the man at the stumps does not hide the thrower.
        // A throw that misses runs on towards the camera: it backs away and keeps the ball in front of it.
        const past = Math.max(0, -(ball.x * u.x + (ball.z - sz) * u.z)), back = 8 + (past > 0.8 ? 3 + past * 1.2 : 0);
        this.wantPos.set(-u.x * back + u.z * 2.6, past > 0.8 ? 4.2 : 3.1, sz - u.z * back - u.x * 2.6);
        const d = Math.hypot(ball.x, ball.z - sz);
        this.wantLook.set(u.x * Math.min(9, d * .5), THREE.MathUtils.clamp(ball.y * .6, 1, 3.2), sz + u.z * Math.min(9, d * .5));
        if (past > 0.8) this.wantLook.set(ball.x, 0.6, ball.z);
        this.look.stiffness = 7; this.pos.stiffness = 5;
        fov = 46; break;
      }
      case 'wicket': {
        const end = this.focus?.kind === 'stumps' ? this.focus.end : 'striker';
        const sz = end === 'striker' ? 10.06 : -10.06;
        // Side-on, low and close: the crease and the stumps for a close decision.
        this.wantLook.set(0, 0.6, sz);
        this.wantPos.set(7.5 * hand, 2.2, sz + (end === 'striker' ? -4 : 4));
        fov = 36; break;
      }
      case 'huddle': {
        // In front of the man who took it as he runs, low, with the stands behind him; then slowly round the group.
        const p = this.party; if (!p) break;
        const at = partyCamera(this.partyFrom, p.to, hand, this.stateTime);
        this.wantPos.set(at.x, 1.75, at.z);
        this.wantLook.set((p.at.x + p.to.x) / 2, 1.12, (p.at.z + p.to.z) / 2);
        this.look.stiffness = 7;
        fov = 31; break;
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
    if (this.state !== 'lobby') this.keepInside(this.wantPos); // the front page is a portrait: nobody walks through it
    // The next ball is faced from another end or by a new batter: that is shown after a cut, never as a swap on screen.
    if (!opts.newPair) this.pairShown = false;
    else if (!this.pairShown && (this.state === 'batting' || this.state === 'opening' || this.state === 'over-break' || this.state === 'inspect')) this.pairShown = cut = true;
    // Set the batting frame at entry and by the start of the run-up, including after field inspection.
    // A cut (not a glide) into the celebration: the ball can be 60+ m from the batter, and a spring move that far is a
    // whip pan.
    if ((this.state === 'celebrate' || this.state === 'huddle') && previous !== this.state) cut = true;
    // Any other long move is a cut to another camera too, once: the new shot then moves smoothly.
    // So is a turn to look the other way: gliding there would pass over the batter's head.
    if (this.state !== 'result' && this.state !== 'inspect' && this.ballView === 'follow' && this.clock - this.cutAt > 0.6) {
      const ax = this.look.value.x - this.pos.value.x, az = this.look.value.z - this.pos.value.z, bx = this.wantLook.x - this.wantPos.x, bz = this.wantLook.z - this.wantPos.z;
      const turned = (ax * bx + az * bz) / Math.max(1e-6, Math.hypot(ax, az) * Math.hypot(bx, bz));
      if (this.pos.value.distanceTo(this.wantPos) > CUT_DISTANCE || turned < 0.1) cut = true;
    }
    if (cut) this.cutAt = this.clock;
    if (cut || this.state === 'delivery' || (this.state === 'batting' && (previous === 'lobby' || s.stage === 'runup'))) {
      this.pos.snap(this.wantPos);
      this.look.snap(this.wantLook);
      this.fov = fov;
    } else {
      this.pos.step(this.wantPos, dt);
      this.look.step(this.wantLook, dt);
      this.fov += (fov - this.fov) * Math.min(1, dt * (this.state === 'lofted' ? 3 : 1.6));
    }
    return { position: this.pos.value, look: this.look.value, fov: this.fov };
  }

  private cutAt = -9;
  private shotId = '';
  private shotFocus = false;
  /** This picture is the first of another camera. */
  get justCut() { return this.cutAt === this.clock; }
  /** How far away the subject of a close-up is (m). 0 in any
   * other view, and near the rope, where the boards stand right behind the man. */
  get closeUp(): number {
    const close = this.state === 'celebrate' || this.state === 'huddle' || this.state === 'wicket' || this.state === 'catch' || ((this.state === 'replay' && this.replayShot === 'side' || this.state === 'shot') && this.shotFocus);
    const at = this.look.value, away = this.pos.value.distanceTo(at);
    return close && away < 14 && ropeScale(at.x, at.z) < .78 ? away : 0;
  }
  /** The batters stand where the next ball finds them (see `newPair`). */
  pairShown = false;
  private readonly thrownFrom = new THREE.Vector3();

  /**
   * The camera that goes where the ball goes: behind it, on the line from the bat, high enough to see the fielders, and
   * further back as the ball travels. A ball in the air is looked at from lower down, against the stands. Returns the zoom.
   */
  private follow(subject: THREE.Vector3, air: number, near = 0): number {
    const dx = subject.x - this.hitFrom.x, dz = subject.z - this.hitFrom.z, dist = Math.hypot(dx, dz);
    if (this.ballView === 'still') {
      const f = this.frame, h = Math.sign(this.wantPos.x) || 1;
      this.wantPos.set(f.pos.x * h, 5.2, f.pos.z + 1.5);
      this.wantLook.copy(subject); this.wantLook.y = Math.max(0.6, subject.y);
      this.look.stiffness = 8;
      return THREE.MathUtils.clamp(52 - dist * 0.42, 24, 52);
    }
    // The line of travel turns gently with the ball (a deflection, a fielder running round).
    if (dist > 5) {
      const k = Math.min(1, 0.06 + 0.5 / dist);
      this.along.lerp(this.raw.set(dx / dist, 0, dz / dist), k * 0.35).normalize();
    }
    const back = near || (air ? THREE.MathUtils.clamp(11 + dist * 0.24, 11, 27) + THREE.MathUtils.clamp((subject.y - 9) * 0.5, 0, 16) : THREE.MathUtils.clamp(9 + dist * 0.2, 9, 20));
    const t = Math.max(-7.5, dist - back);
    this.wantPos.set(this.hitFrom.x + this.along.x * t, 0, this.hitFrom.z + this.along.z * t);
    // Right behind the batter he would hide the ball: start a step to the side.
    const side = THREE.MathUtils.clamp(1 - (t + 7.5) / 12, 0, 1) * 1.6;
    this.wantPos.x += -this.along.z * side; this.wantPos.z += this.along.x * side;
    this.wantPos.y = near ? 2.9 : air ? THREE.MathUtils.clamp(3.4 + subject.y * 0.28 + dist * 0.03, 3.4, 11) : 3.6 + Math.min(4, dist * 0.075);
    // The springs trail a moving target by about 2 / stiffness seconds: aim that far ahead of the ball.
    // It starts to turn softly, then keeps up.
    this.look.stiffness = 5 + 5 * THREE.MathUtils.smoothstep(this.clock - this.hitAt, 0.15, 0.8); this.pos.stiffness = 4.4;
    this.wantLook.copy(subject);
    if (!near) this.wantLook.addScaledVector(this.ballVel, Math.min(0.24, 1.7 / this.look.stiffness));
    this.wantLook.y = near ? subject.y : Math.max(0.5, subject.y * 0.92 + this.ballVel.y * 0.12);
    this.clampField(this.wantLook, -6);
    const away = this.wantPos.distanceTo(subject);
    const zoom = near ? 40 : THREE.MathUtils.clamp(56 - away * 1.05, 27, 48);
    if (!air) return zoom;
    // High in the air: not a ball alone in an empty sky. The picture widens and keeps the stands, and the men running
    // under the catch, at its lower edge with the ball near the top.
    const flat = Math.max(4, Math.hypot(this.wantLook.x - this.wantPos.x, this.wantLook.z - this.wantPos.z));
    const up = Math.atan2(this.wantLook.y - this.wantPos.y, flat) * 180 / Math.PI, high = THREE.MathUtils.smoothstep(up, 9, 20);
    const wide = THREE.MathUtils.clamp(up + 17, 46, 68), tilt = Math.min(62, up + 9 - Math.min(wide, this.fov + 3) / 2) * Math.PI / 180;
    this.wantLook.y += (this.wantPos.y + flat * Math.tan(tilt) - this.wantLook.y) * high;
    return zoom + (wide - zoom) * high;
  }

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
