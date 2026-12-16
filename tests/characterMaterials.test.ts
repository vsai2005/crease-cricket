import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { addShadowProxy, characterPart, SHADOW_LAYER, toPhysical, upgradeCharacterMaterials } from '../apps/web/src/render/characterMaterials';

describe('character materials (Graphics V3 step 6)', () => {
  it('keeps bright gloves matte, eyes glossy and eyebrow cards free of stippling', () => {
    const part = (name: string) => toPhysical(new THREE.MeshStandardMaterial({ name }));
    const glove = part('Fielder_Gloves'), eye = part('Batter.high-poly');
    expect(glove.roughness).toBeGreaterThan(eye.roughness);
    expect(glove.specularIntensity).toBeLessThan(eye.specularIntensity);
    for (const name of ['Batter.eyebrow001', 'Batter.eyelashes01']) {
      expect(part(name)).toMatchObject({ alphaHash: false, transparent: true, depthWrite: false, forceSinglePass: true });
    }
  });

  it('gives kit sheen, skin specular and single-pass hair, keeping the source maps', () => {
    const map = new THREE.Texture(), normalMap = new THREE.Texture();
    const kit = toPhysical(new THREE.MeshStandardMaterial({ name: 'Fielder_TeamKit', map, normalMap }));
    expect(kit).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect([kit.sheen, kit.sheenRoughness, kit.map, kit.normalMap]).toEqual([0.5, 0.6, map, normalMap]);
    const skin = toPhysical(new THREE.MeshStandardMaterial({ name: 'Bowler_Skin' }));
    expect([skin.specularIntensity, skin.roughness]).toEqual([0.5, 0.55]);
    const hair = toPhysical(new THREE.MeshStandardMaterial({ name: 'Umpire_Hair', alphaTest: 0.5 }));
    expect(hair).toMatchObject({ alphaHash: false, alphaTest: 0, transparent: true, depthWrite: false, forceSinglePass: true });
    expect(characterPart('Batter_Pads')).toBe('other');
  });

  it('keeps shared materials shared across meshes', () => {
    const shared = new THREE.MeshStandardMaterial({ name: 'Batter_KitWhite' });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), shared), new THREE.Mesh(new THREE.BoxGeometry(), [shared, shared]));
    upgradeCharacterMaterials(root, new Map());
    const [a, b] = root.children as THREE.Mesh[];
    expect((b.material as THREE.Material[])[0]).toBe(a.material);
    expect((b.material as THREE.Material[])[1]).toBe(a.material);
  });

  it('casts the shadow through one ungrouped proxy seen only on the shadow layer', () => {
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(geometry.attributes.position.count * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(0.25), 4));
    const bone = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(geometry, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]);
    mesh.add(bone); mesh.bind(new THREE.Skeleton([bone]));
    const proxy = addShadowProxy(mesh);
    expect(mesh.castShadow).toBe(false);
    expect(proxy.castShadow).toBe(true);
    expect(proxy.geometry.groups).toHaveLength(0);
    expect(proxy.geometry.attributes.position).toBe(geometry.attributes.position);
    expect(proxy.skeleton).toBe(mesh.skeleton);
    expect(proxy.layers.isEnabled(0)).toBe(false);
    expect(proxy.layers.isEnabled(SHADOW_LAYER)).toBe(true);
  });
});
