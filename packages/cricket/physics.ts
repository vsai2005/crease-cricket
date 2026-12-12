/**
 * Ball simulation (Physics V2). One authoritative model used for deliveries, struck balls, throws and predictions.
 *
 * Units SI. Coordinates: metres, y up; bowler end toward -z, striker's stumps at z = +WICKET_Z; for a right-handed
 * batter +x is the off side.
 *
 * Forces in flight (documented simplified aerodynamic model; no CFD at runtime):
 *  - gravity;
 *  - quadratic drag, Cd = 0.36 (wind-tunnel range for used cricket balls ~0.3-0.45);
 *  - Magnus lift from spin, C_L = min(0.2, 0.6 * S_perp) with S_perp = R|w x v_hat|/|v|,
 *    where v_hat is the direction of air-relative velocity;
 *  - seam side force (swing), C_S = 0.25 * sin(2 * seamAngle) * f(v, wear): conventional swing toward the side the
 *    seam points, fading at high speed; reverse swing (opposite direction) above a critical speed that falls as the
 *    ball wears (new ball ~36 m/s, old ball ~30 m/s). Swing acts only before the first bounce.
 * Bounce: surface restitution on the vertical component, Coulomb friction impulse at the contact point (this is what
 * turns a spinning ball and what slows / skids it), a seam kick off the pitch for seam deviation and a small seeded
 * roughness. Rolling: rolling resistance plus drag until the ball stops naturally.
 */
import {
  BALL_PHYSICS, BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z, RELEASE_HEIGHT, RELEASE_TIME,
  RELEASE_Z, RULES, STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z, BAIL_HALF, BAIL_RADIUS, BAIL_X, BAIL_Y, STUMP_RADIUS,
  STUMP_SPACING, ROPE_HEIGHT, ROPE_TUBE_RADIUS, ropeDistance,
  type Difficulty,
} from './config';
import { OUTFIELDS, PITCHES, onPitchStrip, type SurfaceProfile } from './surfaces';
import { footmarkDepthAt } from './footmarks';

export const DELIVERY_TYPES = ['inswing', 'outswing', 'seam', 'straight'] as const;
export type DeliveryType = typeof DELIVERY_TYPES[number];

export type Point = { x: number; y: number; z: number };
export type Quat = { x: number; y: number; z: number; w: number };

export type Ball = {
  position: Point;
  velocity: Point;
  /** Angular velocity (rad/s). */
  spin: Point;
  /** Visual + seam orientation; integrated from `spin`. */
  orientation: Quat;
  grounded: boolean;
  bounces: number;
  /** Legacy swing scalar (signed side-force coefficient); used when seamAngle is 0. */
  swing: number;
  /** Legacy extra lateral speed at the first pitch bounce (m/s). Use seamKick for new code. */
  pitchDeviation: number;
  /** Seam angle to the flight path in the horizontal plane (rad, + = seam points toward +x). */
  seamAngle: number;
  /** Ball wear 0 (new) .. 1 (old, rough): lowers the reverse-swing critical speed. */
  wear: number;
  /** Physics plan step 2: this delivery's conventional swing coefficient at the ideal seam angle (drawn per ball from
   * the seeded RNG, swingDraw). Default SWING_CS_DEFAULT. */
  swingCs: number;
  /** Seam kick for the first pitch bounce (-1..1), chosen at release (seeded): which way and how far (of
   * SEAM_ROTATION_MAX) the seam turns the bounce friction. */
  seamKick: number;
  /** Physics plan step 3: pitch wear 0 (fresh) .. 1 (worn) at this delivery: more grip, more variable bounce. */
  pitchWear: number;
  /** Seeded per-bounce roughness source; advanced at each bounce. */
  roughSeed: number;
  pitch: SurfaceProfile;
  outfield: SurfaceProfile;
  /** True once the ball stopped completely. */
  stopped: boolean;
  /** Air velocity (wind, m/s). Drag, Magnus lift and swing act on the ball's velocity RELATIVE to the air. */
  wind: Point;
};

export type Delivery = {
  origin: Point;
  velocity: Point;
  speed: number;
  contactTime: number;
  lastContactTime: number;
  lateWindow: number;
  type: DeliveryType;
  swing: number;
  pitchDeviation: number;
};

export type WicketCast = (from: Point, to: Point) => number | null;

export const WICKET_CENTER: Readonly<Point> = { x: 0, y: WICKET_HEIGHT / 2, z: WICKET_Z };
// Include the ball radius in the proxy so both backends cast the same swept volume.
export const WICKET_EXTENTS: Readonly<Point> = {
  x: WICKET_WIDTH / 2 + BALL_RADIUS,
  y: WICKET_HEIGHT / 2 + BALL_RADIUS,
  z: 0.014 + BALL_RADIUS,
};
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const BALL_AREA = Math.PI * BALL_RADIUS * BALL_RADIUS;
/** rho * A / (2 m): multiply by a coefficient and |v|^2 to get an acceleration. */
export const AERO_FACTOR = (BALL_PHYSICS.airDensity * BALL_AREA) / (2 * BALL_PHYSICS.mass);
const DRAG_FACTOR = AERO_FACTOR * BALL_PHYSICS.dragCoefficient;
/** I = k m R^2. Physics plan step 3 suggested k = 0.35 (est.); kept at 0.4 (solid sphere): with 0.35, even the plan's
 * lowest bounce friction (0.25) left a 130 km/h good-length ball spinning ~20 % above its calibrated post-bounce spin.
 * Sets the rolling limit of a bounce, v' = (v + k R w) / (1 + k), and the spin-up while skidding. */
export const BALL_INERTIA_FACTOR = 0.4;
/** Seam deviation off the pitch: the friction direction turns by up to this, scaled by moisture. The plan's 3 deg (est.)
 * moved a seaming good-length ball 0.6 m instead of the calibrated ~0.96 m at the crease; tuned to 8 deg. */
export const SEAM_ROTATION_MAX = 12 * Math.PI / 180;
const STOP_SPEED = 0.06;

export type LaunchAngles = {
  /** Horizontal angle in degrees: 0 = toward bowler (-z), positive = off side, negative = leg side. */
  horizontalAngleDeg: number;
  /** Elevation angle in degrees above horizontal. */
  elevationDeg: number;
  /** Launch speed in m/s. */
  speed: number;
};

/** Spherical interpolation between unit quaternions (shortest arc). */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  let c = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let ka: number, kb: number;
  if (c > 0.9995) { ka = 1 - t; kb = t; } else { const th = Math.acos(c), s = Math.sin(th); ka = Math.sin((1 - t) * th) / s; kb = Math.sin(t * th) / s; }
  const x = a.x * ka + bx * kb, y = a.y * ka + by * kb, z = a.z * ka + bz * kb, w = a.w * ka + bw * kb, n = Math.hypot(x, y, z, w) || 1;
  return { x: x / n, y: y / n, z: z / n, w: w / n };
}

export function copyPoint(out: Point, source: Point): Point {
  out.x = source.x;
  out.y = source.y;
  out.z = source.z;
  return out;
}

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

export function resetBall(
  ball: Ball,
  position: Point,
  velocity: Point,
  swing = 0,
  pitchDeviation = 0,
  spin?: Point,
): Ball {
  copyPoint(ball.position, position);
  copyPoint(ball.velocity, velocity);
  if (spin) copyPoint(ball.spin, spin); else { ball.spin.x = 0; ball.spin.y = 0; ball.spin.z = 0; }
  ball.grounded = false;
  ball.bounces = 0;
  ball.swing = swing;
  ball.pitchDeviation = pitchDeviation;
  ball.seamAngle = 0;
  ball.swingCs = SWING_CS_DEFAULT;
  ball.seamKick = 0;
  ball.stopped = false;
  return ball;
}

export function ballAt(
  position: Point,
  velocity: Point,
  swing = 0,
  pitchDeviation = 0,
): Ball {
  return {
    position: { ...position },
    velocity: { ...velocity },
    spin: { x: 0, y: 0, z: 0 },
    orientation: { ...IDENTITY },
    grounded: false,
    bounces: 0,
    swing,
    pitchDeviation,
    seamAngle: 0,
    wear: 0,
    swingCs: SWING_CS_DEFAULT,
    seamKick: 0,
    pitchWear: 0,
    roughSeed: 0x2545f491,
    pitch: PITCHES.flat,
    outfield: OUTFIELDS.standard,
    stopped: false,
    wind: { x: 0, y: 0, z: 0 },
  };
}

export function copyBall(out: Ball, src: Ball): Ball {
  copyPoint(out.position, src.position);
  copyPoint(out.velocity, src.velocity);
  copyPoint(out.spin, src.spin);
  out.orientation.x = src.orientation.x; out.orientation.y = src.orientation.y;
  out.orientation.z = src.orientation.z; out.orientation.w = src.orientation.w;
  out.grounded = src.grounded; out.bounces = src.bounces; out.swing = src.swing; out.pitchDeviation = src.pitchDeviation;
  out.seamAngle = src.seamAngle; out.wear = src.wear; out.swingCs = src.swingCs; out.seamKick = src.seamKick; out.pitchWear = src.pitchWear; out.roughSeed = src.roughSeed;
  out.pitch = src.pitch; out.outfield = src.outfield; out.stopped = src.stopped;
  copyPoint(out.wind, src.wind);
  return out;
}

export function mixPointInto(out: Point, from: Point, to: Point, fraction: number): Point {
  out.x = from.x + (to.x - from.x) * fraction;
  out.y = from.y + (to.y - from.y) * fraction;
  out.z = from.z + (to.z - from.z) * fraction;
  return out;
}

export function mixPoint(from: Point, to: Point, fraction: number): Point {
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  };
}

/** Convert horizontal angle (deg), launch elevation (deg), and speed (m/s) into a 3D velocity vector. */
export function launchVelocity(
  horizontalAngleDeg: number,
  elevationDeg: number,
  speed: number,
  lateralSign: 1 | -1 = 1,
  out?: Point,
): Point {
  const horizontalRad = horizontalAngleDeg * DEG_TO_RAD;
  const elevationRad = elevationDeg * DEG_TO_RAD;
  const horizontalSpeed = Math.cos(elevationRad) * speed;
  const x = Math.sin(horizontalRad) * horizontalSpeed * lateralSign;
  const y = Math.sin(elevationRad) * speed;
  const z = -Math.cos(horizontalRad) * horizontalSpeed;
  if (out) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  }
  return { x, y, z };
}

/** Decompose a 3D velocity vector into horizontal angle (deg), elevation (deg), and speed (m/s). */
export function measureLaunch(velocity: Point, lateralSign: 1 | -1 = 1): LaunchAngles {
  const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
  const speed = Math.hypot(horizontalSpeed, velocity.y);
  return {
    horizontalAngleDeg: Math.atan2(velocity.x * lateralSign, -velocity.z) * RAD_TO_DEG,
    elevationDeg: Math.atan2(velocity.y, horizontalSpeed) * RAD_TO_DEG,
    speed,
  };
}

const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Physics plan step 2: swing. Side-force coefficient Cs (signed: + pushes toward +x for a +x seam angle), from the
 * Reynolds number Re = rho v D / 1.8e-5 (4800 per m/s for a 72 mm ball in air at 1.2 kg/m^3):
 * - conventional swing: this ball's Cs (drawn per delivery, swingDraw) times a seam-angle factor (0 at 0 deg, peak at
 *   15-20 deg, gone by ~44 deg) and a backspin factor (a wobbling seam, under 5 rev/s backspin, swings less);
 * - reverse swing above the critical Re: new ball 1.8-2.15e5 (37.5-44.8 m/s), sliding with wear to 1.3-1.5e5 for an
 *   old ball; magnitude -0.05..-0.12 (new) to -0.10..-0.30 (old), scaled by the same draw.
 * Below ~1e5 (laminar on both sides, < ~20 m/s) there is little swing.
 */
export const SWING_CS_DEFAULT = 0.3;
export const RE_PER_MS = (BALL_PHYSICS.airDensity * 2 * BALL_RADIUS) / 1.8e-5;
const SEAM_PEAK = 17.5 * Math.PI / 180;
const BACKSPIN_FULL = 5 * 2 * Math.PI; // rad/s

/** Seam-angle factor: 0 at 0, 1 at 17.5 deg, back to 0 at 2.5x that (~44 deg). */
export function seamAngleFactor(seamAngle: number): number {
  const t = Math.abs(seamAngle) / SEAM_PEAK;
  if (t <= 1) return Math.sin(t * Math.PI / 2);
  return Math.max(0, Math.cos((t - 1) / 1.5 * Math.PI / 2));
}

/** Reynolds-number band (start, end) of the switch to reverse swing for a ball's wear. */
export function reverseBand(wear: number): [number, number] {
  const w = Math.min(1, Math.max(0, wear));
  return [1.8e5 + (1.3e5 - 1.8e5) * w, 2.15e5 + (1.5e5 - 2.15e5) * w];
}

/** Draw one delivery's conventional swing Cs (seeded): 44 % under 0.1, 41 % 0.1-0.3, 15 % above 0.3 (to 0.35 for a
 * new ball, 0.45 for an old one). One random() call. */
export function swingDraw(random: () => number, wear = 0): number {
  const u = random(), top = 0.35 + 0.1 * Math.min(1, Math.max(0, wear));
  if (u < 0.44) return 0.1 * (u / 0.44);
  if (u < 0.85) return 0.1 + 0.2 * ((u - 0.44) / 0.41);
  return 0.3 + (top - 0.3) * ((u - 0.85) / 0.15);
}

export function swingCoefficient(seamAngle: number, speed: number, wear: number, cs = SWING_CS_DEFAULT, backspin = Infinity): number {
  if (seamAngle === 0 || cs <= 0) return 0;
  const re = speed * RE_PER_MS;
  const w = Math.min(1, Math.max(0, wear));
  const [reA, reB] = reverseBand(w);
  const toReverse = smoothstep(reA, reB, re);
  const laminar = smoothstep(0.55e5, 1.05e5, re); // too slow: both boundary layers laminar
  const angle = seamAngleFactor(seamAngle), spin = Math.min(1, Math.max(0, backspin) / BACKSPIN_FULL);
  // Reverse magnitude: new 0.05-0.12, old 0.10-0.30, rising with this ball's draw (a well-kept ball reverses harder).
  const q = Math.min(1, cs / 0.35);
  const reverse = (0.05 + 0.07 * q) * (1 - w) + (0.1 + 0.2 * q) * w;
  const conventional = cs * (1 - 0.3 * w); // a scuffed ball swings conventionally a little less
  return Math.sign(seamAngle) * angle * laminar * ((1 - toReverse) * conventional * spin - toReverse * reverse);
}

/** Physics plan step 4: Magnus lift coefficient C_L = slope x S (S = r w_perp / v), capped; spin decay per second. */
export const MAGNUS_CL_SLOPE = 0.8;
export const MAGNUS_CL_MAX = 0.32;
export const SPIN_DECAY_PER_S = 0.015;

const acc = { x: 0, y: 0, z: 0 };
/** Aerodynamic + gravity acceleration for a ball state (written into `acc`). */
function airAcceleration(ball: Ball, gvx: number, gvy: number, gvz: number): Point {
  // Aerodynamic forces depend on the velocity relative to the air (wind); gravity does not.
  const vx = gvx - ball.wind.x, vy = gvy - ball.wind.y, vz = gvz - ball.wind.z;
  const speed = Math.hypot(vx, vy, vz);
  const drag = -DRAG_FACTOR * speed;
  acc.x = drag * vx; acc.y = drag * vy - BALL_PHYSICS.gravity; acc.z = drag * vz;
  if (speed < 1e-6) return acc;
  // Magnus: direction w x v, magnitude AERO * C_L * v^2.
  const w = ball.spin;
  const cx = w.y * vz - w.z * vy, cy = w.z * vx - w.x * vz, cz = w.x * vy - w.y * vx;
  const cn = Math.hypot(cx, cy, cz);
  if (cn > 1e-9) {
    const speedSquared = speed * speed;
    const spinParameter = BALL_RADIUS * cn / speedSquared; // |w x v| / |v| is perpendicular spin.
    // Physics plan step 4: C_L ~0.2 at S = r w / v = 0.25 (est.), rising linearly, saturating at 0.32.
    const cl = Math.min(MAGNUS_CL_MAX, MAGNUS_CL_SLOPE * spinParameter);
    const k = AERO_FACTOR * cl * speedSquared / cn;
    acc.x += cx * k; acc.y += cy * k; acc.z += cz * k;
  }
  // Swing (before the first bounce only): horizontal side force perpendicular to the path.
  if (ball.bounces === 0) {
    const hs = Math.hypot(vx, vz);
    // Backspin about the seam's horizontal axis: -(w . (up x v_hat)) (topspin is +).
    const backspin = hs > 1e-6 ? -(ball.spin.x * vz - ball.spin.z * vx) / hs : 0;
    let cs = swingCoefficient(ball.seamAngle, speed, ball.wear, ball.swingCs, backspin);
    if (ball.seamAngle === 0 && ball.swing !== 0) cs = ball.swing; // legacy scalar swing
    if (cs !== 0 && hs > 1e-6) {
      // Lateral unit vector: up x v_h / |v_h| -> (vz, 0, -vx)/hs.
      const k = AERO_FACTOR * cs * speed * speed / hs;
      acc.x += vz * k; acc.z += -vx * k;
    }
  }
  return acc;
}

function moveAirborne(ball: Ball, seconds: number): void {
  const { position, velocity } = ball;
  const vx0 = velocity.x, vy0 = velocity.y, vz0 = velocity.z;
  const a0 = airAcceleration(ball, vx0, vy0, vz0);
  const half = seconds * 0.5;
  const mvx = vx0 + a0.x * half, mvy = vy0 + a0.y * half, mvz = vz0 + a0.z * half;
  const a1 = airAcceleration(ball, mvx, mvy, mvz);
  position.x += mvx * seconds;
  position.y += mvy * seconds;
  position.z += mvz * seconds;
  velocity.x = vx0 + a1.x * seconds;
  velocity.y = vy0 + a1.y * seconds;
  velocity.z = vz0 + a1.z * seconds;
  // Spin decays slowly in the air (physics plan step 4: 1.5 %/s, est. 1-2 %/s).
  const decay = 1 - SPIN_DECAY_PER_S * seconds;
  ball.spin.x *= decay; ball.spin.y *= decay; ball.spin.z *= decay;
}

function surfaceAt(ball: Ball): SurfaceProfile {
  return onPitchStrip(ball.position.x, ball.position.z) ? ball.pitch : ball.outfield;
}

function roll(ball: Ball, seconds: number): void {
  const { position, velocity } = ball;
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed <= STOP_SPEED) {
    velocity.x = 0; velocity.z = 0; ball.stopped = true;
    ball.spin.x = 0; ball.spin.y = 0; ball.spin.z = 0;
    return;
  }
  const surface = surfaceAt(ball);
  // Sliding (skidding) first: if the contact point slips (v + w x r != 0, r = -R up), kinetic friction mu g opposes the
  // slip, slowing the ball and spinning it up toward rolling (for a solid sphere the slip decays at 3.5 mu g). It was
  // treated as rolling-without-slipping the moment it settled, so a skidding ball kept its full speed.
  const w = ball.spin, R = BALL_RADIUS;
  const sx = velocity.x + w.z * R, sz = velocity.z - w.x * R, slip = Math.hypot(sx, sz);
  if (slip > 0.05) {
    const mu = surface.friction, g = BALL_PHYSICS.gravity;
    // Do not overshoot: the friction step removes at most the slip that remains ((1 + 1/k) mu g dt reaches rolling).
    const dtSlide = Math.min(seconds, slip / ((1 + 1 / BALL_INERTIA_FACTOR) * mu * g));
    const ax = -mu * g * sx / slip, az = -mu * g * sz / slip;
    const drag = DRAG_FACTOR * speed + (surface.grassDrag ?? 0);
    velocity.x += (ax - drag * velocity.x) * dtSlide; velocity.z += (az - drag * velocity.z) * dtSlide;
    // Angular acceleration from the friction torque: alpha = (1 / kR) (-a_z, 0, a_x).
    w.x += -az / (BALL_INERTIA_FACTOR * R) * dtSlide; w.z += ax / (BALL_INERTIA_FACTOR * R) * dtSlide;
    position.x += velocity.x * dtSlide; position.z += velocity.z * dtSlide;
    if (dtSlide >= seconds - 1e-12) return;
    return roll(ball, seconds - dtSlide);
  }
  const decel = surface.rolling * BALL_PHYSICS.gravity + (surface.grassDrag ?? 0) * speed + DRAG_FACTOR * speed * speed;
  const newSpeed = Math.max(0, speed - decel * seconds);
  const travel = (speed + newSpeed) * 0.5 * seconds;
  position.x += velocity.x / speed * travel;
  position.z += velocity.z / speed * travel;
  const k = newSpeed / speed;
  velocity.x *= k; velocity.z *= k;
  // Rolling without slipping: w = (up x v) / R.
  ball.spin.x = velocity.z / BALL_RADIUS; ball.spin.y = 0; ball.spin.z = -velocity.x / BALL_RADIUS;
  if (newSpeed <= STOP_SPEED) { velocity.x = 0; velocity.z = 0; ball.stopped = true; ball.spin.x = 0; ball.spin.z = 0; }
}

function nextRough(ball: Ball): number {
  // xorshift32 in [-1, 1]
  let s = ball.roughSeed | 0 || 1;
  s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
  ball.roughSeed = s;
  return ((s >>> 0) / 4294967295) * 2 - 1;
}

/**
 * Physics plan step 3: bounce impulse at the ground contact. Mutates velocity and spin.
 * - Normal: v_n' = e_n v_n (per pitch kind, 0.30-0.45 on the strip).
 * - Friction: an impulse against the contact-point slip u = v_t + w x r, of size mu (1 + e_n) |v_n| per unit mass,
 *   capped at the impulse that stops the slip (|u| k / (1 + k)): then the ball leaves rolling,
 *   v' = (v + k R w) / (1 + k). The same impulse changes the spin (dw = r x dv / (k R^2)), so sidespin turns the ball
 *   and topspin (less slip) kicks on.
 * - Seam (first bounce on the strip): the friction direction turns by seamKick x SEAM_ROTATION_MAX x moisture.
 * - Pitch wear (over the innings) raises mu and widens the e_n spread; footmarks (footmarks.ts, the same patches the
 *   pitch shader draws) grip harder and bounce more variably.
 */
function bounce(ball: Ball, surface: SurfaceProfile): void {
  const { velocity, spin } = ball;
  const R = BALL_RADIUS, k = BALL_INERTIA_FACTOR;
  const strip = onPitchStrip(ball.position.x, ball.position.z);
  const wear = strip ? Math.min(1, Math.max(0, ball.pitchWear)) : 0;
  const foot = strip ? footmarkDepthAt(ball.position.x, ball.position.z) : 0;
  const rough = nextRough(ball) * surface.roughness * (1 + 1.5 * wear + 1.5 * foot);
  const impact = Math.max(0, -velocity.y);
  // Contact point velocity u = v + w x r with r = (0, -R, 0): w x r = (R w.z, 0, -R w.x).
  const ux = velocity.x + R * spin.z, uz = velocity.z - R * spin.x;
  const ul = Math.hypot(ux, uz);
  let en = surface.restitution, mu0 = surface.friction;
  if (strip) {
    // Physics V3 refinements of e_n and mu (kept): steeper and faster impacts rebound less (the ball deforms more),
    // and the friction coefficient falls a little at high slip speeds (calibrated at the 130 km/h good length).
    const speed = Math.hypot(velocity.x, impact, velocity.z), steepness = impact / Math.max(speed, 1e-6);
    en *= (1 - 0.20 * (steepness - 0.22) * Math.min(1, Math.max(0, (speed - 8) / 24))) * (1 - 0.07 * Math.max(0, Math.min(1, (speed - 32) / 24)));
    mu0 *= 1 + 0.08 * (33.4 / (33.4 + 28) - ul / (ul + 28));
  }
  const e = Math.min(0.9, Math.max(0.05, en * (1 + rough * 0.5)));
  const mu = mu0 * (1 + 0.4 * wear) * (1 + 0.6 * foot) * (1 + rough * 0.3);
  if (ul > 1e-6) {
    let tx = ux / ul, tz = uz / ul;
    if (ball.bounces === 1 && strip && ball.seamKick !== 0) {
      // Seam deviation: the seam meets the turf at an angle and turns the friction a little (moisture: green / damp
      // pitches have the highest seamResponse).
      const a = ball.seamKick * SEAM_ROTATION_MAX * (0.5 + surface.seamResponse), c = Math.cos(a), sn = Math.sin(a);
      const rx = tx * c - tz * sn, rz = tx * sn + tz * c; tx = rx; tz = rz;
    }
    const jt = Math.min(mu * (1 + e) * impact, ul * k / (1 + k));
    const dvx = -tx * jt, dvz = -tz * jt;
    velocity.x += dvx; velocity.z += dvz;
    // dw = (r x dv) / (k R^2), r x dv = (-R dv_z, 0, R dv_x).
    spin.x += -dvz / (k * R);
    spin.z += dvx / (k * R);
  }
  if (ball.bounces === 1 && strip && ball.pitchDeviation) velocity.x += ball.pitchDeviation; // legacy classic deliveries
  velocity.y = impact * e;
}

/**
 * Advance the ball by `seconds` (one fixed step or a sub-step). Returns the bounce point when the ball pitched during
 * the step. `onPitch` is kept for callers; the surface is now chosen from the ball's position.
 */
export function advanceBall(ball: Ball, seconds: number, _onPitch = true, bounceOut?: Point): Point | null {
  if (seconds <= 0 || ball.stopped) return null;
  integrateOrientation(ball, seconds);
  if (ball.grounded) {
    roll(ball, seconds);
    return null;
  }

  const { position, velocity } = ball;
  const x0 = position.x, y0 = position.y, z0 = position.z;
  const vx0 = velocity.x, vy0 = velocity.y, vz0 = velocity.z;
  const sx0 = ball.spin.x, sy0 = ball.spin.y, sz0 = ball.spin.z;

  moveAirborne(ball, seconds);
  if (position.y > BALL_RADIUS) return null;

  // Find the landing time inside the step and split it there.
  const ay = (velocity.y - vy0) / seconds;
  position.x = x0; position.y = y0; position.z = z0;
  velocity.x = vx0; velocity.y = vy0; velocity.z = vz0;
  ball.spin.x = sx0; ball.spin.y = sy0; ball.spin.z = sz0;

  const altitude = Math.max(0, y0 - BALL_RADIUS);
  let landing: number;
  if (altitude === 0 && vy0 <= 0) {
    landing = 0;
  } else if (ay < -1e-6) {
    const discriminant = Math.max(0, vy0 * vy0 - 2 * ay * altitude);
    landing = Math.min(seconds, Math.max(0, (vy0 + Math.sqrt(discriminant)) / (-ay)));
  } else {
    landing = vy0 < 0 ? Math.min(seconds, Math.max(0, -altitude / vy0)) : seconds;
  }

  if (landing > 0) moveAirborne(ball, landing);
  position.y = BALL_RADIUS;
  const bouncePoint = bounceOut ? copyPoint(bounceOut, position) : { x: position.x, y: position.y, z: position.z };
  ball.bounces += 1;
  bounce(ball, surfaceAt(ball));

  const remaining = seconds - landing;
  if (velocity.y < BALL_PHYSICS.minHopSpeed) {
    ball.grounded = true;
    velocity.y = 0;
    if (remaining > 0) roll(ball, remaining);
  } else if (remaining > 0) {
    moveAirborne(ball, remaining);
    if (position.y < BALL_RADIUS) position.y = BALL_RADIUS;
  }
  return bouncePoint;
}

/**
 * Predict the first ground contact of a ball in flight (pitch indicator). An independent copy of `ball` is stepped with
 * the authoritative integrator (`advanceBall`: gravity, drag, swing, spin and seam forces) using the caller's step
 * schedule: `firstStep` seconds, then `step` seconds per step. `ball` itself is never modified and no random state is
 * read. Returns null when the copy reaches `maxZ` (an incoming full toss reaching the batter), stops, or runs out of the
 * step budget without pitching. `scratch` avoids an allocation per call.
 */
export function predictFirstBounce(ball: Ball, firstStep: number, step: number, maxZ: number, maxSteps = 400, scratch?: Ball): Point | null {
  if (ball.bounces > 0 || ball.grounded || ball.stopped) return null;
  const probe = copyBall(scratch && scratch !== ball ? scratch : ballAt(ball.position, ball.velocity), ball);
  const out: Point = { x: 0, y: 0, z: 0 };
  let seconds = firstStep > 0 ? firstStep : step;
  for (let i = 0; i < maxSteps; i++) {
    const b = advanceBall(probe, seconds, true, out);
    if (b) return b.z < maxZ ? b : null;
    if (probe.position.z >= maxZ || probe.stopped || !Number.isFinite(probe.position.z)) return null;
    seconds = step;
  }
  return null;
}

/** Rotate the orientation quaternion by the spin over `seconds` (keeps the visible seam in step with the physics). */
function integrateOrientation(ball: Ball, seconds: number): void {
  const w = ball.spin, q = ball.orientation;
  const hx = w.x * seconds * 0.5, hy = w.y * seconds * 0.5, hz = w.z * seconds * 0.5;
  if (hx === 0 && hy === 0 && hz === 0) return;
  // q' = q + 0.5 * (w quat) * q * dt, then normalise.
  const nx = q.x + (hx * q.w + hy * q.z - hz * q.y);
  const ny = q.y + (hy * q.w + hz * q.x - hx * q.z);
  const nz = q.z + (hz * q.w + hx * q.y - hy * q.x);
  const nw = q.w - (hx * q.x + hy * q.y + hz * q.z);
  const l = Math.hypot(nx, ny, nz, nw) || 1;
  q.x = nx / l; q.y = ny / l; q.z = nz / l; q.w = nw / l;
}

/** Numerically unsafe states (NaN / infinite) are repaired by stopping the ball where it last was valid. */
export function sanitizeBall(ball: Ball, fallback: Point): boolean {
  const p = ball.position, v = ball.velocity, w = ball.spin;
  const ok = [p.x, p.y, p.z, v.x, v.y, v.z, w.x, w.y, w.z].every(Number.isFinite);
  if (ok) return true;
  copyPoint(p, fallback);
  p.y = Math.max(BALL_RADIUS, p.y);
  v.x = 0; v.y = 0; v.z = 0; w.x = 0; w.y = 0; w.z = 0;
  ball.grounded = true; ball.stopped = true;
  return false;
}

/** Sweep a point through the radius-expanded wicket using segment slabs. */
/** Distance from point p to segment ab. */
export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, l2 = abx * abx + aby * aby + abz * abz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2)) : 0;
  return Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t, p.z - a.z - abz * t);
}

/**
 * Physics plan step 6: earliest fraction (0..1) of a sphere moving from `from` to `to` at which it touches any of the
 * capsules (segment a-b, radius), or null. Swept by sub-sampling the step finely enough that a ball cannot pass a
 * capsule between samples (spacing under half the smallest contact distance), then bisecting the first entry.
 */
export function sweptSphereCapsules(from: Point, to: Point, radius: number, capsules: readonly { a: Point; b: Point; r: number }[]): number | null {
  const gap = (t: number) => {
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
    let g = Infinity;
    for (const c of capsules) g = Math.min(g, pointSegmentDistance(p, c.a, c.b) - c.r - radius);
    return g;
  };
  if (gap(0) <= 0) return 0;
  const travel = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const minR = Math.min(...capsules.map(c => c.r)) + radius;
  const n = Math.max(1, Math.ceil(travel / (0.5 * minR)));
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (gap(t) <= 0) {
      let lo = prev, hi = t;
      for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (gap(m) <= 0) hi = m; else lo = m; }
      return hi;
    }
    prev = t;
  }
  return null;
}

/** The three stumps and two bails of a wicket centred at z = `wicketZ`, as capsules (physics plan step 6). */
export function wicketCapsules(wicketZ: number): { a: Point; b: Point; r: number }[] {
  const top = WICKET_HEIGHT - STUMP_RADIUS;
  const stumps = [-STUMP_SPACING, 0, STUMP_SPACING].map(x => ({ a: { x, y: 0, z: wicketZ }, b: { x, y: top, z: wicketZ }, r: STUMP_RADIUS }));
  const bails = [-BAIL_X, BAIL_X].map(x => ({ a: { x: x - BAIL_HALF + BAIL_RADIUS, y: BAIL_Y, z: wicketZ }, b: { x: x + BAIL_HALF - BAIL_RADIUS, y: BAIL_Y, z: wicketZ }, r: BAIL_RADIUS }));
  return [...stumps, ...bails];
}
const STRIKER_CAPSULES = wicketCapsules(WICKET_Z), BOWLER_CAPSULES = wicketCapsules(-WICKET_Z);

/** Analytic wicket (no Jolt): swept sphere against the stump and bail capsules. Was a box around the wicket, which
 * also "hit" a ball passing between the bail tops and the box's top corners. */
export const castAnalyticWicket: WicketCast = (from, to) => sweptSphereCapsules(from, to, BALL_RADIUS, STRIKER_CAPSULES);
export const castAnalyticBowlerWicket: WicketCast = (from, to) => sweptSphereCapsules(from, to, BALL_RADIUS, BOWLER_CAPSULES);

/**
 * Earliest fraction (0..1) of a ball moving from `from` to `to` at which it touches the boundary rope (an oval tube of
 * radius ROPE_TUBE_RADIUS at height ROPE_HEIGHT on the rope line), or null. Touching the rope counts as beyond it
 * (Law 19.3). Distance to the tube is taken in the vertical plane through the bearing (the oval's curvature over a few
 * centimetres is negligible).
 */
export function sweptRopeTouch(from: Point, to: Point): number | null {
  const gap = (t: number) => {
    const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t, z = from.z + (to.z - from.z) * t;
    const radial = Math.hypot(x, z) - ropeDistance(x, z);
    return Math.hypot(radial, y - ROPE_HEIGHT) - ROPE_TUBE_RADIUS - BALL_RADIUS;
  };
  if (gap(0) <= 0) return 0;
  const travel = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), n = Math.max(1, Math.ceil(travel / 0.04));
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (gap(t) <= 0) { let lo = prev, hi = t; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (gap(m) <= 0) hi = m; else lo = m; } return hi; }
    prev = t;
  }
  return null;
}

/** Segment-vs-axis-aligned-box slab test: entry fraction 0..1 or null. */
export function castBox(from: Point, to: Point, center: Readonly<Point>, extents: Readonly<Point>): number | null {
  let entry = 0;
  let exit = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = from[axis] - center[axis];
    const d = to[axis] - from[axis];
    const e = extents[axis];
    if (d === 0) {
      if (Math.abs(o) > e) return null;
    } else {
      const a = (-e - o) / d;
      const b = (e - o) / d;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
      if (entry > exit) return null;
    }
  }
  return entry;
}

export function wicketInRange(from: Point, to: Point, wicketZ = WICKET_Z): boolean {
  const min = wicketZ - WICKET_EXTENTS.z;
  const max = wicketZ + WICKET_EXTENTS.z;
  return Math.max(from.z, to.z) >= min && Math.min(from.z, to.z) <= max;
}

export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Legacy delivery generator (kept for classic mode tests and as the baseline). New code uses bowling.ts.
// ---------------------------------------------------------------------------------------------------------------

const DELIVERY_LINES = [0, 0.34, -0.27, -0.04, 0.42, 0.04];
const MOVEMENT_SCRATCH = { swing: 0, pitchDeviation: 0 };
const SIM_BALL: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
const SIM_BOUNCE: Point = { x: 0, y: 0, z: 0 };
const SIM_RESULT = { contactTime: 0, lastContactTime: 0, wicketX: 0 };

function sampleDeliveryMovement(type: DeliveryType, random: () => number): { swing: number; pitchDeviation: number } {
  switch (type) {
    case 'inswing':
      MOVEMENT_SCRATCH.swing = -(0.1 + random() * 0.14);
      MOVEMENT_SCRATCH.pitchDeviation = -0.25 + random() * 0.4;
      return MOVEMENT_SCRATCH;
    case 'outswing':
      MOVEMENT_SCRATCH.swing = 0.1 + random() * 0.14;
      MOVEMENT_SCRATCH.pitchDeviation = -0.15 + random() * 0.4;
      return MOVEMENT_SCRATCH;
    case 'seam': {
      const direction = random() < 0.5 ? -1 : 1;
      MOVEMENT_SCRATCH.swing = (random() - 0.5) * 0.12;
      MOVEMENT_SCRATCH.pitchDeviation = direction * (0.3 + random() * 0.4);
      return MOVEMENT_SCRATCH;
    }
    case 'straight':
      MOVEMENT_SCRATCH.swing = (random() - 0.5) * 0.1;
      MOVEMENT_SCRATCH.pitchDeviation = (random() - 0.5) * 0.36;
      return MOVEMENT_SCRATCH;
  }
}

export function simulateTiming(ball: Ball): { contactTime: number; lastContactTime: number; wicketX: number } {
  let time = RELEASE_TIME;
  let contactTime = RELEASE_TIME;
  let lastContactTime = RELEASE_TIME;
  let wicketX = ball.position.x;
  const releaseRemainder = Math.ceil(RELEASE_TIME / STEP) * STEP - RELEASE_TIME;
  let seconds = releaseRemainder || STEP;
  while (ball.position.z < WICKET_Z && time < RELEASE_TIME + 5 && !ball.stopped) {
    const fromX = ball.position.x;
    const fromZ = ball.position.z;
    advanceBall(ball, seconds, true, SIM_BOUNCE);
    const toX = ball.position.x;
    const toZ = ball.position.z;
    if (toZ > fromZ) {
      if (fromZ < CONTACT_Z && toZ >= CONTACT_Z) contactTime = time + seconds * (CONTACT_Z - fromZ) / (toZ - fromZ);
      if (fromZ < LAST_CONTACT_Z && toZ >= LAST_CONTACT_Z) lastContactTime = time + seconds * (LAST_CONTACT_Z - fromZ) / (toZ - fromZ);
      if (toZ >= WICKET_Z) wicketX = fromX + (toX - fromX) * (WICKET_Z - fromZ) / (toZ - fromZ);
    }
    time += seconds;
    seconds = STEP;
  }
  SIM_RESULT.contactTime = contactTime;
  SIM_RESULT.lastContactTime = lastContactTime;
  SIM_RESULT.wicketX = wicketX;
  return SIM_RESULT;
}

function simulateDelivery(origin: Point, velocity: Point, swing: number, pitchDeviation: number) {
  resetBall(SIM_BALL, origin, velocity, swing, pitchDeviation);
  SIM_BALL.roughSeed = 0x2545f491;
  SIM_BALL.pitch = PITCHES.flat;
  return simulateTiming(SIM_BALL);
}

export function createDelivery(random: () => number, ballNumber: number, difficulty: Difficulty, out?: Delivery): Delivery {
  const rule = RULES[difficulty];
  const speed = rule.speed[0] + random() * (rule.speed[1] - rule.speed[0]);
  const originX = -0.29 + random() * 0.18;
  const origin = out ? out.origin : { x: originX, y: RELEASE_HEIGHT, z: RELEASE_Z };
  if (out) { origin.x = originX; origin.y = RELEASE_HEIGHT; origin.z = RELEASE_Z; }
  const line = DELIVERY_LINES[ballNumber % DELIVERY_LINES.length] + (random() - 0.5) * 0.15;
  const bounceZ = 1.45 + random() * 2.9;
  const type = DELIVERY_TYPES[Math.floor(random() * DELIVERY_TYPES.length)];
  const { swing, pitchDeviation } = sampleDeliveryMovement(type, random);

  const friction = 0.85;
  const pitchTime = (bounceZ - origin.z) / speed;
  const postBounceTime = (WICKET_Z - bounceZ) / (speed * friction);
  const effectiveTime = pitchTime + friction * postBounceTime;
  const vx = (line - origin.x) / effectiveTime;
  const vy = (BALL_RADIUS - origin.y) / pitchTime + BALL_PHYSICS.gravity * pitchTime / 2;
  const velocity = out ? out.velocity : { x: vx, y: vy, z: speed };
  if (out) { velocity.x = vx; velocity.y = vy; velocity.z = speed; }

  const probe = simulateDelivery(origin, velocity, swing, pitchDeviation);
  velocity.x += (line - probe.wicketX) / effectiveTime;
  const { contactTime, lastContactTime } = simulateDelivery(origin, velocity, swing, pitchDeviation);
  const lateWindow = Math.min(rule.late, lastContactTime - contactTime);

  if (out) {
    out.speed = speed; out.contactTime = contactTime; out.lastContactTime = lastContactTime; out.lateWindow = lateWindow;
    out.type = type; out.swing = swing; out.pitchDeviation = pitchDeviation;
    return out;
  }
  return { origin, velocity, speed, contactTime, lastContactTime, lateWindow, type, swing, pitchDeviation };
}
