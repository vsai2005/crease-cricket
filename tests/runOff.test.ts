import { readFileSync } from 'node:fs';
import { AnimationClip, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { poseRunning, type Strides } from '../apps/web/src/render/gait';
import { ACTION_OVER, bodyRuns, footHeld, legsRun, PoseMix, runOff, runOffSeconds, STEP_THROUGH } from '../apps/web/src/render/runOff';
import { characterRig } from './characterRigFixture';

const from = { x: .38, z: -9.42 }, to = { x: 1.36, z: -5.5 }, DT = 1 / 120;
const clips = ['field_ual', 'match_moves'].flatMap(f => (JSON.parse(readFileSync(new URL(`../public/assets/anim/${f}.json`, import.meta.url), 'utf8')) as { clips: (Parameters<typeof AnimationClip.parse>[0] & { name: string })[] }).clips);
const clip = (name: string) => AnimationClip.parse(clips.find(c => c.name === name)!), strides: Strides = { walk: clip('Go_Walk'), jog: clip('Go_Jog'), run: clip('Go_Run'), long: clip('UAL_Jog') };

describe('the bowler after the release', () => {
  for (const pace of [true, false]) it(`${pace ? 'a fast bowler' : 'a spinner'} runs it off without a jump and stops where the match has him`, () => {
    const stops = runOffSeconds(pace); let was = runOff(from, to, 0, stops), top = 0;
    expect([was.x, was.z]).toEqual([from.x, from.z]);
    for (let t = DT; t < stops + .2; t += DT) {
      const now = runOff(from, to, t, stops), gone = Math.hypot(now.x - was.x, now.z - was.z) / DT;
      // The speed he is said to have is the one he has; he never goes back, nor faster than a jog into the wicketkeeper's ground.
      expect(Math.abs(gone - (now.speed + was.speed) / 2)).toBeLessThan(.12);
      expect(now.z).toBeGreaterThanOrEqual(was.z - 1e-9); expect(now.cycles).toBeGreaterThanOrEqual(was.cycles - 1e-4);
      expect(Math.abs(now.speed - was.speed)).toBeLessThan(.2);
      top = Math.max(top, now.speed); was = now;
    }
    expect(was.x).toBeCloseTo(to.x, 6); expect(was.z).toBeCloseTo(to.z, 6); expect(was.speed).toBe(0);
    expect(top).toBeGreaterThan(2.6); expect(top).toBeLessThan(4.6);
  });
  it('comes down on the back foot half a stride after the front one, and leaves the pitch on his own side', () => {
    expect(runOff(from, to, STEP_THROUGH, 1.75).cycles).toBeCloseTo(.5, 9);
    expect(runOff(from, to, 0, 1.75).cycles).toBeLessThan(.2); expect(runOff(from, to, 0, 1.75).cycles).toBeGreaterThan(-.15);
    expect(runOff(from, to, 0, 1.75).yaw).toBeCloseTo(0, 9);
    expect(runOff(from, to, 1.2, 1.75).yaw).toBeGreaterThan(.2); expect(runOff(from, { x: -1.36, z: -5.5 }, 1.2, 1.75).yaw).toBeLessThan(-.2);
  });
  it('holds the front foot until the hips are past it, then lets the run have the legs first and the arms later', () => {
    expect(footHeld(0)).toBe(1); expect(footHeld(.15)).toBe(1); expect(footHeld(.33)).toBe(0);
    expect(legsRun(.05)).toBe(0); expect(legsRun(.33)).toBe(1); expect(bodyRuns(.33)).toBe(0); expect(bodyRuns(ACTION_OVER)).toBe(1);
  });
  it('lays the action over the run bone by bone', () => {
    const rig = characterRig('bowler'), mix = new PoseMix(rig), q = (b: string) => rig.b(b).quaternion.clone().normalize();
    rig.reset(); rig.b('upperarm_r').quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), .8)); const arm = q('upperarm_r'), thigh = q('thigh_l');
    mix.keep(); poseRunning(rig, strides, .3, 3.5); const ranArm = q('upperarm_r'), ranThigh = q('thigh_l');
    mix.show(1, 0);
    expect(q('thigh_l').angleTo(ranThigh)).toBeLessThan(1e-3); expect(q('upperarm_r').angleTo(arm)).toBeLessThan(1e-3);
    expect(ranThigh.angleTo(thigh)).toBeGreaterThan(.1); expect(ranArm.angleTo(arm)).toBeGreaterThan(.1);
  });
});
