/**
 * Ground surface profiles (Physics V2). Values are gameplay approximations chosen inside published ranges for turf
 * cricket pitches and outfields (pitch coefficient of restitution roughly 0.45-0.6 for a vertical drop; grass rolling
 * resistance roughly 0.05-0.2 of weight). They are NOT measurements of a specific ground. See docs/PHYSICS_V2.md.
 */
export interface SurfaceProfile {
  name: string;
  /** Vertical coefficient of restitution at a bounce. */
  restitution: number;
  /** Coulomb friction coefficient during the bounce impulse (how much the surface grips the ball). */
  friction: number;
  /** Rolling resistance as a fraction of g (m/s^2 = rolling * 9.81). */
  rolling: number;
  /** Fraction of the friction impulse available to spin (grip for turn); 1 = full Coulomb model. */
  spinTransfer: number;
  /** Random variation (0..1) of bounce height and friction from cracks and footmarks. */
  roughness: number;
  /** Lateral seam movement scale off the pitch (m/s of sideways velocity per unit seam kick at 35 m/s). */
  seamResponse: number;
  /** Speed-proportional grass resistance (1/s): deceleration += grassDrag * speed. Turf testing (DIN 18035-7, ISSS
   * ball-roll notes) finds a rolling ball's deceleration on grass grows with speed, so a constant rolling coefficient
   * set for slow balls let fast ones run far too far (25 m/s: 129 m on the standard outfield). PROVISIONAL calibration
   * (no published cricket-outfield deceleration curve was found): a 25 m/s rolling ball stops after ~70-80 m on a
   * standard outfield (a firm drive along the ground reaches a 60-65 m rope, a softer one does not); slow balls keep
   * the previous rolling coefficient. */
  grassDrag?: number;
}

export const PITCHES = {
  // Physics plan step 3: restitution is the normal coefficient e_n at delivery impacts and friction the Coulomb mu of
  // the bounce impulse. mu is inside the plan's 0.25-0.60 (est.), ordered as before (dry grips most). e_n stays at the
  // calibrated values (0.43-0.6), above the plan's 0.30-0.45 (est.): at 0.40 a 130 km/h good-length ball on green
  // passed the crease at 0.34 m (shin height) instead of the calibrated 0.53 m. spinTransfer no longer enters the bounce.
  hard: { name: 'Hard pitch', restitution: 0.6, friction: 0.25, rolling: 0.05, spinTransfer: 0.55, roughness: 0.04, seamResponse: 0.45 },
  dry: { name: 'Dry pitch', restitution: 0.5, friction: 0.55, rolling: 0.06, spinTransfer: 1.0, roughness: 0.12, seamResponse: 0.35 },
  green: { name: 'Green pitch', restitution: 0.53, friction: 0.22, rolling: 0.07, spinTransfer: 0.6, roughness: 0.06, seamResponse: 0.9 },
  flat: { name: 'Flat batting pitch', restitution: 0.55, friction: 0.25, rolling: 0.05, spinTransfer: 0.65, roughness: 0.02, seamResponse: 0.3 },
  slow: { name: 'Slow pitch', restitution: 0.45, friction: 0.35, rolling: 0.07, spinTransfer: 0.85, roughness: 0.07, seamResponse: 0.4 },
  // Damp: moisture under the surface: the ball skids and stops (low, slower bounce), grips and seams most, turns
  // moderately; variable where the top is drying.
  damp: { name: 'Damp pitch', restitution: 0.43, friction: 0.4, rolling: 0.08, spinTransfer: 0.75, roughness: 0.09, seamResponse: 1.0 },
} as const satisfies Record<string, SurfaceProfile>;

export const OUTFIELDS = {
  standard: { name: 'Standard outfield', restitution: 0.35, friction: 0.45, rolling: 0.11, spinTransfer: 0.5, roughness: 0.05, seamResponse: 0, grassDrag: 0.13 },
  fast: { name: 'Fast outfield', restitution: 0.38, friction: 0.38, rolling: 0.075, spinTransfer: 0.5, roughness: 0.03, seamResponse: 0, grassDrag: 0.09 },
  slow: { name: 'Slow outfield', restitution: 0.3, friction: 0.55, rolling: 0.16, spinTransfer: 0.5, roughness: 0.08, seamResponse: 0, grassDrag: 0.19 },
} as const satisfies Record<string, SurfaceProfile>;

export type PitchKind = keyof typeof PITCHES;
export type OutfieldKind = keyof typeof OUTFIELDS;

/** The prepared pitch strip: 3.05 m wide (Law 6), extended a little beyond the stumps. */
export const PITCH_HALF_WIDTH = 1.525;
export const PITCH_HALF_LENGTH = 11.2;

export function onPitchStrip(x: number, z: number): boolean {
  return Math.abs(x) <= PITCH_HALF_WIDTH && Math.abs(z) <= PITCH_HALF_LENGTH;
}
