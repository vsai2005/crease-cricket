/**
 * Keyboard (classic) strokes through the same bat-ball impulse model as the camera bat (livebat.ts `respond`).
 *
 * A stroke is a TEMPLATE swing: bat speed at the contact point (scaled by power), bat path elevation, bat-face angle and
 * the range of heights the batter can adapt to. Where the real ball actually is at the impact time decides the
 * contact: timing turns the face (direction) and moves the contact along the blade or onto an edge; a ball higher or
 * lower than the shot's height band (lofting a short ball, pulling a full one) moves the contact toward the handle or
 * the toe, or onto the top / bottom edge of a cross-bat. The exit velocity then comes from physics: the incoming ball
 * velocity, the bat velocity, restitution and effective bat mass at the contact point. So power, direction and launch
 * angle are consequences of the contact, not a fixed per-shot launch profile (which made a well-timed loft a six off
 * almost any ball: 96 % in Stage 5.2 measurements).
 */
import { BAT_GEOMETRY, respond, type ContactRegion, type LiveHit } from './livebat';
import { loftConfidence } from './confidence';
import { SHOT_PROFILES, type ContactQuality, type Handedness, type Shot } from './shots';
import type { Point } from './physics';
import type { ManualTiming } from './timing';

export interface StrokeTemplate {
  /** Bat speed at the contact point for a full-power stroke (m/s). With the impact calibrated to Rod Cross's apparent
   * COR (v_out = e_A v_in + (1 + e_A) v_bat) these give the same exit speeds as before calibration (x0.78). */
  speed: number;
  /** Bat path elevation at contact (deg, + rising). */
  swingElev: number;
  /** Bat-face elevation (deg, + open / facing up, - closed over the ball). */
  faceElev: number;
  /** Reference ball height for the base face elevation (m above the turf). */
  height: number;
  /** Inclusive range of ball heights the batter can reach cleanly (m above the turf). */
  heightBand: readonly [number, number];
  /** Cross-bat stroke (pull, sweep): a height mismatch is a top / bottom edge rather than a slide along the blade. */
  crossBat: boolean;
}

/** Physics plan step 1: the drag coefficient rose 0.36 -> 0.45 (a cricket ball's subcritical Cd), which shortened
 * carries by 3-5 %. Keyboard strokes' template bat speeds are scaled by this so drives still reach the rope (measured
 * over 300 seeded club strokes, tools/physbaseline.ts). Swing-shaped (camera) strokes use the measured bat speed. */
export const DRAG_COMPENSATION = 1.04;
/** The loft has to carry the rope (~78 m straight from the striker): with Cd 0.45 a perfectly timed full-power loft
 * at ~34 deg needs ~36 m/s, so its bat speed gets a further 8 % (it landed inside the rope at 33-34 m/s). */
const LOFT_COMPENSATION = 1.08;
/** How much more a lofted stroke loses to poor timing than one along the ground (exponent on the loss of bat speed). */
const LOFT_TIMING = 1.8;
/** And it goes up instead of out: degrees for the whole of the bat speed lost. */
const LOFT_SKY = 60;

export const STROKES: Record<Shot, StrokeTemplate> = {
  straight: { speed: 21, swingElev: 4, faceElev: -6, height: 0.35, heightBand: [0.25, 1.05], crossBat: false },
  cover: { speed: 21, swingElev: 4, faceElev: -4, height: 0.4, heightBand: [0.25, 1.05], crossBat: false },
  pull: { speed: 24, swingElev: 10, faceElev: 14, height: 1.05, heightBand: [0.7, 1.6], crossBat: true },
  sweep: { speed: 17, swingElev: 2, faceElev: 1, height: 0.3, heightBand: [0.1, 0.6], crossBat: true },
  defend: { speed: 1.2, swingElev: -4, faceElev: -14, height: 0.6, heightBand: [0.25, 1.05], crossBat: false },
  // The lofted drive is played to a full ball (half-volley height): a band to 1.05 m made a perfectly timed loft a six
  // 92 % of the time over 200 seeded club deliveries (0.2-0.5 m: 84 %; the single-height model before it: 71 %).
  loft: { speed: 23, swingElev: 20, faceElev: 24, height: 0.3, heightBand: [0.2, 0.5], crossBat: false },
};

const D2R = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Direction from a horizontal angle (deg, 0 = straight back at the bowler, + = off side) and elevation, world frame. */
function dir(angleDeg: number, elevDeg: number, hand: 1 | -1): Point {
  const a = angleDeg * D2R, e = elevDeg * D2R;
  return { x: Math.sin(a) * Math.cos(e) * hand, y: Math.sin(e), z: -Math.cos(a) * Math.cos(e) };
}
const norm = (p: Point): Point => { const l = Math.hypot(p.x, p.y, p.z) || 1; return { x: p.x / l, y: p.y / l, z: p.z / l }; };

/**
 * Physics V2: the player's measured swing (phone gyro or camera hands) instead of a template's fixed values.
 * angleDeg: where the bat is swung toward (0 = back at the bowler, + = off side, - = leg side; handedness-relative).
 * elevDeg: bat path elevation at contact (+ rising). speed: bat speed at the sweet spot (m/s).
 */
export interface SwingShape { angleDeg: number; elevDeg: number; speed: number }

/** The template a measured swing behaves like (height band, cross-bat edges, face). */
export function templateFor(shape: SwingShape): Shot {
  const a = shape.angleDeg;
  if (shape.speed < 5) return 'defend';
  if (a <= -65) return shape.elevDeg < 3 ? 'sweep' : 'pull';
  if (shape.elevDeg >= 14) return 'loft';
  return a >= 18 ? 'cover' : 'straight';
}

export interface ClassicImpact { velocity: Point; spin: Point; region: ContactRegion; quality: ContactQuality; along: number; batSpeed: number; restitution: number; topEdge?: boolean }
export interface ManualImpact { angle: number; timing: ManualTiming; confidence: number; /** Moved across from his guard, + = toward the off side (m). */ shift?: number }

/** Where the ball should pass a batter for a stroke that way (m outside the line of his guard): the arms free for the off side, the
 * ball close to the body for the leg side. */
export const idealLine = (angle: number) => angle >= 20 ? 0.4 : angle <= -50 ? 0 : 0.18;
/** What moving across did for the stroke: up to a tenth more bat speed from a better place than his guard, up to 15 % less from a
 * worse one, and exactly nothing for a batter who stayed. `line`: the ball, + = off side. */
export function footing(angle: number, line: number, shift: number): number {
  const want = idealLine(angle);
  return 1 + clamp((Math.abs(line - want) - Math.abs(line - shift - want)) * 0.45, -0.15, 0.1);
}

/** The ball's line turns the stroke (deg per metre of x at contact, bounded): wider outside off goes squarer. */
export const LINE_DEG_PER_M = 30;
export const LINE_MAX_DEG = 15;

/**
 * @param timingFraction signed timing error as a fraction of the timing window (-1 = earliest still hit, +1 = latest).
 * @param quality timing class (perfect / good / edge) from classifyTiming.
 */
export function classicImpact(
  shot: Shot, quality: Exclude<ContactQuality, 'miss'>, power: number, timingFraction: number, handedness: Handedness,
  ball: { position: Point; velocity: Point; spin: Point }, t: number, shape?: SwingShape, manual?: ManualImpact,
): ClassicImpact {
  if (shape) shot = templateFor(shape);
  const T = STROKES[shot], profile = SHOT_PROFILES[shot];
  const hand: 1 | -1 = handedness === 'left' ? -1 : 1;
  const p = clamp(power, 0, 1);
  const f = clamp(timingFraction, -1, 1);
  // Direction: timing turns the face across the shot's sector (as the old profiles did), the ball's line turns it more.
  const lo = profile.horizontalAngleDeg[0], hi = profile.horizontalAngleDeg[1];
  const spread = clamp(f / 0.64, -1, 1);
  const line = ball.position.x * hand, shift = manual?.shift ?? 0;
  const lineDeg = clamp((line - shift) * LINE_DEG_PER_M, -LINE_MAX_DEG, LINE_MAX_DEG);
  // Measured swing: its own direction; timing still turns the face a little (early = more toward the leg side for a
  // right-hander's straight bat, as before) and the ball's line adds its share.
  const angle = manual ? manual.angle + lineDeg * 0.5
    : shape ? clamp(shape.angleDeg, -170, 110) + spread * 12 + lineDeg * 0.5 : (lo + hi) / 2 + spread * (hi - lo) / 2 + lineDeg;
  // Behind-square strokes glance off a bat face still open to the incoming ball.
  const aimFace = manual && Math.abs(angle) > 90 ? Math.sign(angle) * (180 - Math.abs(angle)) : angle;
  const faceAngle = aimFace + (manual?.timing.faceTurn ?? 0);
  const swingElev = manual && shot === 'pull' ? 4 : shape ? clamp(shape.elevDeg, -15, 40) : T.swingElev;
  // The batter adjusts to the ball within the band, opening the face by up to 6 degrees across that range.
  const [minHeight, maxHeight] = T.heightBand;
  const adaptedHeight = clamp(ball.position.y, minHeight, maxHeight);
  const dh = ball.position.y - adaptedHeight;
  const faceLift = 6 * (adaptedHeight - T.height) / (maxHeight - minHeight);
  // A rising swing opens the face with it (loft); a level or chopping swing keeps it closed over the ball.
  let faceElev = (shape ? T.faceElev + (swingElev - T.swingElev) * 0.8 : T.faceElev) + faceLift, region: ContactRegion, along: number = BAT_GEOMETRY.sweetCentre;
  const loft = manual && shot === 'loft' ? loftConfidence(manual.confidence) : undefined;
  if (loft) faceElev += loft.extraElevation + LOFT_SKY * (1 - manual!.timing.speedScale);
  if (manual && shot === 'pull') faceElev -= 14;
  let topEdge = false;
  let normal: Point;
  // A lofted stroke asks for the whole swing: one that is a little early or late falls short of the rope, to the men out there.
  const mistimed = manual ? manual.timing.speedScale ** (shot === 'loft' ? LOFT_TIMING : 1) : 1 - 0.25 * Math.abs(spread) ** 2;
  const batSpeed = shape ? clamp(shape.speed, 0.5, 38) * mistimed
    : shot === 'defend' ? T.speed * (0.4 + 0.6 * p) * (manual ? mistimed : 1)
      : T.speed * DRAG_COMPENSATION * (shot === 'loft' ? LOFT_COMPENSATION : 1) * (0.62 + 0.38 * p) * mistimed * (loft?.speedScale ?? 1) * (manual ? footing(manual.angle, line, shift) : 1);
  const batVelocity = (() => { const d = dir(angle, swingElev, hand); return { x: d.x * batSpeed, y: d.y * batSpeed, z: d.z * batSpeed }; })();
  if (!manual && quality === 'edge' && shot !== 'defend') {
    // Timing edge: the ball takes the edge of the blade and carries on toward the keeper / slips (early) or fine leg
    // (late). The edge's surface normal points mostly sideways; thinner edges deflect less.
    const side = (f < 0 ? 1 : -1) * hand;
    const thick = clamp(1 - (Math.abs(f) - 0.64) / 0.36, 0, 1);
    normal = norm({ x: side * 0.9, y: 0.25, z: -(0.12 + 0.4 * thick) });
    region = side * hand > 0 ? 'outside-edge' : 'inside-edge';
    along = BAT_GEOMETRY.sweetCentre;
  } else if (T.crossBat && Math.abs(dh) > 0.1) {
    // Cross-bat stroke meeting the ball well above / below the bat: top edge (skied) or bottom edge (into the ground).
    faceElev = clamp(faceElev + dh * 140, -40, 65);
    normal = dir(manual ? faceAngle : angle * 0.6, faceElev, hand);
    region = dh > 0 ? 'outside-edge' : 'inside-edge';
    topEdge = dh > 0;
  } else {
    // On the face: timing and height move the contact along the blade (sweet spot ~18 cm from the toe).
    // Measured swings (Physics V2): mistiming moves the contact further along the blade (+-15 cm: toward the toe when
    // late, the splice when early), as a real mistimed drive does; templates keep their tuned +-9 cm.
    along = clamp(BAT_GEOMETRY.sweetCentre + f * (shape ? 0.15 : 0.09) - (T.crossBat ? 0 : dh * 0.7), 0.22, BAT_GEOMETRY.toe - 0.01);
    // A straight bat meeting a ball that is higher than intended has the face tilted back under it (it pops up); lower
    // is dug out (into the ground).
    faceElev = T.crossBat ? faceElev + dh * 30 : faceElev + clamp(dh * 40, -12, 24);
    normal = dir(faceAngle, faceElev, hand);
    const g = BAT_GEOMETRY;
    region = along >= g.toe - 0.045 ? 'toe' : Math.abs(along - g.sweetCentre) <= g.sweetHalf ? 'sweet-spot' : along < g.sweetCentre ? 'upper-blade' : 'lower-blade';
    if (manual && manual.timing.lateEdge >= 0.65) region = 'outside-edge';
  }
  // Measured swings: a mistimed one also meets the ball off the bat's centre line (up to 3.5 cm across the face), so
  // the bat twists and gives less (effective mass): the pace loss comes from the physics, not a scripted penalty.
  const axis = { x: 0, y: -1, z: 0 }, lateral = manual ? manual.timing.lateEdge * 0.052
    : shape && region !== 'outside-edge' && region !== 'inside-edge' ? clamp((Math.abs(f) - 0.25) / 0.75, 0, 1) * 0.035 : 0;
  const side = norm({ x: axis.y * normal.z - axis.z * normal.y, y: axis.z * normal.x - axis.x * normal.z, z: axis.x * normal.y - axis.y * normal.x });
  const grip = { ...ball.position }, surface = {
    x: grip.x + axis.x * along + side.x * lateral * Math.sign(f || 1), y: grip.y + axis.y * along, z: grip.z + axis.z * along + side.z * lateral * Math.sign(f || 1),
  };
  const hit: LiveHit = {
    t, point: { ...ball.position }, surface: lateral > 0 ? surface : { ...ball.position }, batVelocity, along, s: along / BAT_GEOMETRY.toe,
    offset: { x: 0, y: 0, z: 0 }, normal, face: normal, axis, region, grip,
  };
  const res = respond(hit, ball.velocity, ball.spin, quality === 'perfect' ? 'perfect' : 'good');
  // The label follows the physics: a perfectly timed stroke off the toe or the handle end is not "perfect", and an edge
  // is what the impact model calls an edge (no separate height cut-off).
  const q: ContactQuality = res.quality === 'edge' || (manual && quality === 'edge') ? 'edge'
    : quality === 'perfect' && region === 'sweet-spot' ? 'perfect' : 'good';
  return { velocity: res.velocity, spin: res.spin, region: res.region, quality: q, along, batSpeed, restitution: res.restitution, topEdge };
}
