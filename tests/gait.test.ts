import { readFileSync } from 'node:fs';
import { AnimationClip, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HumanRig } from '../apps/web/src/rig';
import { ACTION_STRIDE, poseRunning, runCycle, RUN_FROM, stridesBetween } from '../apps/web/src/render/gait';
import { keepsBall } from '../apps/web/src/render/fieldAim';
import { BOWLERS, bowlerApproach, bowlingTimeline } from '../packages/cricket/bowling';
import type { FielderView, GameSnapshot } from '../packages/cricket';

async function actor(role: string) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }));
  return loader.parseAsync(new Uint8Array(readFileSync(new URL(`../public/assets/${role}.glb`, import.meta.url))).buffer, '');
}
const library = JSON.parse(readFileSync(new URL('../public/assets/anim/field_ual.json', import.meta.url), 'utf8')) as { clips: Parameters<typeof AnimationClip.parse>[0][] };
const long = AnimationClip.parse(library.clips.find(c => (c as unknown as { name: string }).name === 'UAL_Jog')!);

describe('running', async () => {
  const fielder = await actor('fielder'), bowler = await actor('bowler');
  for (const [who, gltf, clip] of [['a fielder or batter', fielder, 'Field_Run'], ['the bowler', bowler, 'RunUp']] as const) it(`${who} keeps a planted foot on its spot at every speed`, () => {
    const rig = new HumanRig(gltf.scene), short = gltf.animations.find(a => a.name === clip)!, N = 80;
    rig.reset(); gltf.scene.updateMatrixWorld(true);
    const ground = rig.b('ball_l').getWorldPosition(new Vector3()).y;
    for (const speed of [2.3, 3, 4.5, 6, 7.2]) {
      const step = runCycle(speed) / N, toes = Array.from({ length: N }, (_, i) => { rig.reset(); poseRunning(rig, short, long, i / N, speed); gltf.scene.updateMatrixWorld(true); return ['ball_l', 'ball_r'].map(b => rig.b(b).getWorldPosition(new Vector3())); });
      for (const foot of [0, 1]) {
        const low = Math.min(...toes.map(t => t[foot].y)); let slide = 0, planted = 0;
        for (let i = 0; i < N; i++) { const a = toes[i][foot], b = toes[(i + 1) % N][foot]; if (a.y < low + .035 && b.y < low + .035) { slide += b.z - a.z + step; planted++; } }
        expect(planted).toBeGreaterThan(5);
        expect(Math.abs(slide), `${speed} m/s`).toBeLessThan(.08); // the old cycle of 2.44 m slid about 0.4 m a step
        expect(Math.abs(low - ground)).toBeLessThan(.004);
      }
    }
  });
  it('takes as many steps a second as people do', () => {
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
