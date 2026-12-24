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
import { BLEED_GLSL, EYE_GLSL, FACE_GLSL, PORES_GLSL } from './faces';

/** Layer only the sun's shadow camera renders (the main camera and post passes stay on layer 0). */
export const SHADOW_LAYER = 2;

export type CharacterPart = 'kit' | 'skin' | 'hair' | 'other';

/** Values are in the master mesh's metre-scale bind coordinates, before head scaling. */
export function skinFinish(m: THREE.MeshPhysicalMaterial, stubble: number) {
  m.side = THREE.DoubleSide; // the ear holes were open: the grass showed through the head
  m.customProgramCacheKey = () => 'player-skin';
  m.onBeforeCompile = shader => {
    shader.uniforms.beardDensity = { value: THREE.MathUtils.clamp(stubble, 0, 2) };
    shader.vertexShader = 'varying vec3 skinPos, skinOut;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nskinPos = position; skinOut = normal;');
    shader.fragmentShader = 'varying vec3 skinPos, skinOut; uniform float beardDensity;\n' + FACE_GLSL + PORES_GLSL + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = faceTone(diffuseColor.rgb, diffuse, skinPos, normalize(skinOut), beardDensity, length(fwidth(skinPos)) * 740.);
      if (!gl_FrontFacing) diffuseColor.rgb *= .42; // inside an ear`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 1. - .9 * faceInner; material.specularF90 *= 1. - .9 * faceInner; // no sky between the lips')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .14 * faceBeard - .065 * faceFlush - .25 * faceNail - .10 * faceOil, .30, .92);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        skinSmooth = normalize(mix(normal, nonPerturbedNormal, .6)); // light that has been inside comes out blurred: no small bumps in it
        normal = poreNormal(normal, -vViewPosition, skinPos, dFdx(skinPos), dFdy(skinPos), 1. - .5 * faceNail, faceDirection);`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        vec3 skinSmooth;
        ${BLEED_GLSL}
        void RE_Direct_Skin(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
          RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          float turned = dot(geometryNormal, directLight.direction);
          reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseColor) * (skinBleed(dot(skinSmooth, directLight.direction), 1.) - saturate(turned));
          // Over the dull shine of the skin itself, the narrow one of the oil on it.
          PhysicalMaterial oil = material; oil.roughness = .34;
          reflectedLight.directSpecular += saturate(turned) * directLight.color * BRDF_GGX(directLight.direction, geometryViewDir, geometryNormal, oil) * (.07 + .22 * faceOil);
          // An ear before the light glows.
          reflectedLight.directDiffuse += directLight.color * faceEar * vec3(.30, .045, .02) * pow(saturate(-dot(geometryViewDir, directLight.direction)), 3.);
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Skin`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Light goes into skin and comes out again, redder: shaded sides of a face never turn grey or black.
        reflectedLight.indirectDiffuse += material.diffuseColor * vec3(.075, .030, .020);`);
  };
}

/** The eyes: painted by angle, under a clear wet coat that mirrors the sky. */
export function eyeFinish(m: THREE.MeshPhysicalMaterial) {
  m.customProgramCacheKey = () => 'player-eye';
  m.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 eyePos, eyeOut;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\neyePos = position; eyeOut = normal;');
    shader.fragmentShader = 'varying vec3 eyePos, eyeOut;\n' + EYE_GLSL + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = eyeLook(eyePos, eyeOut);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.30, .16, eyeIris); // the cornea is the smoothest thing on a face');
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
      m.color.set('#ffffff');
      m.roughness = .18;
      m.specularIntensity = .42; // all of it, and a bowl of grass is mirrored over the iris
      eyeFinish(m);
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
    m.specularIntensity = .10; // more drew a pale rim round dark hair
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
