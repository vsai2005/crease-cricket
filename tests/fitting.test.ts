import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, SkinnedMesh, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { flexKeeperPads } from '../apps/web/src/render/keeperPads';

async function load(role: string) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new Texture() }));
  return loader.parseAsync(new Uint8Array(readFileSync('public/assets/'+role+'.glb')).buffer,'');
}

it('bends both keeper crowns in crouch and releases them on rising without moving the shins', async () => {
  const {scene,animations} = await load('fielder');
  const mixer = new AnimationMixer(scene);
  const clip = animations.find(c => c.name === 'Keep_Rise')!;
  const action = mixer.clipAction(clip).setLoop(LoopOnce,1);
  action.clampWhenFinished = true;
  action.play();
  flexKeeperPads(scene);
  const sides = new Set<string>();
  scene.traverse(m => {
    if (!(m instanceof SkinnedMesh) || m.material.name !== 'Fielder_Gloves') return;
    const {position, skinWeight, skinIndex} = m.geometry.attributes;
    for (const side of ['l','r']) {
      let top = -1;
      for (let i=0;i<position.count;i++) {
        if (m.skeleton.bones[skinIndex.getX(i)].name !== 'calf_'+side) continue;
        if (position.getY(i)<.4 && skinWeight.getX(i)!==1) throw Error('loose shin');
        if (top<0 || position.getY(i)>position.getY(top)) top=i;
      }
      if (top<0) continue;
      sides.add(side);
      const bend = skinWeight.getY(top);
      expect(bend).toBeGreaterThan(.65);
      const offset = (t:number) => {
        action.reset().play();
        mixer.setTime(t*clip.duration);
        scene.updateMatrixWorld(true);
        const crown = m.getVertexPosition(top,new Vector3());
        skinWeight.setXYZW(top,1,0,0,0);
        const rigid = m.getVertexPosition(top,new Vector3());
        skinWeight.setXYZW(top,1-bend,bend,0,0);
        return crown.distanceTo(rigid);
      };
      const crouch=offset(0), rise=offset(1);
      console.log(side,{crouch,rise});
      expect(crouch).toBeGreaterThan(rise+.01);
    }
  });
  expect(sides.size).toBe(2);
});
