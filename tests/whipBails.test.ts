import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { FielderView, GameSnapshot } from '../packages/cricket';
import { STRIKER_CREASE_Z, WICKET_HEIGHT, WICKET_Z } from '../packages/cricket/config';
import { poseWhip, whipBails } from '../apps/web/src/render/whipBails';
import { characterRig } from './characterRigFixture';

const man = (x: number, z: number, hasBall = true) => ({ id: 1, role: 'keeper', state: 'collect', x, z, vx: 0, vz: 0, hasBall }) as unknown as FielderView;
const runner = (z: number, v = 0, state = 'running') => ({ id: 0, x: -1, z, v, state, ground: z, target: 'striker', striker: true });
const play = (time: number, runners: unknown[], events: unknown[]) => ({ time, stage: 'in-play', runners, events }) as unknown as GameSnapshot;
const taken = { type: 'collect', fielder: 1, t: 5, x: .3, y: 1, z: WICKET_Z + .4 }, broke = (t: number) => ({ type: 'wicket-broken', fielder: 1, detail: 'by hand', end: 'striker', t });

describe('breaking the wicket with the ball in the hands', () => {
  const short = runner(STRIKER_CREASE_Z - 1, 5), far = runner(-8, 0, 'set');
  it('goes for the bails at once when a batter is short of his ground, and is there when the match takes them off', () => {
    const at = (t: number) => whipBails(man(.4, WICKET_Z + .6), play(t, [short, far], [taken]))!;
    expect(at(5).reach).toBe(0); expect(at(5.06).reach).toBeCloseTo(.5, 1); expect(at(5.12).reach).toBe(1); expect(at(5.12).z).toBe(WICKET_Z);
    const through = whipBails(man(.4, WICKET_Z + .6), play(5.2, [short, far], [taken, broke(5.12)]))!;
    expect(through.reach).toBe(1); expect(through.through).toBeGreaterThan(.5);
    expect(whipBails(man(.4, WICKET_Z + .6), play(5.6, [short, far], [taken, broke(5.12)]))).toBeNull();
  });
  it('leaves the bails alone when nobody can be out, when he has no ball, and away from the stumps', () => {
    const home = runner(STRIKER_CREASE_Z + .5, 0, 'set');
    expect(whipBails(man(.4, WICKET_Z + .6), play(5.1, [home, far], [taken]))).toBeNull();
    expect(whipBails(man(.4, WICKET_Z + .6, false), play(5.1, [short, far], []))).toBeNull();
    expect(whipBails(man(6, WICKET_Z + 5), play(5.1, [short, far], [taken]))).toBeNull();
  });
  for (const [x, z] of [[0, .7], [.45, .55], [-.6, .3], [0, 1.1]] as const) it(`brings both hands to the top of the stumps ${Math.hypot(x, z).toFixed(2)} m away, his feet where they are`, () => {
    const rig = characterRig('fielder'); rig.reset(); rig.root.updateMatrixWorld(true);
    const at = (b: string) => rig.b(b).getWorldPosition(new Vector3()), feet = ['foot_l', 'foot_r'].map(at), bails = new Vector3(x, WICKET_HEIGHT, z);
    poseWhip(rig, new Vector3(x, 0, z), { z: WICKET_Z, since: .12, reach: 1, through: .3 }); rig.root.updateMatrixWorld(true);
    for (const b of ['middle_01_l', 'middle_01_r']) expect(at(b).distanceTo(bails), b).toBeLessThan(.2);
    ['foot_l', 'foot_r'].forEach((b, i) => expect(at(b).distanceTo(feet[i])).toBeLessThan(.03));
  });
});
