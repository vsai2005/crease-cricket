import { expect, it } from 'vitest';
import * as THREE from 'three';
import { personaliseFielder } from '../apps/web/src/render/squad';

it('keeps the LOD buffers shared without tinting other fielders', () => {
  const head = new THREE.Bone();
  head.name = 'Head';
  const skin = new THREE.MeshPhysicalMaterial({ name: 'Fielder_Skin', color: '#bd8664' });
  const shirt = new THREE.MeshPhysicalMaterial({ name: 'Fielder_TeamKit' });
  const geometry = new THREE.BufferGeometry();
  const colours = new Set<number>();
  for (let i=0; i<9; i++) {
    const mesh = new THREE.SkinnedMesh(geometry,[skin,shirt]);
    mesh.add(head.clone());
    personaliseFielder(mesh,i);
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material[1]).toBe(shirt);
    expect(mesh.material[0]).not.toBe(skin);
    colours.add(mesh.material[0].color.getHex());
  }
  expect(colours.size).toBe(9);
  expect(skin.color.getHex()).toBe(0xbd8664);
});
