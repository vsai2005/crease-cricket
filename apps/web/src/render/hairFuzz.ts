import * as THREE from 'three';

/**
 * Short hair with a soft outline. The modelled hair is a smooth shell, which shows as soon as somebody takes the field without a cap. Over
 * it lie ten thin copies, each a little further out, and each shows only the tips of tufts that reach that far: together they are
 * thousands of separate tufts, dark at the roots. One draw call, near the camera only.
 */
const LAYERS = 10;
/** Length of the hair and distance from tuft to tuft (m). */
export const HAIR_LENGTH = .0075, TUFT = .0024;
/** Further away than this (m) the shell is as good. */
export const FUZZ_REACH = 9;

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
      shader.vertexShader = 'attribute float layer;\nvarying vec3 tuftAt, tuftUp; varying float tuftOut;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        tuftAt = position; tuftUp = normal; tuftOut = layer;
        transformed += normal * layer * ${HAIR_LENGTH} - vec3(0., .0016, 0.) * layer * layer;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 tuftAt, tuftUp; varying float tuftOut;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Tufts are read larger from further away, or they would flicker between the pixels.
          float pixel = length(fwidth(tuftAt)), size = ${TUFT} * exp2(ceil(max(0., log2(pixel * 1.25 / ${TUFT}))));
          vec3 q = tuftAt / size, cell = floor(q), up = normalize(tuftUp);
          vec3 r = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
          float tall = .45 + .55 * r.z, high = tuftOut / tall;
          vec3 off = q - cell - (.5 + .22 * (r - .5) + .16 * high * vec3(sin(r.x * 40.), 0., cos(r.x * 40.)));
          off -= up * dot(off, up);
          if (high > 1. || dot(off, off) > pow(mix(.50, .16, high), 2.)) discard;
          diffuseColor.rgb *= mix(.045, .19, high * high) * (.75 + .5 * r.y);`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = .12; material.specularColor *= .5; // no pale rim on dark hair');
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
