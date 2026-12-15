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
  }
  return m;
}

/** Tile a small deterministic pore normal over the existing MakeHuman diffuse UVs. */
export function skinDetail(materials: readonly THREE.Material[]) {
  const bytes=new Uint8Array(128*128*4);
  let seed=151;
  for(let i=0;i<bytes.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    bytes[i]=108+(seed%41);bytes[i+1]=108+((seed>>>12)%41);
    bytes[i+2]=253;bytes[i+3]=255;
  }
  const map=new THREE.DataTexture(bytes,128,128);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.repeat.setScalar(32);
  map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  for(const m of materials)if(m instanceof THREE.MeshPhysicalMaterial && m.name.endsWith('_Skin') && !m.normalMap){
    m.normalMap=map;m.normalScale.setScalar(.5);
    m.sheen=.13;m.sheenColor.set('#ff9977');m.sheenRoughness=.86;
  }
  // Draw seams in bind coordinates so the placket and pockets follow the cloth through signals.
  for(const m of materials)if(m instanceof THREE.MeshPhysicalMaterial && /KitWhite|TeamKit|Umpire_Shirt/.test(m.name)){
    const original=m.onBeforeCompile, key=m.customProgramCacheKey();
    const pockets=m.name.startsWith('Umpire');
    m.customProgramCacheKey=()=>key+'-placket-'+pockets;
    m.onBeforeCompile=(s,r)=>{
      original.call(m,s,r);
      s.vertexShader='varying vec3 shirtPoint;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nshirtPoint=position;');
      s.fragmentShader='varying vec3 shirtPoint;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        if(shirtPoint.z>.055){
          vec2 shirt=vec2(abs(shirtPoint.x),shirtPoint.y);
          float aa=max(.001,fwidth(shirt.x)+fwidth(shirt.y));
          if(shirt.y>1.325 && shirt.y<1.46){
            float button=length(vec2(shirt.x,mod(shirt.y-1.325,.045)-.0225));
            diffuseColor.rgb *= 1.-.26*(1.-smoothstep(.001,.001+aa,abs(shirt.x-.012)));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.89),1.-smoothstep(.005,.005+aa,button));
          }
          ${pockets ? `vec2 q=abs(shirt-vec2(.087,1.347))-vec2(.049,.058);
          float hem=max(q.x,q.y);
          diffuseColor.rgb*=1.-.31*(1.-smoothstep(.001,.001+aa,abs(hem)));
          if(hem<0. && shirt.y>1.384)diffuseColor.rgb*=.83;` : ''}
        }`);
    };
  }
  return map;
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
