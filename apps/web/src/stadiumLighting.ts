import type { CamState } from './cameraDirector';

export function shadowHalfSpan(state: CamState) {
  return state === 'batting' || state === 'delivery' || state === 'wicket' ? 14 : 30;
}

export function stadiumMSAA(quality: string, cameraActive: boolean, requested: boolean) {
  return quality !== 'low' && !cameraActive && requested;
}

/** Graphics V3 step 1: image-based light carries the ambient term (PMREM HDRI on scene.environment); the hemisphere
 * light is lowered to compensate so the total ambient stays close to the old balance. */
export const AMBIENT = {
  day: { environment: 0.8, hemisphere: 0.3 },
  night: { environment: 0.4, hemisphere: 0.32 },
} as const;
