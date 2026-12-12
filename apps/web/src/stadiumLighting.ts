import type { CamState } from './cameraDirector';

/** Graphics V3 step 3: the sun's shadow box per camera state (half span in metres, centre along the pitch, +z toward the
 * striker). CSM was measured out (one 4096 pass already costs 6.6 ms on an Intel UHD; cascades re-draw the casters per
 * cascade), so the single map is kept tight instead: batting views cover the bowler at release (z -10.6), the striker
 * (9.5) and a keeper standing up (13.6) at +7 % texel density; wide views cover every shadow-casting player. */
export function shadowFrame(state: CamState): { halfSpan: number; centerZ: number } {
  return state === 'batting' || state === 'delivery' || state === 'wicket' ? { halfSpan: 13, centerZ: 2 } : { halfSpan: 26, centerZ: 0 };
}

export function shadowHalfSpan(state: CamState) {
  return shadowFrame(state).halfSpan;
}

/** Scene props too small to need a sun shadow (their own shading / contact shadow is enough). */
export const NO_SHADOW_PROPS = /^(PitchMarker|PitchMarkerRing|PitchMarkerFill|BigScreen|HandBall)$/;

export function stadiumMSAA(quality: string, cameraActive: boolean, requested: boolean) {
  return quality !== 'low' && !cameraActive && requested;
}

/** Graphics V3 step 1: image-based light carries the ambient term (PMREM HDRI on scene.environment); the hemisphere
 * light is lowered to compensate so the total ambient stays close to the old balance. */
export const AMBIENT = {
  day: { environment: 0.8, hemisphere: 0.3 },
  night: { environment: 0.4, hemisphere: 0.32 },
} as const;
