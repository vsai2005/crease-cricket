import { Matrix4, Quaternion, Vector3 } from 'three';
import grip from '../../../tools/cricket/batting_grip.json';
import type { Side } from './rig';

export const BATTING_GRIP = grip;
export const TOP_PALM_Y = grip.handleEnd - grip.gloveHalfWidth - grip.gloveClearance;
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** Project the shared batting elbow pole into the same bend plane as the clip solver. */
export function battingElbowPole(shoulder: Vector3, wrist: Vector3, topSide: Side, top: boolean) {
  const along = wrist.clone().sub(shoulder).normalize();
  const [x, y, z] = top ? grip.topElbowPole : grip.bottomElbowPole;
  const pole = new Vector3(topSide === 'l' ? x : -x, y, z);
  pole.addScaledVector(along, -pole.dot(along));
  if (pole.lengthSq() < 1e-8) {
    pole.copy(Math.abs(along.y) < 0.9 ? UP : FORWARD).addScaledVector(along, -pole.dot(along));
  }
  return pole.normalize();
}

/** Both sets of fingers wrap toward the outside edge. The anatomical palms face inward from opposite sides. */
export function gripFrame(bat: Quaternion, topSide: Side, top: boolean) {
  const h = topSide === 'l' ? 1 : -1;
  const angle = (top ? grip.topAngle : grip.bottomAngle) * Math.PI / 180;
  const up = UP.clone().applyQuaternion(bat);
  const fingers = new Vector3(-h * Math.cos(angle), 0, Math.sin(angle)).applyQuaternion(bat);
  const palm = fingers.clone().cross(up).multiplyScalar(h * (top ? 1 : -1));
  const offset = up.clone().multiplyScalar(TOP_PALM_Y - (top ? 0 : grip.spacing))
    .addScaledVector(palm, -grip.palmRadius);
  return { fingers, palm, offset };
}

/** Reverse the top hand's roll to recover the hitting face from its dorsal normal. */
export function batFrameFromTopHand(palm: Vector3, up: Vector3, topSide: Side) {
  const dorsal = palm.clone().negate();
  const y = up.clone().normalize();
  const z = dorsal.addScaledVector(y, -dorsal.dot(y)).normalize()
    .applyAxisAngle(y, (topSide === 'l' ? -1 : 1) * grip.topAngle * Math.PI / 180);
  const x = y.clone().cross(z);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}
