/**
 * Kinematic live-bat contact (Physics V2).
 *
 * The tracked bat is a rigid body known only at camera sample times. Between two trusted samples the grip is linearly
 * interpolated and the blade DIRECTION is slerped (so the bat keeps its true length while rotating). The collider is the
 * visible bat: a gloved-handle capsule plus a blade box whose dimensions match `public/assets/equipment.glb` (see
 * BAT_GEOMETRY and tests/batContact.test.ts). The bat face orientation (roll about the handle) is NOT measured by the
 * pose model; it is ESTIMATED: the face leads the swing when the bat moves, otherwise it faces the bowler.
 *
 * Contact is a continuous sweep with adaptive sub-steps plus bisection, so the earliest contact time is found and fast
 * swings cannot tunnel. The response is an impulse model with a contact-position dependent coefficient of restitution
 * and effective bat mass, Coulomb friction and ball spin. Pure functions; the engine owns state and timing.
 *
 * Coordinates: metres, y up, the bowler is toward -z, the striker's stumps are at z = +10.06.
 */
import { BALL_RADIUS } from './config';
import type { Point, Quat } from './physics';

export interface BatSample { t: number; grip: Point; tip: Point; trusted: boolean }
export interface BallSample { t: number; position: Point; velocity: Point }

export type ContactRegion =
  | 'sweet-spot' | 'upper-blade' | 'lower-blade' | 'toe' | 'inside-edge' | 'outside-edge' | 'back' | 'handle';

export interface LiveHit {
  t: number;
  /** Ball centre at contact. */
  point: Point;
  /** Closest point on the bat surface at contact. */
  surface: Point;
  /** Bat velocity at the contact point (clamped to MAX_BAT_SPEED). */
  batVelocity: Point;
  /** Distance of the contact along the bat from the grip (m). */
  along: number;
  /** Legacy: contact position as a fraction of the grip->toe length. */
  s: number;
  /** Ball centre minus the closest bat surface point (m). */
  offset: Point;
  /** Unit contact normal (bat -> ball). */
  normal: Point;
  /** Estimated unit face normal of the blade at contact. */
  face: Point;
  /** Unit bat axis (grip -> toe) at contact. */
  axis: Point;
  region: ContactRegion;
  /** Grip position at contact (m). */
  grip: Point;
}

/** Collider dimensions use the rounded willow blade measurements from equipment.glb. The visible blade runs from
 * -0.780 to -0.126 m along local Y, spans 0.108 m and has a bounding depth of 0.064 m. The grip pivot is at +0.06 m. */
export const BAT_GEOMETRY = {
  /** Handle top (above the hands) to grip point, along the bat. */
  handleTop: -0.12,
  /** Grip point to the blade shoulder. */
  shoulder: 0.19,
  /** Grip point to the toe. */
  toe: 0.84,
  /** Half the blade width (m). Law 5 maximum width is 108 mm. */
  halfWidth: 0.054,
  /** Half the blade depth used for the collider (m). */
  halfDepth: 0.03,
  /** Gloved handle radius (m). */
  handleRadius: 0.032,
  /** Sweet-spot centre along the bat (about 18 cm from the toe) and its half-length. */
  sweetCentre: 0.66,
  sweetHalf: 0.08,
} as const;

/** Legacy names kept for callers. */
export const BAT_HALF_WIDTH = BAT_GEOMETRY.halfWidth;
export const BLADE_START = BAT_GEOMETRY.shoulder / BAT_GEOMETRY.toe;
/** Fastest believable bat speed at the contact point (m/s); faster readings are tracking noise. */
export const MAX_BAT_SPEED = 35;
/** Upper bound on the ball's exit speed (m/s); elite hitting peaks near 45 m/s. */
export const MAX_EXIT_SPEED = 46;
/**
 * Intrinsic ball-on-blade coefficient of restitution in the sweet zone. Rod Cross (physics.sydney.edu.au/~cross/
 * cricket.html): a cricket ball on a rigid plate rebounds with COR 0.58; on a blade, vibration takes more energy away
 * from the node region (about 150 mm from the toe), so 0.55 there, falling toward the shoulder.
 */
export const RESTITUTION = 0.55;
/** Contact assistance (Easy mode) widens the effective bat by at most this much (m). */
export const MAX_ASSIST = 0.2;
export const BALL_MASS = 0.16;
/**
 * Free-bat rigid body (Rod Cross, BAT-BALL-COLLISIONS: 1/Me = 1/M + b^2/I_cm, b = impact distance from the centre of
 * mass; the 1 ms contact is too short for the grip to matter): mass, centre of mass along the bat from the grip, moment
 * of inertia about the centre of mass. Chosen so the apparent COR of a still bat (e_A, rebound / incident speed)
 * matches Cross's measurements: ~0.1 near the toe, ~0.3 halfway up the blade, ~0.2 for a typical impact (a 100 km/h
 * ball rebounds ~20 km/h). The former pivot-about-the-hands model (I/d^2) gave e_A ~0.11 at the sweet spot, ~0.03 mid-
 * blade and below zero near the toe.
 */
export const BAT_MASS = 1.2;
export const BAT_CM_ALONG = 0.42;
export const BAT_INERTIA_CM = 0.104;
const FRICTION = 0.35;
/** Largest spatial step allowed between collision tests (m). */
const SWEEP_RESOLUTION = 0.012;
const MAX_SUBSTEPS = 4000;

// ---------- small vector helpers (allocation is fine here: contact runs a few hundred times per delivery) ----------
const v = (x: number, y: number, z: number): Point => ({ x, y, z });
const add = (a: Point, b: Point): Point => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Point, b: Point): Point => v(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: Point, s: number): Point => v(a.x * s, a.y * s, a.z * s);
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point, b: Point): Point => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a: Point) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Point, fallback: Point = v(0, -1, 0)): Point => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : { ...fallback }; };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpP = (a: Point, b: Point, k: number): Point => v(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Spherical interpolation between two unit vectors. */
export function slerpDir(a: Point, b: Point, k: number): Point {
  const c = clamp(dot(a, b), -1, 1);
  const angle = Math.acos(c);
  if (angle < 1e-5) return norm(lerpP(a, b, k), a);
  if (Math.PI - angle < 1e-4) return norm(lerpP(a, b, k), a); // antipodal: no unique path, fall back
  const s = Math.sin(angle);
  return add(mul(a, Math.sin((1 - k) * angle) / s), mul(b, Math.sin(k * angle) / s));
}

/** Blade direction of a sample (grip -> tip), unit length. */
export const sampleDir = (s: BatSample): Point => norm(sub(s.tip, s.grip));

/**
 * Bat at time t between two samples: grip lerped, direction slerped, tip rebuilt at the true toe distance.
 * The returned tip is the toe of the visible bat (BAT_GEOMETRY.toe from the grip).
 */
export function batAt(a: BatSample, b: BatSample, t: number): { grip: Point; tip: Point; dir: Point } {
  const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
  const grip = lerpP(a.grip, b.grip, k);
  const dir = slerpDir(sampleDir(a), sampleDir(b), k);
  return { grip, tip: add(grip, mul(dir, BAT_GEOMETRY.toe)), dir };
}

/** Angular velocity (rad/s) that rotates sample a's blade direction into sample b's. */
export function angularVelocity(a: BatSample, b: BatSample): Point {
  const dt = b.t - a.t;
  if (dt <= 0) return v(0, 0, 0);
  const da = sampleDir(a), db = sampleDir(b);
  const axis = cross(da, db), s = len(axis);
  if (s < 1e-9) return v(0, 0, 0);
  const angle = Math.atan2(s, dot(da, db));
  return mul(axis, angle / (s * dt));
}

/** Bat speed (m/s, perpendicular to the blade at the sweet spot) over which the face turns from the bowler to the
 * direction of motion. */
export const FACE_BLEND = [0.5, 4] as const;
/**
 * Estimated face normal: perpendicular to the bat axis. A still or slowly moving bat faces the bowler (-z); a swinging
 * bat faces its direction of motion at the sweet spot; in between the two blend smoothly. (It switched abruptly at
 * 1.5 m/s, so a push at 1.4 or 1.6 m/s sent the ball in very different directions.) An estimate: the pose model does
 * not measure bat roll.
 */
export function estimateFace(dir: Point, sweetVelocity: Point): Point {
  const perp = sub(sweetVelocity, mul(dir, dot(sweetVelocity, dir)));
  const sp = len(perp);
  const toward = v(0, 0, -1);
  let still = sub(toward, mul(dir, dot(toward, dir)));
  if (len(still) <= 1e-3) { const side = v(1, 0, 0); still = sub(side, mul(dir, dot(side, dir))); }
  still = norm(still);
  if (sp < 1e-6) return still;
  const k = clamp((sp - FACE_BLEND[0]) / (FACE_BLEND[1] - FACE_BLEND[0]), 0, 1), w = k * k * (3 - 2 * k);
  const blended = add(mul(still, 1 - w), mul(perp, w / sp));
  // Opposite directions (pulling the bat back toward the keeper) would cancel: then the motion decides.
  return len(blended) > 1e-3 ? norm(blended) : norm(perp);
}

export interface BatFrame { grip: Point; dir: Point; face: Point }

export interface Closest { distance: number; surface: Point; along: number; region: ContactRegion; normal: Point }

/** Physics plan step 5: the face's flat part ends this far from the blade's centre line (m); beyond it the blade rounds
 * off toward the edge (halfWidth, 54 mm). */
export const EDGE_ROUND_START = 0.045;

/**
 * Contact normal on the face side of the blade (physics plan step 5): the face normal for a ball centred within
 * EDGE_ROUND_START of the centre line; beyond it, turned round the edge about the bat axis, up to 90 deg at the edge
 * (a ball centred at or beyond the edge glances off sideways). `w` is the ball centre's signed offset across the face.
 */
export function edgeTurnedNormal(face: Point, width: Point, w: number): Point {
  const a = Math.abs(w);
  if (a <= EDGE_ROUND_START) return { ...face };
  const t = Math.min(1, (a - EDGE_ROUND_START) / (BAT_GEOMETRY.halfWidth - EDGE_ROUND_START)), ang = t * Math.PI / 2;
  return norm(add(mul(face, Math.cos(ang)), mul(width, Math.sign(w) * Math.sin(ang))), face);
}

/**
 * Signed distance from a point (ball centre) to the bat surface (blade box + handle capsule), the closest surface point
 * and the contact region. `hand` decides which blade edge is the inside edge (+1 right-handed, -1 left-handed).
 */
export function closestOnBat(frame: BatFrame, p: Point, hand: 1 | -1 = 1): Closest {
  const g = BAT_GEOMETRY;
  const { grip, dir, face } = frame;
  const width = cross(dir, face);
  const rel = sub(p, grip);
  const l = dot(rel, dir), w = dot(rel, width), d = dot(rel, face);
  // Blade box.
  const bl = clamp(l, g.shoulder, g.toe), bw = clamp(w, -g.halfWidth, g.halfWidth), bd = clamp(d, -g.halfDepth, g.halfDepth);
  const bladeSurface = add(grip, add(mul(dir, bl), add(mul(width, bw), mul(face, bd))));
  const inside = l >= g.shoulder && l <= g.toe && Math.abs(w) <= g.halfWidth && Math.abs(d) <= g.halfDepth;
  let bladeDist = len(sub(p, bladeSurface));
  if (inside) bladeDist = -Math.min(g.halfWidth - Math.abs(w), g.halfDepth - Math.abs(d), l - g.shoulder, g.toe - l);
  // Handle capsule (gloves on the handle count as the bat).
  const hl = clamp(l, g.handleTop, g.shoulder);
  const axisPoint = add(grip, mul(dir, hl));
  const radial = sub(p, axisPoint), rl = len(radial);
  const handleDist = rl - g.handleRadius;
  if (handleDist < bladeDist) {
    const n = norm(radial, face);
    return { distance: handleDist, surface: add(axisPoint, mul(n, g.handleRadius)), along: hl, region: 'handle', normal: n };
  }
  let region: ContactRegion;
  // Ball centre beyond the blade's width: the contact is on an edge (including the face/edge corner).
  const edgeSide = Math.abs(w) > g.halfWidth + 1e-9;
  if (edgeSide) {
    // Which edge: the one whose outward direction points to the batter's leg side is the inside edge.
    const out = mul(width, Math.sign(w) || 1);
    region = out.x * hand < 0 ? 'inside-edge' : 'outside-edge';
  } else if (d < -g.halfDepth) region = 'back';
  else if (l >= g.toe - 0.045) region = 'toe';
  else if (Math.abs(bl - g.sweetCentre) <= g.sweetHalf) region = 'sweet-spot';
  else if (bl < g.sweetCentre) region = 'upper-blade';
  else region = 'lower-blade';
  const n = region === 'back' || d < 0 || l > g.toe ? (inside ? face : norm(sub(p, bladeSurface), face)) : edgeTurnedNormal(face, width, w);
  return { distance: bladeDist, surface: bladeSurface, along: bl, region, normal: n };
}

function ballAtTime(balls: readonly BallSample[], t: number): { position: Point; velocity: Point } | null {
  if (balls.length < 2 || t < balls[0].t - 1e-9 || t > balls[balls.length - 1].t + 1e-9) return null;
  let i = 1;
  while (i < balls.length - 1 && balls[i].t < t) i++;
  const p0 = balls[i - 1], p1 = balls[i];
  const k = p1.t > p0.t ? clamp((t - p0.t) / (p1.t - p0.t), 0, 1) : 0;
  return { position: lerpP(p0.position, p1.position, k), velocity: p0.velocity };
}

export interface SweepOptions { assist?: number; hand?: 1 | -1 }

type BladeCast = (from: Point, to: Point) => { fraction: number; normal: Point; surface: Point } | null;
export type BatCcdDisagreement = { analyticTime: number | null; joltTime: number | null };

function batMotion(a: BatSample, b: BatSample) {
  const omega = angularVelocity(a, b);
  const gripVel = mul(sub(b.grip, a.grip), 1 / (b.t - a.t));
  const frameAt = (t: number): BatFrame & { tip: Point } => {
    const bat = batAt(a, b, t);
    const sweetVel = add(gripVel, cross(omega, mul(bat.dir, BAT_GEOMETRY.sweetCentre)));
    return { grip: bat.grip, dir: bat.dir, tip: bat.tip, face: estimateFace(bat.dir, sweetVel) };
  };
  return { omega, gripVel, frameAt };
}

/** The local Y axis points from the grip towards the toe. */
export function batBodyPose(a: BatSample, b: BatSample, length: number): { centre: Point; rotation: Quat } {
  const { grip, dir, face } = batMotion(a, b).frameAt(b.t);
  const side = cross(dir, face);
  const trace = side.x + dir.y + face.z;
  let rotation: Quat;
  // Quaternion from the three columns of the rotation matrix.
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    rotation = { x: (dir.z - face.y) / s, y: (face.x - side.z) / s, z: (side.y - dir.x) / s, w: s / 4 };
  } else if (side.x > dir.y && side.x > face.z) {
    const s = 2 * Math.sqrt(1 + side.x - dir.y - face.z);
    rotation = { x: s / 4, y: (dir.x + side.y) / s, z: (face.x + side.z) / s, w: (dir.z - face.y) / s };
  } else if (dir.y > face.z) {
    const s = 2 * Math.sqrt(1 + dir.y - side.x - face.z);
    rotation = { x: (dir.x + side.y) / s, y: s / 4, z: (face.y + dir.z) / s, w: (face.x - side.z) / s };
  } else {
    const s = 2 * Math.sqrt(1 + face.z - side.x - dir.y);
    rotation = { x: (face.x + side.z) / s, y: (face.y + dir.z) / s, z: s / 4, w: (side.y - dir.x) / s };
  }
  return { centre: add(grip, mul(dir, BAT_GEOMETRY.toe - length / 2)), rotation };
}

/** Cast in the blade's moving frame, subdividing rotation. Each cast is continuous for the relative chord. */
export function sweepBladeCcd(a: BatSample, b: BatSample, balls: readonly BallSample[], hand: 1 | -1, cast: BladeCast): LiveHit | null {
  if (!a.trusted || !b.trusted || b.t <= a.t || balls.length < 2) return null;
  const { omega, gripVel, frameAt } = batMotion(a, b);
  const bladeCentre = (BAT_GEOMETRY.shoulder + BAT_GEOMETRY.toe) / 2;
  const local = (frame: BatFrame, point: Point) => {
    const delta = sub(point, frame.grip);
    return v(dot(delta, cross(frame.dir, frame.face)), dot(delta, frame.dir) - bladeCentre, dot(delta, frame.face));
  };
  for (let i = 1; i < balls.length; i++) {
    const lo = Math.max(a.t, balls[i - 1].t), hi = Math.min(b.t, balls[i].t);
    if (hi <= lo) continue;
    const first = ballAtTime(balls, lo)!, last = ballAtTime(balls, hi)!;
    const frame = frameAt(lo);
    if (len(sub(first.position, frame.grip)) > BAT_GEOMETRY.toe + BALL_RADIUS + 0.07
        + len(sub(last.position, first.position)) + len(gripVel) * (hi - lo)) continue;
    const count = Math.max(1, Math.ceil(len(omega) * (hi - lo) / 0.025));
    let before = local(frame, first.position);
    for (let j = 1; j <= count; j++) {
      const t = lerp(lo, hi, j / count);
      const after = local(frameAt(t), ballAtTime(balls, t)!.position);
      const hit = cast(before, after);
      before = after;
      if (!hit) continue;
      const at = lerp(lo, hi, (j - 1 + hit.fraction) / count);
      const ball = ballAtTime(balls, at)!;
      const frame = frameAt(at);
      const c = closestOnBat(frame, ball.position, hand);
      // Reject a false touch caused by linearizing the rotation between poses.
      if (c.region === 'handle' || c.distance > BALL_RADIUS + 0.0005) continue;
      const side = cross(frame.dir, frame.face);
      const worldVector = (p: Point) => add(mul(side, p.x), add(mul(frame.dir, p.y), mul(frame.face, p.z)));
      c.surface = add(frame.grip, worldVector({ ...hit.surface, y: hit.surface.y + bladeCentre }));
      // Face and edges: the plan's edge-rounding rule (closestOnBat); the back of the blade keeps the mesh normal.
      if (c.region === 'back') c.normal = norm(worldVector(hit.normal), c.normal);
      return buildHit(at, { c, ball, frame }, gripVel, omega);
    }
  }
  return null;
}

export function crossCheckContact(a: BatSample, b: BatSample, balls: readonly BallSample[], options: Required<SweepOptions>,
  cast: BladeCast, log?: (event: BatCcdDisagreement) => void): LiveHit | null {
  const analytic = sweepContact(a, b, balls, { hand: options.hand });
  const jolt = sweepBladeCcd(a, b, balls, options.hand, cast);
  if (analytic?.region !== 'handle' && (analytic && jolt ? Math.abs(analytic.t - jolt.t) > 0.001 : !!analytic !== !!jolt)) {
    log?.({ analyticTime: analytic?.t ?? null, joltTime: jolt?.t ?? null });
  }
  return analytic ?? jolt ?? (options.assist > 0 ? sweepContact(a, b, balls, options) : null);
}

/**
 * Earliest contact between the bat swept from sample a to b and the ball (piecewise-linear through `balls`) in the
 * window shared by both. Adaptive sub-steps keep every relative displacement below SWEEP_RESOLUTION, then bisection
 * refines the first touching time, so a 35 m/s bat and a 45 m/s ball cannot tunnel between camera samples.
 */
export function sweepContact(a: BatSample, b: BatSample, balls: readonly BallSample[], assistOrOptions: number | SweepOptions = 0): LiveHit | null {
  const opts: SweepOptions = typeof assistOrOptions === 'number' ? { assist: assistOrOptions } : assistOrOptions;
  if (!a.trusted || !b.trusted || b.t <= a.t || balls.length < 2) return null;
  // With assist, a real contact (the true bat touches the ball in this interval) wins, edge or not; the widened bat only
  // turns a genuine near-miss into a hit (met on the face: assistedFace).
  if ((opts.assist ?? 0) > 0) { const real = sweepContact(a, b, balls, { ...opts, assist: 0 }); if (real) return real; }
  const t0 = Math.max(a.t, balls[0].t), t1 = Math.min(b.t, balls[balls.length - 1].t);
  if (t1 <= t0) return null;
  const hand = opts.hand ?? 1;
  const reach = BALL_RADIUS + clamp(opts.assist ?? 0, 0, MAX_ASSIST);
  const { omega, gripVel, frameAt } = batMotion(a, b);
  // Worst-case relative speed: toe speed (linear + rotational) plus the fastest ball segment.
  let ballSpeed = 0;
  for (let i = 1; i < balls.length; i++) {
    const dt = balls[i].t - balls[i - 1].t;
    if (dt > 0) ballSpeed = Math.max(ballSpeed, len(sub(balls[i].position, balls[i - 1].position)) / dt);
  }
  const toeSpeed = len(gripVel) + len(omega) * BAT_GEOMETRY.toe;
  const n = clamp(Math.ceil((toeSpeed + ballSpeed) * (t1 - t0) / SWEEP_RESOLUTION), 2, MAX_SUBSTEPS);
  const gap = (t: number) => {
    const ball = ballAtTime(balls, t);
    if (!ball) return null;
    const frame = frameAt(t);
    const c = closestOnBat(frame, ball.position, hand);
    return { value: c.distance - reach, c, ball, frame };
  };
  let prevT = t0;
  let prev = gap(t0);
  if (prev && prev.value <= 0) return buildHit(t0, assistedFace(prev, opts.assist ?? 0), gripVel, omega);
  for (let i = 1; i <= n; i++) {
    const t = lerp(t0, t1, i / n);
    const cur = gap(t);
    if (cur && cur.value <= 0) {
      // Bisect between the last separated time and this touching time.
      let lo = prevT, hi = t, best = cur;
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2, g = gap(mid);
        if (g && g.value <= 0) { hi = mid; best = g; } else lo = mid;
      }
      // Assisted first touch (no real contact in this interval, see above): if the ball is still closing on the bat at
      // the end of the interval, a real contact may come in the next one; wait for it (that interval starts inside
      // the widened bat and resolves there).
      if ((opts.assist ?? 0) > 0) {
        const end = gap(t1), before = gap(t1 - Math.min(0.004, (t1 - t0) / 4));
        if (end && before && end.value < before.value - 1e-6) return null;
      }
      return buildHit(hi, assistedFace(best, opts.assist ?? 0), gripVel, omega);
    }
    prevT = t; prev = cur;
  }
  return null;
}

/**
 * Easy-mode assist (Playability V4): when the widened bat is the only reason for the contact (the ball's centre is
 * more than a ball radius from the real bat) and the nearest real surface is an EDGE, the ball would glance off that
 * edge toward the keeper / slips, so an assisted near-miss beside the blade became a thin edge. An assisted contact
 * beside the blade is resolved on the FACE instead, at the same point along the blade; a ball that truly meets the
 * edge (within a ball radius) stays an edge.
 */
function assistedFace<G extends { c: Closest; ball: { position: Point }; frame: BatFrame }>(g: G, assist: number): G {
  const { c } = g;
  // Reached only with assist (sweepContact already returned any real contact): beside the blade -> the face.
  if (assist <= 0 || (c.region !== 'inside-edge' && c.region !== 'outside-edge')) return g;
  const b = BAT_GEOMETRY, along = c.along;
  const region: ContactRegion = along >= b.toe - 0.045 ? 'toe' : Math.abs(along - b.sweetCentre) <= b.sweetHalf ? 'sweet-spot' : along < b.sweetCentre ? 'upper-blade' : 'lower-blade';
  // Only a ball on the FACE side of the blade: one passing behind it is never turned into a clean hit off the back.
  const toBall = sub(g.ball.position, c.surface), face = g.frame.face;
  if (toBall.x * face.x + toBall.y * face.y + toBall.z * face.z < 0) return g;
  return { ...g, c: { ...c, region, normal: face } };
}

function buildHit(
  t: number,
  g: { c: Closest; ball: { position: Point; velocity: Point }; frame: BatFrame },
  gripVel: Point,
  omega: Point,
): LiveHit {
  const { c, ball, frame } = g;
  let batVelocity = add(gripVel, cross(omega, sub(c.surface, frame.grip)));
  const sp = len(batVelocity);
  if (sp > MAX_BAT_SPEED) batVelocity = mul(batVelocity, MAX_BAT_SPEED / sp); // noisy tracking cannot create huge impulses
  return {
    t,
    point: { ...ball.position },
    surface: c.surface,
    batVelocity,
    along: c.along,
    s: c.along / BAT_GEOMETRY.toe,
    offset: sub(ball.position, c.surface),
    normal: c.normal,
    face: frame.face,
    axis: frame.dir,
    region: c.region,
    grip: frame.grip,
  };
}

export type LiveQuality = 'edge' | 'good' | 'perfect';

/** Coefficient of restitution at a contact: peaks at the sweet spot, falls toward toe and handle, lower on edges. */
export function restitutionAt(region: ContactRegion, along: number): number {
  if (region === 'handle') return 0.12;
  const g = BAT_GEOMETRY;
  // Continuous: highest in the sweet zone, losing up to 35 % toward the shoulder / splice (blade vibration).
  let e = Math.max(0.18, RESTITUTION * (1 - 0.35 * Math.min(1, ((along - g.sweetCentre) / 0.35) ** 2)));
  if (region === 'inside-edge' || region === 'outside-edge') e *= 0.7;
  if (region === 'back') e *= 0.6;
  return e;
}

/** Moment of inertia of the bat about its long axis (kg m^2): a 1.2 kg blade 108 x ~50 mm treated as a rectangular
 * section, m (w^2 + d^2) / 12 = 1.2 (0.108^2 + 0.05^2) / 12 ~ 0.0014 (estimate; not a measured bat). */
export const BAT_INERTIA_LONG = 0.0014;

/**
 * Effective bat mass at a point `along` the bat from the grip and `lateral` metres across the face from the long axis
 * (kg): free rigid body, Cross's 1/Me = 1/M + b^2/I + c^2/I_long. An off-centre hit across the face also twists the
 * bat about its long axis, so it gives less: at 4 cm from the centre line the sweet-spot effective mass falls from
 * ~0.72 to ~0.40 kg (a mishit toward the edge loses pace without any scripted penalty).
 */
export function effectiveBatMass(along: number, lateral = 0): number {
  const b = along - BAT_CM_ALONG;
  return 1 / (1 / BAT_MASS + (b * b) / BAT_INERTIA_CM + (lateral * lateral) / BAT_INERTIA_LONG);
}

/** Distance across the face (m) of a contact from the bat's long axis (perpendicular to the axis and the normal). */
export function lateralOffset(hit: Pick<LiveHit, 'surface' | 'grip' | 'axis' | 'along' | 'normal'>): number {
  const r = sub(hit.surface, add(hit.grip, mul(hit.axis, hit.along)));
  const rn = dot(r, hit.normal), ra = dot(r, hit.axis);
  return Math.min(BAT_GEOMETRY.halfWidth, Math.sqrt(Math.max(0, dot(r, r) - rn * rn - ra * ra)));
}

/** Apparent COR of a still bat at a point (rebound / incident speed, normal impact): e_A = (e - m/Me) / (1 + m/Me). */
export function apparentCor(region: ContactRegion, along: number): number {
  const r = BALL_MASS / effectiveBatMass(along);
  return (restitutionAt(region, along) - r) / (1 + r);
}

export interface ImpactResult {
  velocity: Point;
  spin: Point;
  quality: LiveQuality;
  region: ContactRegion;
  restitution: number;
  effectiveMass: number;
  normal: Point;
}

/**
 * Impulse response of the ball to the bat. Inputs: the hit (contact point, normal, bat point velocity, region), the
 * incoming ball velocity and spin. Normal impulse with restitution e and the reduced mass of ball and effective bat;
 * tangential Coulomb friction limited to the impulse that stops sliding; spin change from the tangential impulse.
 * `timingQuality` only labels a clean face contact ('perfect' vs 'good'); it never changes the physics.
 */
export function respond(hit: LiveHit, ballVelocity: Point, ballSpin: Point = v(0, 0, 0), timingQuality: LiveQuality = 'good'): ImpactResult {
  const n = hit.normal;
  const e = restitutionAt(hit.region, hit.along);
  const mEff = effectiveBatMass(hit.along, hit.region === 'handle' ? 0 : lateralOffset(hit));
  const reduced = 1 / (1 / BALL_MASS + 1 / mEff);
  const r = mul(n, -BALL_RADIUS); // ball centre -> contact point
  const ballPoint = add(ballVelocity, cross(ballSpin, r));
  const rel = sub(ballPoint, hit.batVelocity);
  const vn = dot(rel, n);
  let velocity = { ...ballVelocity };
  let spin = { ...ballSpin };
  if (vn < 0) {
    const j = -(1 + e) * vn * reduced;
    velocity = add(velocity, mul(n, j / BALL_MASS));
    const vt = sub(rel, mul(n, vn)), vtl = len(vt);
    if (vtl > 1e-6) {
      const tHat = mul(vt, 1 / vtl);
      // Impulse that would make a solid sphere roll on the bat surface: (2/7) m |vt| (reduced-mass form).
      const jt = Math.min(FRICTION * j, (2 / 7) * vtl * reduced);
      velocity = sub(velocity, mul(tHat, jt / BALL_MASS));
      const inertia = 0.4 * BALL_MASS * BALL_RADIUS * BALL_RADIUS;
      spin = add(spin, mul(cross(r, mul(tHat, -jt)), 1 / inertia));
    }
  }
  // Already separating along the normal (vn >= 0, e.g. a trailing graze): no impulse. Stage 5.2: the old "light
  // deflection" pushed a separating ball and could raise its speed relative to the bat (x1.40 measured by the
  // batting52 stress test), which a contact cannot do.
  const speed = len(velocity);
  // Clamp with a hair of margin so rounding cannot leave the result a few ulps above the cap.
  if (speed > MAX_EXIT_SPEED) velocity = mul(velocity, (MAX_EXIT_SPEED * (1 - 1e-12)) / speed);
  const spinMag = len(spin);
  if (spinMag > 300) spin = mul(spin, 300 / spinMag); // ~2900 rpm cap: well above anything a bat imparts
  const clean = hit.region === 'sweet-spot' || hit.region === 'lower-blade';
  const quality: LiveQuality = !clean ? (hit.region === 'upper-blade' ? 'good' : 'edge') : timingQuality;
  return { velocity, spin, quality: hit.region === 'upper-blade' && hit.along < 0.32 ? 'edge' : quality, region: hit.region, restitution: e, effectiveMass: mEff, normal: n };
}
