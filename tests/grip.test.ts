import { Quaternion, Vector3, MathUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { bakedTopGrip, BATTING_GRIP, TOP_PALM_Y, batFrameFromTopHand, gripFrame } from '../apps/web/src/battingGrip';
import { batQuatFromBlade, poseBatter, poseBatterBody, poseBatterLive, stanceRoll } from '../apps/web/src/poses';
import { characterRig } from './characterRigFixture';

describe('bat handle grip', () => {
  // Deliberate change (2026-12-24): both hands were on the handle the wrong way round, the thumbs towards its top, and the wrists folded by
  // more than 110 degrees. (https://www.pitchvision.com: the Vs of thumb and forefinger in line, between the spine of the bat and its outside edge.)
  for (const topSide of ['l', 'r'] as const) {
    it(`holds it with the thumbs next to the blade and the two Vs in line down its back (${topSide} on top)`, () => {
      const bat = new Quaternion().setFromAxisAngle(new Vector3(0.4, 0.2, 0.8).normalize(), 1.2);
      const [outside, up, face] = [new Vector3(topSide === 'l' ? -1 : 1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map(v => v.applyQuaternion(bat));
      const top = gripFrame(bat, topSide, true), bottom = gripFrame(bat, topSide, false);
      // The side of the thumb: palm x fingers on a left hand, the other way on a right one.
      const thumb = (hand: { fingers: Vector3; palm: Vector3 }, left: boolean) => hand.palm.clone().cross(hand.fingers).multiplyScalar(left ? 1 : -1);
      expect(thumb(top, topSide === 'l').dot(up)).toBeLessThan(-0.8);
      expect(thumb(bottom, topSide === 'r').dot(up)).toBeLessThan(-0.8);
      // The back of the top hand to the bowler and the off side, the palm of the bottom one behind the handle.
      expect(top.palm.dot(face)).toBeLessThan(-0.5); expect(top.palm.dot(outside)).toBeLessThan(-0.5);
      expect(bottom.palm.dot(face)).toBeGreaterThan(0.5);
      const v = (hand: { fingers: Vector3 }) => { const web = hand.fingers.clone().negate(); web.addScaledVector(up, -web.dot(up)); return MathUtils.radToDeg(Math.atan2(web.dot(outside), -web.dot(face))); };
      for (const hand of [top, bottom]) { expect(v(hand)).toBeGreaterThan(15); expect(v(hand)).toBeLessThan(45); }
      expect(Math.abs(v(top) - v(bottom))).toBeLessThan(5);
      expect(top.offset.clone().sub(bottom.offset).dot(up)).toBeCloseTo(0.09, 8);
      expect(TOP_PALM_Y).toBeCloseTo(0.12, 8);
      // The recorded strokes: the bat is still read out of the hand as it was put on it there.
      const baked = bakedTopGrip(bat, topSide);
      expect(batFrameFromTopHand(baked.palm, up, topSide).angleTo(bat)).toBeLessThan(1e-6);
    });
  }

  for (const hand of ['right', 'left'] as const) {
    it(`seats both ${hand}-handed palms in stance, bat-only and tracked body poses`, () => {
      const rig = characterRig('batter');
      const h = hand === 'right' ? 1 : -1;
      const grip = new Vector3(-0.36 * h, 1.10, 0.35);
      const blade = new Vector3(-0.1 * h, -0.7, 0.1).normalize();
      const check = ({ batQuat, batOrigin, topSide }: ReturnType<typeof poseBatter>) => {
        rig.root.updateMatrixWorld(true);
        for (const top of [true, false]) {
          const side = top ? topSide : topSide === 'l' ? 'r' : 'l';
          const frame = gripFrame(batQuat, topSide, top);
          const name = side === 'l' ? 'Socket_BatGrip_L' : 'Socket_BatGrip';
          const palm = rig.b(name).getWorldPosition(new Vector3());
          expect(palm.distanceTo(batOrigin.clone().add(frame.offset))).toBeLessThan(0.01);
          expect(rig.palmNormal(side).angleTo(frame.palm)).toBeLessThan(1e-5);
          // Thumb and fingers close round the handle from its two sides.
          const round = (name: string) => rig.b(`${name}_${side}`).getWorldPosition(new Vector3()).sub(batOrigin).applyQuaternion(batQuat.clone().invert());
          const tip = round('thumb_03'); expect(Math.hypot(tip.x, tip.z)).toBeLessThan(0.042);
          for (const f of ['index_03', 'middle_03', 'ring_03']) { const at = round(f); expect(Math.hypot(at.x, at.z), f).toBeLessThan(0.056); } // the ring finger of the bottom hand is loose in defence
          if (top) {
            const up = new Vector3(0, 1, 0).applyQuaternion(batQuat);
            const topJoint = Math.max(...['thumb_01', 'thumb_02', 'thumb_03', 'index_01', 'index_02', 'index_03', 'pinky_01']
              .map(n => rig.b(`${n}_${side}`).getWorldPosition(new Vector3()).sub(batOrigin).dot(up)));
            const clearance = BATTING_GRIP.handleEnd - topJoint - BATTING_GRIP.glovePadding;
            expect(clearance).toBeGreaterThan(0);
            expect(clearance).toBeLessThan(0.035);
          }
        }
      };
      check(poseBatter(rig, 'straight', 0, hand, 0));
      for (const shot of ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'] as const) {
        for (let frame = 1; frame <= 50; frame++) {
          check(poseBatter(rig, shot, frame / 50, hand, 0));
        }
      }
      // Same reference arcs and camera space as the browser probe, with the root still at its guard.
      for (let i = 0; i <= 20; i++) {
        const k = i / 20, pitch = MathUtils.degToRad(-150 + 300 * k), azimuth = MathUtils.degToRad(80 - 160 * k);
        check(poseBatterLive(rig, new Vector3(-.4 * h, 1.05 - .15 * Math.sin(k * Math.PI), .3 + .25 * Math.sin(pitch)),
          new Vector3(-.12 * h, -Math.cos(pitch), Math.sin(pitch)).normalize(), hand));
        check(poseBatterLive(rig, new Vector3((-.75 + .6 * k) * h, 1.2, .45),
          new Vector3(-Math.sin(azimuth) * h, -.15, Math.cos(azimuth)).normalize(), hand));
      }
      check(poseBatterLive(rig, grip, blade, hand));
      check(poseBatterBody(rig, grip, blade, hand, {
        hipsTurn: -0.9 * h, shouldersTurn: -1.1 * h, leanFwd: 0.2, leanSide: 0, drop: 0.1,
        headYaw: 0, headPitch: 0, headRoll: 0, footL: null, footR: null, freeHand: null,
      }));
    });
  }
});

describe('which way the bat looks', () => {
  const face = (q: Quaternion) => new Vector3(0, 0, 1).applyQuaternion(q);
  it('looks at the bowler with the toe down and goes round with the bat, never over to its back', () => {
    expect(face(batQuatFromBlade(new Vector3(0, -1, 0))).z).toBeCloseTo(1, 6);
    // Lifted back over the shoulder, the face goes under it; brought up in front, over it.
    expect(face(batQuatFromBlade(new Vector3(0, 0, -1))).y).toBeCloseTo(-1, 6); expect(face(batQuatFromBlade(new Vector3(0, 0, 1))).y).toBeCloseTo(1, 6);
    for (const plane of [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(.6, 0, -.8)]) {
      let was: Quaternion | undefined;
      for (let a = -170; a <= 170; a += 2) {
        const r = MathUtils.degToRad(a), q = batQuatFromBlade(new Vector3(0, -Math.cos(r), 0).addScaledVector(plane, Math.sin(r)));
        expect(new Vector3(0, -1, 0).applyQuaternion(q).angleTo(new Vector3(0, -Math.cos(r), 0).addScaledVector(plane, Math.sin(r)))).toBeLessThan(1e-3);
        if (was) expect(MathUtils.radToDeg(q.angleTo(was))).toBeLessThan(2.1);
        was = q;
      }
    }
  });
  it('turns the grip of the waiting stance a good quarter round, and leaves the strokes alone', () => {
    expect(MathUtils.radToDeg(stanceRoll(0))).toBeCloseTo(-97, 6);
    let was = stanceRoll(0); for (let p = .01; p <= .3; p += .01) { const now = stanceRoll(p); expect(now).toBeGreaterThanOrEqual(was); was = now; }
    expect(stanceRoll(.3)).toBeCloseTo(0, 9); expect(stanceRoll(.42)).toBeCloseTo(0, 9); expect(stanceRoll(1)).toBeCloseTo(0, 9);
  });
});
