export const PITCH_LENGTH = 20.12;
export const BATTER_Z = 9;
export const BOWLER_Z = -11;
export const WICKET_Z = PITCH_LENGTH / 2;
export const WICKET_HEIGHT = 0.711;
export const WICKET_WIDTH = 0.2286;
/** Wicket parts (shared by the Jolt bodies and the analytic swept-capsule wicket). */
export const STUMP_RADIUS = 0.0175;
export const STUMP_SPACING = (WICKET_WIDTH - 2 * STUMP_RADIUS) / 2;
export const BAIL_X = 0.05605;
export const BAIL_Y = WICKET_HEIGHT + 0.00035;
/** Bail half-length and radius for the swept test (a bail is 10.95 cm long, ~1.2 cm thick; Law 8). */
export const BAIL_HALF = 0.0548;
export const BAIL_RADIUS = 0.006;
/** Boundary rope tube radius and centre height (m), as built (tools/cricket/stadium.py). */
export const ROPE_TUBE_RADIUS = 0.05;
export const ROPE_HEIGHT = 0.05;
export const BALL_RADIUS = 0.036;
/**
 * Playing boundary: the rope the stadium draws (tools/cricket/stadium.py, measured in the loaded scene: an oval with
 * semi-axes 64 m across and 70 m along the pitch, centred at the ground centre). Scoring used to stop at a 43 m circle
 * painted inside it, so a ball scored ~20 m short of the visible rope and almost any clean lofted hit (a 25 m/s ball
 * carries ~50 m) was a six.
 */
export const BOUNDARY = { rx: 64, rz: 70 } as const;
/** Normalised oval radius: >= 1 on or beyond the rope. */
export function ropeScale(x: number, z: number): number { return Math.hypot(x / BOUNDARY.rx, z / BOUNDARY.rz); }
/** Distance from the ground centre to the rope along the bearing of (x, z). */
export function ropeDistance(x: number, z: number): number { const s = ropeScale(x, z), r = Math.hypot(x, z); return s > 1e-9 ? r / s : BOUNDARY.rx; }
/** True when (x, z) is at least `margin` metres beyond the rope (negative margin: within that distance inside it). */
export function beyondRope(x: number, z: number, margin = 0): boolean { return Math.hypot(x, z) >= ropeDistance(x, z) + margin; }
/** Pull (x, z) in place to at most `margin` metres inside the rope, along its bearing from the centre. */
export function insideRope(p: { x: number; z: number }, margin: number): void {
  const r = Math.hypot(p.x, p.z), lim = ropeDistance(p.x, p.z) - margin;
  if (r > lim && r > 1e-9) { p.x *= lim / r; p.z *= lim / r; }
}

export const STEP = 1 / 120;
export const RELEASE_TIME = 0.72;
export const RELEASE_Z = -9.9;
export const RELEASE_HEIGHT = 1.95;
export const CONTACT_Z = 8.4;
export const LAST_CONTACT_Z = 9.65;
export const BALLS_PER_OVER = 6;
export const RESULT_DELAY = 1.1;
export const BATTING_CONTACT_PROGRESS = 0.42;

/** Moving across the crease: how far from his guard (m) and how fast (m/s). */
export const SIDE_STEP = { reach: 0.45, speed: 1.35 } as const;

export const RULES = {
  practice: { speed: [13, 16], early: 0.24, late: 0.12, reach: 0.77, target: 12 },
  club: { speed: [18, 23], early: 0.15, late: 0.09, reach: 0.65, target: 18 },
  pro: { speed: [24, 29], early: 0.105, late: 0.07, reach: 0.54, target: 22 },
} as const;

export type Difficulty = keyof typeof RULES;

export const BALL_PHYSICS = {
  gravity: 9.81,
  mass: 0.156, // Physics plan step 1 (was 0.16)
  airDensity: 1.2, // Physics plan step 1 (was 1.225)
  dragCoefficient: 0.45, // Physics plan step 1 (was 0.36): a cricket ball's subcritical Cd ~0.4-0.5
  pitchRestitution: 0.55,
  outfieldRestitution: 0.35,
  pitchBounceFriction: 0.87,
  outfieldBounceFriction: 0.84,
  groundDrag: 1.2,
  minHopSpeed: 0.85,
} as const;

export const FIELDING = {
  maxFlightTime: 4.2,
  pickupSpeed: 2,
  runDistances: [3.5, 12, 23],
  keeperZ: 12,
  keeperReach: 1.15,
  keeperHeight: [0.45, 2.1],
  deadBallZ: 14,
} as const;

/** Popping crease distance in front of the stumps (Law 7: 1.22 m). */
export const POPPING_CREASE = 1.22;
/** Striker's popping crease z (batter in ground when z >= this) and the bowler-end crease (in ground when z <= -this). */
export const STRIKER_CREASE_Z = WICKET_Z - POPPING_CREASE;
export const BOWLER_CREASE_Z = -(WICKET_Z - POPPING_CREASE);
/** Return creases are 1.32 m either side of the middle stump (Law 7). */
export const RETURN_CREASE_X = 1.32;
/** Limited-overs wide guideline distance from middle stump on the off side (m), approximating ICC markings. */
export const WIDE_GUIDE_X = 0.894;
/** Height above which a full toss passing the striker is a no-ball (waist of a batter standing upright, approx). */
export const WAIST_HEIGHT = 1.0;
/** Height above which a bouncing ball passing the striker is a no-ball (head height standing upright, approx). */
export const HEAD_HEIGHT = 1.8;
/** Thirty-yard (27.43 m) fielding circle radius. */
export const INNER_CIRCLE = 27.43;
