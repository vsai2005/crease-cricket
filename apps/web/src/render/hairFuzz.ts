import * as THREE from 'three';
import { NECK_LIFT } from './kitFit';

/**
 * Short hair with a soft outline. The modelled hair is a smooth shell, which shows as soon as somebody takes the field without a cap. Over
 * it lie ten thin copies, each a little further out, and each shows only the tips of tufts that reach that far: together they are
 * thousands of separate tufts, dark at the roots. One draw call, near the camera only.
 */
const LAYERS = 10;
/** Length of the hair and distance from tuft to tuft (m). */
export const HAIR_LENGTH = .0085, TUFT = .0020;
/** How far the outermost tufts reach over the edge of the hair (m). */
export const RIM_REACH = .008;
/** Further away than this (m) the shell is as good. */
export const FUZZ_REACH = 9;

/** For every corner on the rim of a patch of surface, the way off it (length 1); nothing for the corners inside. Corners in the same place count as one. */
export function rimOf(position: ArrayLike<number>, index: ArrayLike<number>): Float32Array {
  const same = new Map<string, number>(), at = Array.from({ length: position.length / 3 }, (_, i) => { const key = [0, 1, 2].map(c => Math.round(position[i * 3 + c] * 2e4)).join(); return same.get(key) ?? (same.set(key, i), i); });
  const sides = new Map<string, [from: number, to: number, across: number, times: number]>();
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = at[index[t + k]], b = at[index[t + (k + 1) % 3]], key = a < b ? `${a},${b}` : `${b},${a}`, known = sides.get(key);
    if (known) known[3]++; else sides.set(key, [a, b, at[index[t + (k + 2) % 3]], 1]);
  }
  const way = new Float32Array(position.length), p = (i: number) => new THREE.Vector3().fromArray(position as number[], i * 3);
  for (const [a, b, inner, times] of sides.values()) if (times === 1 && a !== b) {
    const along = p(b).sub(p(a)).normalize(), off = p(a).sub(p(inner)); off.addScaledVector(along, -off.dot(along)).normalize();
    for (const v of [a, b]) off.toArray().forEach((n, c) => { way[v * 3 + c] += n; });
  }
  const out = new Float32Array(position.length), v = new THREE.Vector3();
  at.forEach((w, i) => { v.fromArray(way, w * 3); if (v.lengthSq() > 1e-6) v.normalize().toArray(out, i * 3); });
  return out;
}

/** The triangles of one material of a player's mesh, on their own, once for each layer. */
export function tuftGeometry(source: THREE.BufferGeometry, group: { start: number; count: number }): THREE.InstancedBufferGeometry {
  const out = new THREE.InstancedBufferGeometry(), index = source.index!, own = new Map<number, number>(), list: number[] = [];
  const order = Array.from({ length: group.count }, (_, i) => { const v = index.getX(group.start + i); let w = own.get(v); if (w === undefined) { own.set(v, w = list.length); list.push(v); } return w; });
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight']) {
    const from = source.attributes[name], size = from.itemSize, to = name === 'skinIndex' ? new Uint16Array(list.length * size) : new Float32Array(list.length * size);
    list.forEach((v, w) => { for (let c = 0; c < size; c++) to[w * size + c] = from.getComponent(v, c); });
    out.setAttribute(name, new THREE.BufferAttribute(to, size));
  }
  out.setIndex(order);
  out.setAttribute('rim', new THREE.BufferAttribute(rimOf(out.attributes.position.array, order), 3));
  out.setAttribute('layer', new THREE.InstancedBufferAttribute(Float32Array.from({ length: LAYERS }, (_, i) => (i + 1) / LAYERS), 1));
  out.instanceCount = LAYERS;
  return out;
}

export class HairFuzz {
  readonly mesh: THREE.SkinnedMesh;
  /** `hair`: which of the body's materials is hair. The tufts keep its colour, whoever is dressed as whom. */
  constructor(body: THREE.SkinnedMesh, hair: number) {
    const shell = (body.material as THREE.Material[])[hair] as THREE.MeshStandardMaterial;
    const group = body.geometry.groups.find(g => g.materialIndex === hair)!;
    const material = new THREE.MeshStandardMaterial({ name: 'HairFuzz', roughness: .8 });
    material.color = shell.color;
    material.onBeforeCompile = shader => {
      shader.uniforms.hairMap = { value: shell.map };
      shader.vertexShader = 'attribute float layer; attribute vec3 rim;\nvarying vec3 tuftAt, tuftUp; varying float tuftOut;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        tuftAt = position; tuftUp = normal; tuftOut = layer;
        // Clipped short at the sides and the nape, longest on top (render/barber.ts cuts the shell the same way).
        float clip = mix(.16, 1., smoothstep(${(1.650 + NECK_LIFT).toFixed(3)}, ${(1.708 + NECK_LIFT).toFixed(3)}, position.y));
        transformed += (normal * layer * ${HAIR_LENGTH} - vec3(0., .0016, 0.) * layer * layer) * clip;
        // At the hairline they lie flat and reach over the skin, or the hair would end at a line.
        if (dot(rim, rim) > .1) transformed += (rim * ${RIM_REACH} * layer - normal * layer * ${HAIR_LENGTH * .72}) * max(.34, clip);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 tuftAt, tuftUp; varying float tuftOut;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Tufts are read larger from further away, or they would flicker between the pixels.
          float pixel = length(fwidth(tuftAt)), size = ${TUFT} * exp2(ceil(max(0., log2(pixel * 1.25 / ${TUFT}))));
          vec3 q = tuftAt / size;
          q += .85 * sin(q.yzx * .73 + 1.4 * sin(q.zxy * .41)); // or the tufts stand in rows, like a doll's
          vec3 cell = floor(q), up = normalize(tuftUp);
          vec3 r = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
          float tall = .45 + .55 * r.z, high = tuftOut / tall;
          vec3 off = q - cell - (.5 + .22 * (r - .5) + .22 * high * vec3(sin(r.x * 40.), -.5, cos(r.x * 40.)));
          off -= up * dot(off, up);
          // The first layer is whole: the dark of the roots, over the shell.
          if (tuftOut > .15 && (high > 1. || dot(off, off) > pow(mix(.50, .14, high), 2.))) discard;
          diffuseColor.rgb *= mix(.045, .19, high * high) * (.75 + .5 * r.y);`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = .12; material.specularColor *= .5; // no pale rim on dark hair')
        // The sky in the ends of the hair: black hair in the shade was a hole in the picture.
        .replace('#include <opaque_fragment>', 'outgoingLight += irradiance * vec3(.030, .032, .037) * (.22 + high * high) * (.6 + .8 * r.y);\n#include <opaque_fragment>');
    };
    this.mesh = new THREE.SkinnedMesh(tuftGeometry(body.geometry, group), material);
    this.mesh.name = 'HairFuzz';
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.bindMode = body.bindMode;
    this.mesh.bind(body.skeleton, body.bindMatrix);
    this.mesh.visible = false;
    body.add(this.mesh);
  }
  /** `near`: the player is close enough and the setting draws him in full. */
  show(near: boolean) { this.mesh.visible = near; }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
