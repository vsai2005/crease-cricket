import { MathUtils, Vector3 } from 'three';
import style from './armStyle.json';

/**
 * The arms of a batting stroke, worked out once for every moment of it by tools/arm_style.mjs: where the elbows are, how the handle lies
 * across the palms, and how the wrists turn the bat over in the finish. The recording gives the way of the bat; with the hands as a
 * batter has them these are what is left to choose. Figures are for a right-hander (a left-hander is drawn as his mirror picture).
 */
export interface ArmStyle { /** The bat about its own handle (radians), beside `stanceRoll`. */ roll: number; /** Ways the elbows point, in his own frame. */ top: Vector3; bottom: Vector3; /** Steeper (+) or flatter in the palm (degrees). */ slant: readonly [top: number, bottom: number] }
type Shot = keyof typeof style.shots;

const top = new Vector3(), bottom = new Vector3(), next = new Vector3();
/** `progress` 0 to 1, as the strokes are recorded; 0 is the stance. The vectors are written over by the next call. */
export function armStyle(shot: string, progress: number): ArmStyle {
  const s = style.shots[(shot in style.shots ? shot : 'straight') as Shot], at = MathUtils.clamp(progress, 0, 1) * (style.samples - 1), i = Math.min(style.samples - 2, Math.floor(at)), k = at - i;
  const mix = (list: readonly number[]) => MathUtils.lerp(list[i], list[i + 1], k), way = (list: readonly number[][], out: Vector3) => out.fromArray(list[i]).lerp(next.fromArray(list[i + 1]), k).normalize();
  return { roll: mix(s.roll) * MathUtils.DEG2RAD, top: way(s.top, top), bottom: way(s.bottom, bottom), slant: [mix(s.slant[0]), mix(s.slant[1])] };
}
