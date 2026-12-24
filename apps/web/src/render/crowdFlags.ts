import * as THREE from 'three';
import { TEAM_COLOURS } from './teamKit';
import type { CrowdClock } from './crowdPeople';

/**
 * Flags in the crowd, in the colours of the side whose supporters sit there. They hang and drift between balls, and are swung from side
 * to side when something happens. All of them are one draw call; the cloth moves in the vertex shader.
 */
export const FLAGS = 84;
const WIDE = 1.7, HIGH = 1.1, POLE = 2.3, ACROSS = 10, DOWN = 5;

/** Which seats hold one: spread over the ground, never two within a few metres, none in the first rows where they would stand before the
 * boards. `seats`: x, y, z, yaw of every seat. */
export function flagSeats(seats: Float32Array, count = FLAGS, apart = 7.5): number[] {
  const all = seats.length / 4, out: number[] = [];
  let state = 77;
  for (let tries = 0; tries < all && out.length < count; tries++) {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39 | 0;
    const i = (state >>> 0) % all, x = seats[i * 4], y = seats[i * 4 + 1], z = seats[i * 4 + 2];
    if (y < 3.4 || out.some(j => Math.hypot(seats[j * 4] - x, (seats[j * 4 + 1] - y) * 2, seats[j * 4 + 2] - z) < apart)) continue;
    out.push(i);
  }
  return out;
}
/** The supporters of a side sit together: the same blocks as the shirts (crowdPeople.ts). 1 for the home side's. */
export const homeBlock = (x: number, z: number) => Math.sin(Math.atan2(z, x) * 5 + 1.1) > 0 ? 1 : 0;

export function crowdFlags(seats: Float32Array, light: Uint8Array | null, clock: CrowdClock, night: boolean) {
  const held = flagSeats(seats), plane = new THREE.PlaneGeometry(1, 1, ACROSS, DOWN).translate(.5, 0, 0), pole = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
  // The cloth first, then the pole as two more triangles; `cloth` tells them apart.
  const n = plane.attributes.position.count, position = new Float32Array((n + 4) * 3), cloth = new Float32Array(n + 4), uv = new Float32Array((n + 4) * 2);
  position.set(plane.attributes.position.array); position.set(pole.attributes.position.array, n * 3); cloth.fill(1, 0, n);
  uv.set(plane.attributes.uv.array); uv.set(pole.attributes.uv.array, n * 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geometry.setAttribute('cloth', new THREE.BufferAttribute(cloth, 1));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((n + 4) * 3).fill(0).map((_, i) => i % 3 === 2 ? 1 : 0), 3));
  geometry.setIndex([...plane.index!.array, ...Array.from(pole.index!.array, i => i + n)]);
  const place = new Float32Array(held.length * 4), look = new Float32Array(held.length * 4);
  held.forEach((i, k) => {
    const x = seats[i * 4], z = seats[i * 4 + 2], wild = Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1;
    place.set([x, seats[i * 4 + 1] + .75, z, k * 2.4 + wild * 6], k * 4);
    look.set([homeBlock(x, z), k % 3, light ? light[i * 2] / 255 : 1, wild], k * 4); // side, design, sun on the seat, eagerness
  });
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4)); geometry.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
  geometry.instanceCount = held.length;
  const colour = (c: string) => new THREE.Color(c), { home, away } = TEAM_COLOURS;
  const colours = [home.main, home.trim, '#ffffff', away.main, away.side, '#ffffff'].map(colour);
  const material = new THREE.MeshStandardMaterial({ name: 'CrowdFlags', side: THREE.DoubleSide, roughness: .85 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, clock, { flagColours: { value: colours } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 place, look; attribute float cloth;
        uniform float crowdTime, crowdReaction;
        varying vec2 vFlag; varying vec3 vLook; varying float vCloth;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 inward = normalize(vec3(-place.x, 0., -place.z)), sideways = vec3(inward.z, 0., -inward.x);
        float t = crowdTime + place.w, wild = clamp(crowdReaction * (.6 + .8 * look.w), 0., 1.);
        // The pole is swung from side to side, the cloth is dragged after it.
        float swing = sin(t * 1.1) * .16 + wild * .85 * sin(t * (4.1 + 1.6 * look.w)), drag = wild * cos(t * (4.1 + 1.6 * look.w));
        vec3 stick = normalize(vec3(0., cos(swing), 0.) + sideways * sin(swing) + inward * .22), fly = normalize(cross(cross(stick, sideways), stick));
        float way = drag < -.12 ? -1. : 1., x = position.x, wave = 6.2 * x - t * (3.4 + 5. * wild), tall = (.07 + .12 * wild) * x;
        fly *= way;
        vec3 flat_ = normalize(cross(fly, stick));
        float bend = cloth * tall * 6.2 * cos(wave);
        vec3 objectNormal = normalize(flat_ - fly * bend);`)
      .replace('#include <begin_vertex>', `
        vFlag = uv; vLook = look.xyz; vCloth = cloth;
        vec3 top = place.xyz + stick * ${(POLE - HIGH / 2).toFixed(2)};
        float sag = (.42 - .30 * wild) * x * x;
        vec3 transformed = cloth > .5
          ? top + fly * x * ${WIDE.toFixed(1)} * (1. - .12 * tall) + stick * position.y * ${HIGH.toFixed(1)} - vec3(0., sag, 0.) + flat_ * tall * sin(wave + position.y * 1.7)
          : place.xyz + stick * position.y * ${POLE.toFixed(1)} + sideways * position.x * .035;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFlag; varying vec3 vLook; varying float vCloth; uniform vec3 flagColours[6];')
      .replace('#include <color_fragment>', `#include <color_fragment>
        int from = vLook.x > .5 ? 0 : 3;
        vec3 a = flagColours[from], b = flagColours[from + 1], c = flagColours[from + 2];
        vec2 at = (vFlag - .5) * vec2(${(WIDE / HIGH).toFixed(3)}, 1.);
        float line = fwidth(at.y) + .004, ball = length(at);
        // Three plain designs: a ball with its seam, a white band between two thin lines, a slanting band. All mostly in the side's own dark colour:
        // broad orange stripes looked like tape round a building site.
        vec3 dye = a;
        if (vLook.y < .5) { dye = mix(b, a, smoothstep(.27, .27 + line, ball)); dye = mix(dye, c, (1. - smoothstep(.018, .018 + line, abs(at.x + .5 * at.y * at.y - .02))) * step(ball, .27)); }
        else if (vLook.y < 1.5) { float band = abs(at.y); dye = mix(c * .92, a, smoothstep(.10 - line, .10, band)); dye = mix(dye, b, (1. - smoothstep(.016, .016 + line, abs(band - .13)))); }
        else dye = mix(a, b, 1. - smoothstep(.075, .075 + line, abs(at.x * .55 - at.y)));
        diffuseColor.rgb = vCloth > .5 ? dye : vec3(.30, .29, .27);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directDiffuse *= ${night ? '.45' : 'vLook.z'}; reflectedLight.directSpecular *= ${night ? '.45' : 'vLook.z'};
        reflectedLight.indirectDiffuse += diffuseColor.rgb * ${night ? 'vec3(.10, .10, .09)' : 'vec3(.26, .27, .18)'};`);
  };
  material.customProgramCacheKey = () => 'crowd-flags' + night;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'CrowdFlags'; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false;
  return { mesh, dispose() { geometry.dispose(); material.dispose(); plane.dispose(); pole.dispose(); } };
}
