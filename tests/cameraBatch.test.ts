import { expect,it } from 'vitest';
import * as THREE from 'three';
import { installMatchLods } from '../apps/web/src/render/matchLods';

it('keeps the striker and close players textured, then restores the original scene on exit',async()=>{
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
  let enabled=true;
  const lod=await installMatchLods(scene,[striker.root,near.root,far.root],()=>true,()=>false,()=>false,()=>enabled);
  const args=[{} as THREE.WebGLRenderer,scene,camera,wicket.geometry,wicket.material,new THREE.Group()] as const;
  scene.onBeforeRender(...args);
  expect(striker.mesh.material).toBe(striker.materials);
  expect(near.mesh.material).toBe(near.materials);
  expect(far.mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
  expect(wicket.visible).toBe(false);
  scene.onAfterRender(...args);
  expect(far.mesh.material).toBe(far.materials);
  enabled=false;
  scene.onBeforeRender(...args);
  expect(wicket.visible).toBe(true);
  expect(far.mesh.material).toBe(far.materials);
  expect(far.mesh.geometry.groups.length).toBeGreaterThan(0);
  scene.onAfterRender(...args);
  lod?.dispose();
});
