import type { CamState } from './cameraDirector';

export function shadowHalfSpan(state: CamState) {
  return state === 'batting' || state === 'delivery' || state === 'wicket' ? 14 : 30;
}

export function stadiumMSAA(quality: string, cameraActive: boolean, requested: boolean) {
  return quality !== 'low' && !cameraActive && requested;
}
