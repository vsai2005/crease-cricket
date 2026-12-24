import { MathUtils, Quaternion, Vector3 } from 'three';
import type { FielderView, GameSnapshot } from '../../../../packages/cricket';
import { WICKET_HEIGHT, WICKET_Z } from '../../../../packages/cricket/config';
import { creaseZ, inGround } from '../../../../packages/cricket/running';
import { setWorldQuaternion, type HumanRig } from '../rig';
import { turn } from './cricketPoses';

/**
 * The wicket broken by a man with the ball in his hands: they go from where he took it straight to the bails and on through them. The match
 * takes the bails off a moment after he has the ball, if somebody is short of his ground; he stood there with his hands at his chest, or
 * took his arm back to throw.
 */
export interface Whip { /** Which stumps (z). */ z: number; /** Since he took the ball (s). */ since: number; /** 0 where he took it, 1 at the bails. */ reach: number; /** On through them, 0 to 1. */ through: number }

/** The match lets him break it this long after he took the ball, from this near (packages/cricket tryBreakWicket). */
const HELD = .12, NEAR = 1.6;
/** Afterwards his hands go through, and come away again (s). */
const THROUGH = .13, AWAY = .3;
const ends = ['striker', 'bowler'] as const;

export function whipBails(a: FielderView, s: GameSnapshot): Whip | null {
  const taken = s.events?.filter(e => e.type === 'collect' && e.fielder === a.id).at(-1), since = taken ? s.time - taken.t : Infinity;
  const broke = s.events?.filter(e => e.type === 'wicket-broken' && e.fielder === a.id).at(-1);
  if (broke) {
    const age = s.time - broke.t;
    return age >= 0 && age < AWAY ? { z: broke.end === 'bowler' ? -WICKET_Z : WICKET_Z, since: HELD + age, reach: 1 - MathUtils.smoothstep(age, THROUGH, AWAY), through: MathUtils.smoothstep(age, 0, THROUGH) } : null;
  }
  if (!a.hasBall || s.stage !== 'in-play' || !taken) return null;
  for (const end of ends) {
    const z = end === 'bowler' ? -WICKET_Z : WICKET_Z, far = Math.hypot(a.x, a.z - z);
    if (far > NEAR + .7) continue;
    // Whose ground it is: the nearer batter's.
    const [who] = (s.runners ?? []).filter(r => r.state !== 'out').sort((p, q) => Math.abs(p.z - z) - Math.abs(q.z - z));
    if (!who || (inGround(who, end) && !(Math.abs(who.v) > .8 && Math.abs(who.ground - creaseZ(end)) < .5))) continue;
    // Coming to them with the ball, the hands go out over the last steps.
    return { z, since, reach: MathUtils.smoothstep(since, 0, HELD) * (1 - MathUtils.smoothstep(far, NEAR - .2, NEAR + .7)), through: 0 };
  }
  return null;
}

const mid = new Vector3(), at = new Vector3(), way = new Vector3();
/** Over the pose of the take: the hands to the bails (`stumps`, on the ground in his own frame), the body after them, the feet where they are. */
export function poseWhip(rig: HumanRig, stumps: Vector3, { reach, through }: Whip): void {
  if (reach <= 0) return;
  const far = Math.max(.05, Math.hypot(stumps.x, stumps.z)), x = stumps.x / far, z = stumps.z / far;
  const feet = (['l', 'r'] as const).map(side => { const foot = rig.b(`foot_${side}`); return { side, p: foot.getWorldPosition(new Vector3()), q: foot.getWorldQuaternion(new Quaternion()) }; });
  const stand = () => { for (const { side, p, q } of feet) setWorldQuaternion(rig.ik(side, 'leg', p, new Vector3(side === 'l' ? .35 : -.35, 0, 1).transformDirection(rig.root.matrixWorld)), q); };
  const go = MathUtils.clamp(far - .62, 0, .36) * reach;
  rig.translatePelvis(new Vector3(x * go, -.1 * reach - .25 * go, z * go));
  // He leans over towards them, turning the shoulders if they are at his side.
  const lean = MathUtils.clamp(.2 + (far - .5) * .55, .2, .62) * reach, round = MathUtils.clamp(Math.atan2(x, z), -1.1, 1.1) * reach;
  turn(rig, 'spine_01', lean * z * .5, round * .35, -lean * x * .5, true); turn(rig, 'spine_02', lean * z * .5, round * .35, -lean * x * .5, true);
  // The wrists stop a hand's length short of the bails and go on past them; the ball is between the palms.
  at.set(stumps.x, stumps.y + WICKET_HEIGHT + .05 - .05 * through, stumps.z).addScaledVector(way.set(x, 0, z), -.13 + .3 * through);
  // As far as his arms are too short for it he gets down to it.
  rig.root.updateMatrixWorld(true);
  const spot = (b: string) => rig.root.worldToLocal(rig.b(b).getWorldPosition(new Vector3())), [shoulder, elbow, wristAt] = ['upperarm_', 'lowerarm_', 'hand_'].map(b => [spot(b + 'l'), spot(b + 'r')]);
  const arm = shoulder[0].distanceTo(elbow[0]) + elbow[0].distanceTo(wristAt[0]), want = at.clone().sub(shoulder[0].add(shoulder[1]).multiplyScalar(.5)), short = MathUtils.clamp(want.length() - arm * .9, 0, .5) * reach;
  if (short > 0) rig.translatePelvis(want.normalize().multiplyScalar(short));
  stand();
  rig.root.updateMatrixWorld(true);
  const hands = (['l', 'r'] as const).map(side => rig.root.worldToLocal(rig.b(`hand_${side}`).getWorldPosition(new Vector3())));
  mid.addVectors(hands[0], hands[1]).multiplyScalar(.5);
  at.lerp(mid, 1 - reach);
  for (const [i, side] of (['l', 'r'] as const).entries()) {
    const sign = side === 'l' ? 1 : -1, wrist = hands[i].clone().sub(mid).multiplyScalar(1 - reach).add(at).add(new Vector3(z, 0, -x).multiplyScalar(sign * .055 * reach));
    rig.ik(side, 'arm', rig.toWorld(wrist), new Vector3(sign, -.7, -.7).transformDirection(rig.root.matrixWorld));
    const hand = rig.b(`hand_${side}`), was = hand.quaternion.clone();
    rig.orientHand(side, new Vector3(x - sign * z * .12, -.18, z + sign * x * .12).normalize().transformDirection(rig.root.matrixWorld), new Vector3(-sign * z, .1, sign * x).normalize().transformDirection(rig.root.matrixWorld));
    hand.quaternion.slerp(was, 1 - reach);
    rig.grip(side, .42);
  }
}
