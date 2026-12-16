/**
 * Graphics V3 step 6: character (player and umpire) materials and shadows.
 * - Kit: MeshPhysicalMaterial with cloth sheen (0.5, sheenRoughness 0.6) over the asset's own fabric normal map.
 * - Skin: specularIntensity 0.5, roughness 0.55.
 * - Hair, eyebrows, eyelashes: alpha-hashed (sorted-free, no hard alpha-test edge; smooth under TAA-less SMAA).
 * - Shadow proxy: one ungrouped SkinnedMesh per character on SHADOW_LAYER, seen only by the sun's shadow camera, so
 *   the shadow pass draws each character once instead of once per material (8-16).
 * Only characters use these; the stadium and crowd keep MeshStandardMaterial.
 */
import * as THREE from 'three';

/** Layer only the sun's shadow camera renders (the main camera and post passes stay on layer 0). */
export const SHADOW_LAYER = 2;

export type CharacterPart = 'kit' | 'skin' | 'hair' | 'other';

/** Keeper pads share the glove material. Restrict leather to the extended hands in bind space. */
function gloveLeather(m: THREE.MeshPhysicalMaterial) {
  m.roughness = .78;
  m.specularIntensity = .32;
  m.customProgramCacheKey = () => 'glove-leather';
  m.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 leatherPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nleatherPos = position;');
    shader.fragmentShader = 'varying vec3 leatherPos;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      float reach = abs(leatherPos.x);
      float mitt = smoothstep(.58,.62,reach);
      float knuckle = reach + .12 * leatherPos.z;
      float piping = 1. - smoothstep(.001,.003 + fwidth(knuckle),abs(knuckle-.796));
      float joint = 1. - smoothstep(.001,.004 + fwidth(knuckle),abs(knuckle-.852));
      vec2 grainUV = leatherPos.xz * 685.;
      float grain = sin(grainUV.x)*sin(grainUV.y);
      float closeUp = 1. - smoothstep(1.,3.,length(fwidth(grainUV)));
      vec3 leather = mix(vec3(.29,.34,.40),vec3(.51,.49,.43),smoothstep(.72,.747,reach));
      leather *= (1.-.53*piping-.29*joint) * (1.+.055*grain*closeUp);
      diffuseColor.rgb *= mix(vec3(.77),leather,mitt);`);
  };
}

export function characterPart(name: string): CharacterPart {
  if (/KitWhite|Trousers|TeamKit|Umpire_Shirt/.test(name)) return 'kit';
  if (/_Skin$|high-poly/.test(name)) return 'skin';
  if (/Hair|eyebrow|eyelash/i.test(name)) return 'hair';
  return 'other';
}

/** Physical copy of a glTF standard material (maps, factors, name and alpha settings carried over). */
export function toPhysical(source: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(m, source);
  m.defines = { STANDARD: '', PHYSICAL: '' };
  m.userData = { ...source.userData };
  const part = characterPart(source.name);
  if (part === 'kit') {
    m.sheen = 0.5; m.sheenRoughness = 0.6; m.sheenColor.set('#ffffff');
  } else if (part === 'skin') {
    m.specularIntensity = 0.5; m.roughness = m.roughnessMap ? 1 : 0.55; m.metalness = 0;
  } else if (part === 'hair') {
    m.alphaHash = true; m.alphaTest = 0; m.transparent = false; m.depthWrite = true;
  } else if (/_Gloves$/.test(m.name)) {
    gloveLeather(m);
  }
  return m;
}

/**
 * Replace every MeshStandardMaterial under `root` by its physical version (shared materials stay shared: `cache`
 * maps each source to one replacement). Run on the loaded glTF scene before it is cloned per actor.
 */
export function upgradeCharacterMaterials(root: THREE.Object3D, cache: Map<THREE.Material, THREE.Material>): void {
  const swap = (m: THREE.Material) => {
    if (!(m instanceof THREE.MeshStandardMaterial) || m instanceof THREE.MeshPhysicalMaterial) return m;
    let r = cache.get(m);
    if (!r) { r = toPhysical(m); cache.set(m, r); }
    return r;
  };
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
}

/** Turn cloth sheen on or off by tier (off on Performance: the sheen lobe is the costliest part of the shader). */
export function setCharacterSheen(materials: Iterable<THREE.Material>, on: boolean): void {
  for (const m of materials) {
    if (m instanceof THREE.MeshPhysicalMaterial && characterPart(m.name) === 'kit') m.sheen = on ? 0.5 : 0;
  }
}

const proxyMaterial = new THREE.MeshBasicMaterial({ name: 'ShadowProxy' });

/**
 * Child of `mesh` sharing its geometry buffers (no groups) and skeleton, casting the sun shadow in one draw call.
 * The original stops casting. Survives SkeletonUtils.clone (cloned and rebound with the character).
 */
export function addShadowProxy(mesh: THREE.SkinnedMesh): THREE.SkinnedMesh {
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries(mesh.geometry.attributes)) if (k === 'position' || k === 'skinIndex' || k === 'skinWeight') g.setAttribute(k, v);
  if (mesh.geometry.index) g.setIndex(mesh.geometry.index);
  const proxy = new THREE.SkinnedMesh(g, proxyMaterial);
  proxy.name = 'ShadowProxy';
  proxy.layers.set(SHADOW_LAYER);
  proxy.castShadow = true;
  proxy.receiveShadow = false;
  proxy.frustumCulled = false;
  mesh.add(proxy);
  proxy.bind(mesh.skeleton, mesh.bindMatrix);
  mesh.castShadow = false;
  mesh.userData.shadowProxy = true;
  return proxy;
}
