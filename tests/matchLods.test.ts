import { expect,it } from 'vitest';
import * as THREE from 'three';
import { installMatchLods } from '../apps/web/src/render/matchLods';

// The Performance setting draws one way on every device now, so webcam play on a computer no longer has a batched scene of
// its own (it kept the striker and close players in their authored materials, which cost a draw for each material).
it('draws each player in one call on the light path, then restores the original scene',async()=>{
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
  const actor=(z:number)=>{
    const root=new THREE.Group(), geometry=new THREE.BoxGeometry();
    const count=geometry.attributes.position.count;
    geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(new Uint16Array(count*4),4));
    geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(new Float32Array(count*4),4));
    const materials=geometry.groups.map(()=>new THREE.MeshStandardMaterial());
    const mesh=new THREE.SkinnedMesh(geometry,materials);
    mesh.name='CharacterMerged';
    root.position.z=z; root.add(mesh); scene.add(root);
    return {root,mesh,materials};
  };
  const striker=actor(24), near=actor(10), far=actor(35);
  const wicket=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  wicket.material.name='Equipment_StumpWood';
  scene.add(wicket);
  const batch=(name:string)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
    mesh.name='stadium_batch';
    mesh.material.name=name;
    scene.add(mesh);
    return mesh;
  };
  const stand=batch('Stadium_Concrete'),pitch=batch('Pitch'),grass=batch('Grass'),score=batch('ScoreboardScreen');
  let enabled=true;
  const lod=await installMatchLods(scene,[striker.root,near.root,far.root],()=>true,()=>enabled);
  const args=[{} as THREE.WebGLRenderer,scene,camera,wicket.geometry,wicket.material,new THREE.Group()] as const;
  scene.onBeforeRender(...args);
  for(const player of [striker,near,far])expect(player.mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
  expect(wicket.visible).toBe(false);
  expect(stand.visible).toBe(false);
  for(const mesh of [pitch,grass])expect(mesh.visible).toBe(true);
  expect(score.visible).toBe(false); // the dark panel behind the big screen is part of the stands' one mesh
  scene.onAfterRender(...args);
  for(const player of [striker,near,far])expect(player.mesh.material).toBe(player.materials);
  enabled=false;
  scene.onBeforeRender(...args);
  expect(wicket.visible).toBe(true);
  expect(stand.visible).toBe(true);
  expect(score.visible).toBe(true);
  expect(far.mesh.material).toBe(far.materials);
  expect(far.mesh.geometry.groups.length).toBeGreaterThan(0);
  scene.onAfterRender(...args);
  lod?.dispose();
});
