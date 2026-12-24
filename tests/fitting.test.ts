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
import { fitGloves } from '../apps/web/src/render/gloves';

it.each(['batter','fielder'])('slims the %s rolls and cuffs without shifting finger joints', async role => {
  const {scene} = await load(role);
  const bone = scene.getObjectByName('middle_02_l')!;
  const anchor = bone.position.clone();
  const sizes = () => {
    const rolls: number[] = [], cuffs: number[] = [];
    scene.traverse(m => {
      if (!(m instanceof SkinnedMesh) || !m.material.name.endsWith('_Gloves')) return;
      const {position,skinIndex} = m.geometry.attributes;
      for (let i=0;i<position.count;i++) {
        const name = m.skeleton.bones[skinIndex.getX(i)].name;
        if (name==='middle_02_l') rolls.push(position.getY(i));
        if (name==='lowerarm_l' && position.getX(i)<.7) cuffs.push(position.getY(i));
      }
    });
    return [rolls,cuffs].map(a => Math.max(...a)-Math.min(...a));
  };
  const before = sizes();
  fitGloves(scene);
  sizes().forEach((size,i) => {
    expect(size).toBeGreaterThan(before[i]*.7);
    expect(size).toBeLessThan(before[i]*.9);
  });
  expect(bone.position.equals(anchor)).toBe(true);
});

it('bends the cuff of a batting glove as one piece, and leaves its hair-thin piping out on phones', async () => {
  const {scene} = await load('batter_premium'), triangles = (all: number[]) => scene.traverse(m => { if (m instanceof SkinnedMesh && m.material.name === 'Batter_Gloves') all.push(m.geometry.index!.count / 3); });
  const before: number[] = [], after: number[] = []; triangles(before);
  fitGloves(scene, true); triangles(after);
  expect(before.length).toBeGreaterThan(0);
  // Three rings on each of the two cuffs, 160 triangles each; the pads keep every piece they have.
  expect(before.reduce((a, b) => a + b, 0) - after.reduce((a, b) => a + b, 0)).toBe(960);
  const share = new Map<number, number[]>();
  scene.traverse(m => {
    if (!(m instanceof SkinnedMesh) || m.material.name !== 'Batter_Gloves') return;
    const {position,skinIndex,skinWeight} = m.geometry.attributes, index = m.geometry.index!;
    for (let k = 0; k < index.count; k++) {
      const i = index.getX(k), x = position.getX(i), first = m.skeleton.bones[skinIndex.getX(i)].name, second = m.skeleton.bones[skinIndex.getY(i)].name;
      if (x < .5 || x > .70 || !/^(hand|lowerarm)_l$/.test(first) || !/^(hand|lowerarm)_l$/.test(second)) continue;
      const at = Math.round(x * 200); share.set(at, [...share.get(at) ?? [], first === 'hand_l' ? skinWeight.getX(i) : skinWeight.getY(i)]);
      expect(skinWeight.getX(i)).toBeGreaterThanOrEqual(skinWeight.getY(i) - .01); // the bone with more of it comes first
    }
  });
  const rows = [...share].sort((a, b) => a[0] - b[0]);
  expect(rows.length).toBeGreaterThan(3);
  // Whatever is at one place along it goes with the hand by the same share, and that share grows towards the hand.
  let was = -1; for (const [, all] of rows) { expect(Math.max(...all) - Math.min(...all)).toBeLessThan(.16); const mean = all.reduce((a, b) => a + b, 0) / all.length; expect(mean).toBeGreaterThan(was - .02); was = mean; }
  expect(was).toBeGreaterThan(.4);
});
