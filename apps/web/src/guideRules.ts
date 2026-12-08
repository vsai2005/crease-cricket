import type { MovementMode, PoseFrame } from '../../../packages/motion-sdk/index';

/**
 * Live "where should I stand" guidance from the latest pose frame. Pure so it can be unit-tested.
 * Landmarks are in the raw (un-mirrored) camera image; the preview the player sees is mirrored, so a person cut off at the
 * raw LEFT edge appears at the displayed RIGHT edge and must step to their own left (mirror behaviour).
 * Thresholds are starting values and have NOT been validated against real people yet.
 */
export type GuideCode = 'no-person' | 'closer' | 'back' | 'left' | 'right' | 'feet' | 'hands' | 'light' | 'hold' | 'good';
export type Guide = { code: GuideCode; ok: boolean; message: string; arrow: 'up' | 'down' | 'left' | 'right' | null };

export const GUIDE_LIMITS = { edge: 0.03, minShoulderFrac: 0.1, maxShoulderFrac: 0.3, centerTolerance: 0.15, darkLuma: 55, minVisibility: 0.5 };

const LS = 11, RS = 12, LW = 15, RW = 16, LH = 23, RH = 24, LA = 27, RA = 28;

/** @param stance legacy stance rules (hands together / at waist). The free-position V2 pipeline passes false. */
export function guideFor(frame: PoseFrame | null, mode: MovementMode, brightness: number | null, calibrating: boolean, stance = true): Guide {
  const G = GUIDE_LIMITS;
  if (brightness !== null && brightness < G.darkLuma) return { code: 'light', ok: false, message: 'Too dark. Face a light or turn one on.', arrow: null };
  const lm = frame?.landmarks;
  if (!frame || !lm || lm.length < 33 * 4) return { code: 'no-person', ok: false, message: 'Step into the camera view.', arrow: null };
  const x = (i: number) => lm[i * 4], y = (i: number) => lm[i * 4 + 1], v = (i: number) => lm[i * 4 + 3];
  const need = mode === 'full' ? [LS, RS, LW, RW, LH, RH, LA, RA] : [LS, RS, LW, RW, LH, RH];
  const outside = (i: number) => !(x(i) > G.edge && x(i) < 1 - G.edge && y(i) > G.edge && y(i) < 1 - G.edge);

  if (need.every(i => !(v(i) >= G.minVisibility))) return { code: 'no-person', ok: false, message: 'Step into the camera view.', arrow: null };
  // Cut off by an edge: tell them which way to move. Bottom/top => step back; sides => shift (mirror-aware).
  const cutBottom = need.some(i => y(i) >= 1 - G.edge), cutTop = need.some(i => y(i) <= G.edge);
  const cutRawLeft = need.some(i => x(i) <= G.edge), cutRawRight = need.some(i => x(i) >= 1 - G.edge);
  if (cutBottom && (mode === 'full' && [LA, RA].some(i => y(i) >= 1 - G.edge))) return { code: 'feet', ok: false, message: 'Go back a little so your legs and feet are visible.', arrow: 'down' };
  if (cutBottom || cutTop) return { code: 'back', ok: false, message: mode === 'full' ? 'Go back a little so your whole body is visible.' : 'Go back a little so your waist and hands are visible.', arrow: 'down' };
  if (cutRawLeft && !cutRawRight) return { code: 'left', ok: false, message: 'Move left.', arrow: 'left' };
  if (cutRawRight && !cutRawLeft) return { code: 'right', ok: false, message: 'Move right.', arrow: 'right' };

  const hidden = need.filter(i => outside(i) || v(i) < G.minVisibility);
  const shoulderW = Math.abs(x(RS) - x(LS));
  if (hidden.length === need.length) return { code: 'no-person', ok: false, message: 'Step into the camera view.', arrow: null };
  if (shoulderW > 0 && shoulderW < G.minShoulderFrac) return { code: 'closer', ok: false, message: 'Move a little closer.', arrow: 'up' };
  if (shoulderW > G.maxShoulderFrac) return { code: 'back', ok: false, message: 'Move back a little.', arrow: 'down' };
  if (hidden.some(i => i === LA || i === RA)) return { code: 'feet', ok: false, message: 'Go back a little so your legs and feet are visible.', arrow: 'down' };
  if (hidden.some(i => i === LH || i === RH)) return { code: 'back', ok: false, message: 'Go back a little so your waist and hands are visible.', arrow: 'down' };
  if (hidden.some(i => i === LW || i === RW)) return { code: 'hands', ok: false, message: 'Bring both hands together in front, at waist height.', arrow: null };
  if (hidden.length) return { code: 'no-person', ok: false, message: 'Keep your shoulders and hands in view.', arrow: null };

  // Same stance rules calibration enforces (packages/motion-core StanceCalibration): hands together, not above the shoulders.
  const a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
  const sw = Math.hypot((x(RS) - x(LS)) * a, y(RS) - y(LS));
  const grip = Math.hypot((x(RW) - x(LW)) * a, y(RW) - y(LW)) / sw;
  const handsY = ((y(LW) + y(RW)) / 2 - (y(LS) + y(RS)) / 2) / sw;
  if (stance && handsY < -0.2) return { code: 'hands', ok: false, message: 'Lower your hands to waist height.', arrow: 'down' };
  if (stance && grip > 0.7) return { code: 'hands', ok: false, message: 'Bring your hands together, like holding a bat.', arrow: null };

  if (!stance) return calibrating
    ? { code: 'hold', ok: true, message: 'Hold on…', arrow: null }
    : { code: 'good', ok: true, message: 'Ready to play. Swing naturally.', arrow: null };
  const displayedCenter = 1 - (x(LS) + x(RS)) / 2; // mirrored preview
  if (displayedCenter > 0.5 + G.centerTolerance) return { code: 'left', ok: false, message: 'Step a little to your left.', arrow: 'left' };
  if (displayedCenter < 0.5 - G.centerTolerance) return { code: 'right', ok: false, message: 'Step a little to your right.', arrow: 'right' };
  return calibrating
    ? { code: 'hold', ok: true, message: 'Perfect. Hold still…', arrow: null }
    : { code: 'good', ok: true, message: 'Good spot. Hold your hands together at waist height.', arrow: null };
}
