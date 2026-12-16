import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Decode the shipped accessors, including meshopt, without a WebGL context.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }));
for (const [role,material,limit] of [['batter','Batter_Pads',.52],['fielder','Fielder_Gloves',.43]]) {
  const data = new Uint8Array(readFileSync('public/assets/'+role+'.glb'));
  const {scene} = await loader.parseAsync(data.buffer,'');
  const stats = {l:[], r:[]};
  scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh || mesh.material.name !== material) return;
    const {skinIndex,skinWeight,position} = mesh.geometry.attributes;
    for (let i=0;i<position.count;i++) {
      const first = mesh.skeleton.bones[skinIndex.getX(i)].name;
      if (!first.startsWith('calf_')) continue;
      const side = first.at(-1);
      const flex = skinWeight.getY(i);
      assert.ok(Math.abs(1-skinWeight.getX(i)-flex)<1e-5);
      if (position.getY(i)<.47) assert.equal(flex,0);
      if (flex>0) {
        assert.equal(mesh.skeleton.bones[skinIndex.getY(i)].name,'thigh_'+side);
        assert.ok(flex<=limit+.0001);
        stats[side].push(flex);
      }
    }
  });
  for (const [side,weights] of Object.entries(stats)) {
    assert.ok(weights.length>25 && new Set(weights).size>5);
    console.log(role,side,weights.length,'blended vertices, peak thigh weight',Math.max(...weights).toFixed(3));
  }
}
