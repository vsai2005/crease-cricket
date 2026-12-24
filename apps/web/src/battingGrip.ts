import { Matrix4, Quaternion, Vector3 } from 'three';
import grip from '../../../tools/cricket/batting_grip.json';
import type { Side } from './rig';

export const BATTING_GRIP = grip;
export const TOP_PALM_Y = grip.handleEnd - grip.gloveHalfWidth - grip.gloveClearance;
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** Where an elbow goes with no recorded stroke behind it: away from where the hand points, so that the wrist stays straight, and to its own side of the body. */
export function battingElbowPole(shoulder: Vector3, wrist: Vector3, topSide: Side, top: boolean, fingers?: Vector3) {
  const along = wrist.clone().sub(shoulder).normalize();
  const [x, y, z] = top ? grip.topElbowPole : grip.bottomElbowPole;
  const pole = new Vector3(topSide === 'l' ? x : -x, y, z);
  if (fingers) pole.multiplyScalar(.6).sub(fingers);
  pole.addScaledVector(along, -pole.dot(along));
  if (pole.lengthSq() < 1e-8) {
    pole.copy(Math.abs(along.y) < 0.9 ? UP : FORWARD).addScaledVector(along, -pole.dot(along));
  }
  return pole.normalize();
}

/**
 * How a batter holds it. Both hands take the handle like the shaft of an axe, the thumbs and forefingers next to the blade; the V between
 * them lies in line down the back of the bat, towards the outside edge; the fingers go round by the inside edge, the back of the top hand
 * looks to mid-off. The handle lies across the palms at a slant, so the hands point down it and the wrists stay nearly straight; `slant`
 * (degrees): by how much more or less than usual.
 */
export function gripFrame(bat: Quaternion, topSide: Side, top: boolean, slant = 0) {
  const h = topSide === 'l' ? 1 : -1, round = (top ? grip.hold.top : grip.hold.bottom) * Math.PI / 180, along = (grip.hold.along + slant) * Math.PI / 180;
  const up = UP.clone().applyQuaternion(bat), across = new Vector3(h * Math.cos(round), 0, Math.sin(round)).applyQuaternion(bat);
  const palm = across.clone().cross(up).multiplyScalar(top ? -h : h);
  const fingers = across.multiplyScalar(Math.cos(along)).addScaledVector(up, -Math.sin(along));
  // The handle lies at the root of the fingers: the middle of the palm (`offset`, from the bat's origin) stays a little behind it.
  return { fingers, palm, offset: up.clone().multiplyScalar(TOP_PALM_Y - (top ? 0 : grip.spacing)).addScaledVector(palm, -grip.palmRadius).addScaledVector(fingers, -grip.hold.seat) };
}

/**
 * The top hand of the recorded strokes. It was put on the wrong way round there, the thumb towards the top of the handle; the bat is read
 * out of it, and then both hands are set as above.
 */
export function bakedTopGrip(bat: Quaternion, topSide: Side) {
  const h = topSide === 'l' ? 1 : -1, angle = grip.topAngle * Math.PI / 180, up = UP.clone().applyQuaternion(bat);
  const fingers = new Vector3(-h * Math.cos(angle), 0, Math.sin(angle)).applyQuaternion(bat), palm = fingers.clone().cross(up).multiplyScalar(h);
  return { fingers, palm, offset: up.clone().multiplyScalar(TOP_PALM_Y).addScaledVector(palm, -grip.palmRadius) };
}

/** The bat in the recorded top hand (`bakedTopGrip`): its hitting face from the back of that hand. */
export function batFrameFromTopHand(palm: Vector3, up: Vector3, topSide: Side) {
  const dorsal = palm.clone().negate();
  const y = up.clone().normalize();
  const z = dorsal.addScaledVector(y, -dorsal.dot(y)).normalize()
    .applyAxisAngle(y, (topSide === 'l' ? -1 : 1) * grip.topAngle * Math.PI / 180);
  const x = y.clone().cross(z);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}
