import * as THREE from 'three';
import type { HumanRig } from '../rig';
import { LOOK_PIXEL } from './clothMotion';

/**
 * The soft shade where one part of a body is close to another: under the arms, between the legs, under a helmet's rim, behind a bent
 * knee. Without it people look moulded in one piece. A body is taken as ten rounded sticks (after Inigo Quilez, "capsule occlusion",
 * iquilezles.org/articles/capsuleao); every corner of the mesh asks how much of its sky each stick hides. The sticks travel in spare
 * places of the bone texture, so players share their shaders.
 */
const STICKS: readonly (readonly [from: string, to: string, radius: number])[] = [
  ['pelvis', 'neck_01', .135], ['neck_01', 'Head', .115],
  ['upperarm_l', 'lowerarm_l', .052], ['lowerarm_l', 'hand_l', .045], ['upperarm_r', 'lowerarm_r', .052], ['lowerarm_r', 'hand_r', .045],
  ['thigh_l', 'calf_l', .082], ['calf_l', 'foot_l', .066], ['thigh_r', 'calf_r', .082], ['calf_r', 'foot_r', .066],
];
/** Where they lie, counted from the end of the bones: two pixels each. */
const BODY_PIXEL = LOOK_PIXEL + 1;
/** Further from the camera than this (m) nobody sees it. */
export const BODY_REACH = 22;

const VERTEX = (at: number) => /* glsl */`
float bodyOpen(vec3 p, vec3 n) {
  int wide = textureSize(boneTexture, 0).x; float open = 1.;
  for (int i = 0; i < ${STICKS.length}; i++) {
    int k = ${at} + i * 2;
    vec4 a = texelFetch(boneTexture, ivec2(k % wide, k / wide), 0); if (a.w <= 0.) return 1.;
    vec3 along = texelFetch(boneTexture, ivec2((k + 1) % wide, (k + 1) / wide), 0).xyz - a.xyz, from = p - a.xyz;
    if (i == 1 && from.y > 0.) continue; // the head shades neck and shoulders, not what it wears
    vec3 to = clamp(dot(from, along) / max(dot(along, along), 1e-5), 0., 1.) * along - from; float far = dot(to, to);
    // The stick a corner belongs to lies behind it and hides nothing.
    open *= 1. - .8 * max(0., dot(n, to) * inversesqrt(max(far, 1e-6))) * min(1., a.w * a.w / max(far, 1e-6));
  }
  return open;
}`;

const done = new WeakSet<THREE.Material>();
/** Puts the shade on a material of a player whose skeleton has this many bones; what its shader already does stays. */
export function shadeBody<M extends THREE.Material>(material: M, bones: number): M {
  if (done.has(material)) return material;
  done.add(material);
  const before = material.onBeforeCompile, own = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : undefined;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\nvarying float vBodyOpen;\n#ifdef USE_SKINNING\n${VERTEX(bones * 4 + BODY_PIXEL)}\n#endif`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_SKINNING\nvBodyOpen = bodyOpen((modelMatrix * vec4(transformed, 1.)).xyz, normalize((vec4(transformedNormal, 0.) * viewMatrix).xyz));\n#else\nvBodyOpen = 1.; // a hat, which only sits on the head\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBodyOpen;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Most of it off the light of sky and grass; a little off the sun, whose shadows are too coarse for an armpit.
        reflectedLight.indirectDiffuse *= vBodyOpen; reflectedLight.indirectSpecular *= vBodyOpen; reflectedLight.directDiffuse *= .5 + .5 * vBodyOpen; reflectedLight.directSpecular *= vBodyOpen;`);
  };
  material.customProgramCacheKey = () => (own ? own.call(material) : String(before)) + '-body' + bones;
  material.needsUpdate = true;
  return material;
}

const a = new THREE.Vector3(), b = new THREE.Vector3();
/** Writes where the limbs are now; `near` false: no shade for him. Call it when he has his pose and before he is drawn. */
export function bodySticks(rig: HumanRig, skeleton: THREE.Skeleton, near: boolean): void {
  if (!skeleton.boneTexture) skeleton.computeBoneTexture();
  const to = skeleton.boneMatrices as Float32Array, at = (skeleton.bones.length * 4 + BODY_PIXEL) * 4;
  if (at + STICKS.length * 8 > to.length) throw new Error('no spare pixels in the bone texture');
  if (!near) { if (to[at + 3] > 0) { to[at + 3] = 0; skeleton.boneTexture!.needsUpdate = true; } return; }
  STICKS.forEach(([from, end, radius], i) => {
    a.setFromMatrixPosition(rig.b(from).matrixWorld); b.setFromMatrixPosition(rig.b(end).matrixWorld);
    if (end === 'Head') { a.copy(b); b.addScaledVector(up.setFromMatrixColumn(rig.b('Head').matrixWorld, 1).normalize(), .13); } // the skull above its joint
    a.toArray(to, at + i * 8); to[at + i * 8 + 3] = radius; b.toArray(to, at + i * 8 + 4);
  });
}
const up = new THREE.Vector3();
