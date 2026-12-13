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

/** Graphics V3 step 9: sky backdrop brightness (scene.backgroundIntensity). Night is a dark sky under floodlights;
 * the environment lighting keeps AMBIENT's intensity. */
export const SKY_BACKGROUND = { day: 1, night: 0.35 } as const;
/** Floodlight lens panels' emissive intensity: at night well above the bloom threshold (0.9), so they glow. */
export const FLOODLIGHT_EMISSIVE = { day: 0.12, night: 9 } as const;

/**
 * Azimuth (radians, three.js equirect convention: atan2(z, x)) of the brightest texel above the horizon of an RGBA
 * equirectangular sky (half floats as three's HDRLoader gives them, or floats). Returns null for an empty image.
 */
export function skyPeakAzimuth(data: ArrayLike<number>, width: number, height: number, halfFloat: (v: number) => number = v => v): number | null {
  let best = -1, bestX = -1;
  for (let y = 0; y < Math.floor(height / 2); y++) for (let x = 0; x < width; x++) {
    const o = 4 * (y * width + x);
    const l = 0.2126 * halfFloat(data[o]) + 0.7152 * halfFloat(data[o + 1]) + 0.0722 * halfFloat(data[o + 2]);
    if (l > best) { best = l; bestX = x; }
  }
  return bestX < 0 ? null : ((bestX + 0.5) / width - 0.5) * Math.PI * 2;
}

/** Y rotation (scene.backgroundRotation / environmentRotation) that puts the sky's peak at the key light's azimuth.
 * three.js samples the sky at R^T * direction, so a sky feature at azimuth p appears at p - yaw. */
export function skyYawToKey(peakAzimuth: number, keyAzimuth: number): number {
  const d = peakAzimuth - keyAzimuth;
  return Math.atan2(Math.sin(d), Math.cos(d));
}
