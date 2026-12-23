import { readFileSync } from 'node:fs';
import { AnimationClip, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HumanRig } from '../apps/web/src/rig';
import { ACTION_STRIDE, poseRunning, poseWalking, runCycle, RUN_FROM, stridesBetween, walkCycle, type Strides } from '../apps/web/src/render/gait';
import { keepsBall } from '../apps/web/src/render/fieldAim';
import { BOWLERS, bowlerApproach, bowlingTimeline } from '../packages/cricket/bowling';
import type { FielderView, GameSnapshot } from '../packages/cricket';

async function actor(role: string) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }));
  return loader.parseAsync(new Uint8Array(readFileSync(new URL(`../public/assets/${role}.glb`, import.meta.url))).buffer, '');
}
const clips = ['field_ual', 'match_moves'].flatMap(f => (JSON.parse(readFileSync(new URL(`../public/assets/anim/${f}.json`, import.meta.url), 'utf8')) as { clips: (Parameters<typeof AnimationClip.parse>[0] & { name: string })[] }).clips);
const clip = (name: string) => AnimationClip.parse(clips.find(c => c.name === name)!), strides: Strides = { walk: clip('Go_Walk'), jog: clip('Go_Jog'), run: clip('Go_Run'), long: clip('UAL_Jog') };

describe('running', async () => {
  const gltf = await actor('fielder'), rig = new HumanRig(gltf.scene), N = 80;
  rig.reset(); gltf.scene.updateMatrixWorld(true);
  const ground = rig.b('ball_l').getWorldPosition(new Vector3()).y;
  /** The longest part of a stride in which a foot stays where it came down (within 4 cm), as a share of the stride; and how near the turf it is there. */
  const planted = (cover: number, pose: (k: number) => void) => {
    const toes = Array.from({ length: N }, (_, i) => { rig.reset(); pose(i / N); gltf.scene.updateMatrixWorld(true); return ['ball_l', 'ball_r'].map(b => rig.b(b).getWorldPosition(new Vector3())); });
    return [0, 1].map(foot => { const at = (i: number) => { const t = toes[i % N][foot]; return { y: t.y - ground, z: t.z + i * cover / N }; }; let best = 0;
      for (let from = 0; from < N; from++) { let least = Infinity, most = -Infinity, n = 0; for (; n < N; n++) { const p = at(from + n); if (p.y > .035) break; least = Math.min(least, p.z); most = Math.max(most, p.z); if (most - least > .04) break; } best = Math.max(best, n / N); }
      return { share: best, low: Math.min(...toes.map(t => t[foot].y)) - ground }; });
  };
  it('keeps a planted foot on its spot at every speed, walking and running', () => {
    for (const speed of [.6, 1.24, 1.65, 2.1]) for (const { share, low } of planted(walkCycle(speed), k => poseWalking(rig, strides, k, speed))) { expect(share, `walking ${speed} m/s`).toBeGreaterThan(.38); expect(Math.abs(low)).toBeLessThan(.02); }
    for (const speed of [2.3, 3, 4.5, 6, 7.2]) for (const { share, low } of planted(runCycle(speed), k => poseRunning(rig, strides, k, speed))) { expect(share, `${speed} m/s`).toBeGreaterThan(.12); expect(Math.abs(low)).toBeLessThan(.02); }
  });
  it('moves without a jerk, also where one stride goes over into the next', () => {
    for (const [cover, speed, pose] of [[walkCycle(1.24), 1.24, poseWalking], [runCycle(2.8), 2.8, poseRunning], [runCycle(4.5), 4.5, poseRunning]] as const) {
      const at = Array.from({ length: N + 1 }, (_, i) => { rig.reset(); pose(rig, strides, i / N, speed); gltf.scene.updateMatrixWorld(true); return ['foot_l', 'foot_r', 'hand_l', 'hand_r', 'Head'].map(b => rig.b(b).getWorldPosition(new Vector3())); });
      for (let i = 0; i < N; i++) for (let b = 0; b < 5; b++) expect(at[i][b].distanceTo(at[i + 1][b]), `${speed} m/s ${i}`).toBeLessThan(cover / N * 3);
    }
  });
  it('takes as many steps a second as people do', () => {
    expect(2 * 1.24 / walkCycle(1.24)).toBeCloseTo(1.63, 1); expect(walkCycle(.6)).toBeLessThan(walkCycle(1.24) * .8);
    const steps = (v: number) => 2 * v / runCycle(v);
    expect(steps(RUN_FROM)).toBeGreaterThan(1.7); expect(steps(3)).toBeLessThan(2.7);
    expect(steps(7)).toBeGreaterThan(3.4); expect(steps(7)).toBeLessThan(4.3);
  });
  it('brings every bowler into his action on the same foot, without a jump in the stride', () => {
    for (const b of Object.values(BOWLERS)) {
      const tl = bowlingTimeline(b), at = (t: number) => ACTION_STRIDE - stridesBetween(x => bowlerApproach(tl, x).speed, t, tl.runup);
      expect(at(tl.runup)).toBeCloseTo(ACTION_STRIDE, 6);
      let last = at(0); for (let t = 1 / 60; t < tl.runup; t += 1 / 60) { const n = at(t); expect(n - last).toBeGreaterThan(-.004); expect(n - last).toBeLessThan(.05); last = n; }
    }
  });
});

it('the keeper does not wind up for a throw while the non-striker only steps back into his ground', () => {
  const keeper = { role: 'keeper', hasBall: true, x: 0, z: 12 } as FielderView, with_ = (z: number, state = 'running') => ({ runners: [{ id: 1, x: 1, z, state, target: 'bowler', v: -1, ground: z }] }) as unknown as GameSnapshot;
  expect(keepsBall(keeper, with_(-8.5))).toBe(true);
  expect(keepsBall(keeper, with_(-4))).toBe(false);
});
