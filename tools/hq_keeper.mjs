// Check the actual decoded skeleton between animation keys. Pass an older
// fielder.glb as an optional reference to capture both ranges in the report.
import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }));

async function measure(file) {
  const { scene, animations } = await loader.parseAsync(new Uint8Array(readFileSync(file)).buffer, '');
  const position = name => scene.getObjectByName(name).getWorldPosition(new Vector3());
  const result = {};
  for (const name of ['Keep_Crouch', 'Keep_Rise']) {
    const mixer = new AnimationMixer(scene);
    const clip = animations.find(c => c.name === name);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const shoulder = [], wrists = [], height = [];
    for (let i = 0; i <= 60; i++) {
      mixer.setTime(i * clip.duration / 60);
      scene.updateMatrixWorld(true);
      for (const side of ['l', 'r']) {
        shoulder.push(position('Head').y - position('upperarm_' + side).y);
        height.push(position('hand_' + side).y);
      }
      wrists.push(position('hand_l').distanceTo(position('hand_r')));
    }
    const mm = values => [Math.min(...values), Math.max(...values)].map(x => Math.round(x * 1000));
    result[name] = { headAboveShoulderMm: mm(shoulder), wristGapMm: mm(wrists), wristHeightMm: mm(height) };
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
  }
  return result;
}

const reference = process.argv[2] ? await measure(process.argv[2]) : undefined;
const installed = await measure('public/assets/fielder.glb');
console.log(JSON.stringify({ reference, installed }, null, 2));
const crouch = installed.Keep_Crouch;
if (!(crouch.headAboveShoulderMm[0] >= 120 && crouch.wristGapMm[1] <= 200 &&
    crouch.wristHeightMm[0] >= 350 && installed.Keep_Rise.wristHeightMm[1] >= 950)) {
  throw new Error('Keeper shrug, separated mitts or truncated rise');
}
