/**
 * Graphics V3 step 6: character (player and umpire) materials and shadows.
 * - Kit: MeshPhysicalMaterial with cloth sheen (0.5, sheenRoughness 0.6) over the asset's own fabric normal map.
 * - Skin: specularIntensity 0.5, roughness 0.55.
 * - Hair, brows and lashes use single-pass blending with filtered alpha at the hairline.
 * - Shadow proxy: one ungrouped SkinnedMesh per character on SHADOW_LAYER, seen only by the sun's shadow camera, so
 *   the shadow pass draws each character once instead of once per material (8-16).
 * Only characters use these; the stadium and crowd keep MeshStandardMaterial.
 */
import * as THREE from 'three';

/** Layer only the sun's shadow camera renders (the main camera and post passes stay on layer 0). */
export const SHADOW_LAYER = 2;

export type CharacterPart = 'kit' | 'skin' | 'hair' | 'other';

/** Values are in the master mesh's metre-scale bind coordinates, before head scaling. */
export function skinFinish(m: THREE.MeshPhysicalMaterial, stubble: number) {
  m.customProgramCacheKey = () => 'player-skin';
  m.onBeforeCompile = shader => {
    shader.uniforms.beardDensity = { value: THREE.MathUtils.clamp(stubble, 0, 1) };
    shader.vertexShader = 'varying vec3 skinPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nskinPos = position;');
    shader.fragmentShader = 'varying vec3 skinPos; uniform float beardDensity;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      vec3 sp = vec3(abs(skinPos.x),skinPos.y,skinPos.z);
      float cheek = smoothstep(.014,.058,sp.x);
      float jaw = smoothstep(1.515,1.544,sp.y)*(1.-smoothstep(1.552,1.576,sp.y-.036*cheek));
      float lip = 1.-smoothstep(.002,.009,abs(sp.y-1.566));
      float moustache = (1.-smoothstep(.019,.031,sp.x))*(1.-smoothstep(.002,.007,abs(sp.y-1.578)));
      float beard = beardDensity*max(jaw,moustache)*smoothstep(.016,.064,sp.z)
        *(1.-lip*(1.-smoothstep(.014,.026,sp.x)));
      vec3 follicles = skinPos*740.; // cells in space: a projection drew streaks where the cheek turns away from it
      float speck = fract(sin(dot(floor(follicles),vec3(41.3,73.7,19.1)))*43758.54);
      float resolved = 1.-smoothstep(.45,1.4,length(fwidth(follicles)));
      diffuseColor.rgb *= mix(vec3(1.),vec3(.54,.59,.63),beard*(1.+(speck-.5)*resolved));
      float flush = smoothstep(.73,.84,sp.x) + cheek*smoothstep(.055,.088,sp.z)
        *(1.-smoothstep(.008,.031,abs(sp.y-1.6)));
      diffuseColor.rgb *= mix(vec3(1.),vec3(1.06,.93,.89),flush);
      float ear = smoothstep(.064,.079,sp.x)*(1.-smoothstep(.022,.046,abs(sp.z-.01)))
        *smoothstep(1.55,1.58,sp.y)*(1.-smoothstep(1.62,1.65,sp.y));
      diffuseColor.rgb *= mix(vec3(1.),vec3(1.12,.79,.71),ear);
      float mouth = lip*(1.-smoothstep(.015,.031,sp.x))*smoothstep(.075,.09,sp.z);
      diffuseColor.rgb *= mix(vec3(1.),vec3(.92,.66,.68),mouth);
      float socket = length((sp.xy-vec2(.032,1.628))/vec2(.024,.012));
      diffuseColor.rgb *= 1.-.29*(1.-smoothstep(.55,1.45,socket))*smoothstep(.07,.095,sp.z);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+.14*beard-.065*flush,.38,.92);`);
  };
}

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
      // Offset the piping at the shorter little finger and the middle finger.
      float little = 1.-smoothstep(-.079,-.069,leatherPos.z);
      float middle = 1.-smoothstep(.006,.017,abs(leatherPos.z+.032));
      float crease = reach+.021*little-.005*middle;
      float joint = 1.-smoothstep(.0007,.0024+fwidth(crease),min(abs(crease-.846),abs(crease-.875)));
      float seam = 1.-smoothstep(.0006,.002+fwidth(crease),abs(crease-.897));
      vec2 grainUV = leatherPos.xz * 685.;
      float grain = sin(grainUV.x)*sin(grainUV.y);
      float closeUp = 1. - smoothstep(1.,3.,length(fwidth(grainUV)));
      vec3 leather = mix(vec3(.29,.34,.40),vec3(.51,.49,.43),smoothstep(.72,.747,reach));
      leather *= (1.-.53*piping-.36*joint-.23*seam) * (1.+.055*grain*closeUp);
      // Paired saddle stitches along the cuff, faded below pixel resolution.
      float hem = abs(abs(reach-.682)-.006);
      float thread = 1.-smoothstep(.0004,.0013+fwidth(hem),hem);
      float dash = .5+.5*cos((leatherPos.z+leatherPos.y)*910.);
      leather *= 1.-.31*thread*dash*closeUp;
      diffuseColor.rgb *= mix(vec3(.77),leather,mitt);`);
  };
}

export function characterPart(name: string): CharacterPart {
  if (/KitWhite|Trousers|TeamKit|Umpire_Shirt/.test(name)) return 'kit';
  if (/_Skin$|high-poly/.test(name)) return 'skin';
  if (/Hair|eyebrow|eyelash/i.test(name)) return 'hair';
  return 'other';
}

/** Opaque UBC hair and brows (tools/colab/ubc_players.mjs tags them; GLTFLoader puts extras in userData). */
export function solidHair(m: THREE.Material): boolean {
  return m.userData?.crease === 'solid-hair';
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
    if (source.name.endsWith('high-poly')) {
      m.specularIntensity = .88;
      m.color.set('#e2d8c7');
      m.roughness = .18;
    }
  } else if (part === 'hair' && solidHair(source)) {
    // Quaternius UBC hair and brows are solid meshes with opaque maps: draw them like skin, not as blended strands.
    m.roughness = .82;
    m.specularIntensity = .3;
  } else if (part === 'hair') {
    // The short cut is backed by opaque scalp geometry. Blend the mip-filtered
    // strand coverage once instead of drawing a frame-dependent stipple.
    m.alphaHash = false;
    m.alphaTest = 0;
    m.transparent = true;
    m.depthWrite = false;
    m.forceSinglePass = true;
    m.roughness = .86;
    m.specularIntensity = .33;
    if (/eyebrow|eyelash/i.test(m.name)) {
      m.color.set('#402e24');
      m.opacity = /eyebrow/i.test(m.name) ? .95 : .74;
    }
  } else if (/_Gloves$/.test(m.name) && m.userData.crease === 'modelled') {
    m.roughness = .74; m.specularIntensity = .34;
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
