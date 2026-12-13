import { readFileSync } from 'node:fs';
import { AnimationMixer, Bone, LoopOnce, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { elbowExtensionDeg, jointAngleDeg } from '../apps/web/src/render/boneAngles';
import timing from '../tools/cricket/bowling_timing.json';

async function loadBowler() {
  const bytes = readFileSync(new URL('../public/assets/bowler.glb', import.meta.url));
  const buffer = new Uint8Array(bytes).buffer;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Animation sampling needs the skeleton and tracks only. Skip all image decoding in Node.
  loader.register(() => ({
    name: 'KHR_texture_basisu',
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  return loader.parseAsync(buffer, '');
}

const deliveries = [
  { name: 'Bowl', bfc: timing.fastBfc, ffc: timing.fastFfc },
  { name: 'Bowl_Spin', bfc: timing.spinBfc, ffc: timing.spinFfc },
];

describe('baked bowling action', async () => {
  const { scene, animations } = await loadBowler();

  for (const { name, bfc, ffc } of deliveries) {
    function withClip(check: (sample: (time: number) => void) => void) {
      const clip = animations.find(clip => clip.name === name);
      if (!clip || clip.duration < timing.release / timing.fps) {
        throw new Error(`Missing or truncated ${name} clip`);
      }
      const mixer = new AnimationMixer(scene);
      mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
      try {
        check(time => {
          mixer.setTime(time);
          scene.updateMatrixWorld(true);
        });
      } finally {
        mixer.stopAllAction();
        mixer.uncacheRoot(scene);
      }
    }

    function position(name: string) {
      const bone = scene.getObjectByName(name);
      if (!(bone instanceof Bone)) throw new Error(`Missing bowler bone ${name}`);
      return bone.getWorldPosition(new Vector3());
    }

    it(`${name} straightens its elbow by at most 15° from horizontal to release`, () => {
      withClip(sample => {
        const angles: number[] = [];
        let previous: { rise: number; elbow: number } | undefined;
        // Sample interpolation between the 30 fps bake frames as well as the keys.
        const substeps = 8;
        for (let frame = bfc * substeps; frame <= timing.release * substeps; frame++) {
          sample(frame / (timing.fps * substeps));
          const shoulder = position('upperarm_r');
          const lowerArm = position('lowerarm_r');
          const hand = position('hand_r');
          const rise = lowerArm.y - shoulder.y;
          const elbow = jointAngleDeg(shoulder, lowerArm, hand);
          expect(Number.isFinite(elbow)).toBe(true);
          if (!angles.length && previous && previous.rise <= 0 && rise >= 0 && previous.rise < rise) {
            const fraction = -previous.rise / (rise - previous.rise);
            angles.push(previous.elbow + (elbow - previous.elbow) * fraction);
          }
          if (angles.length) angles.push(elbow);
          previous = { rise, elbow };
        }
        expect(angles.length, 'upper arm must rise through horizontal before release').toBeGreaterThan(2);
        expect(elbowExtensionDeg(angles)).toBeLessThanOrEqual(15);
      });
    });

    it(`${name} lands with a front knee of at least 150°`, () => {
      withClip(sample => {
        sample(ffc / timing.fps);
        const knee = jointAngleDeg(position('thigh_l'), position('calf_l'), position('foot_l'));
        expect(knee).toBeGreaterThanOrEqual(150);
      });
    });
  }
});
