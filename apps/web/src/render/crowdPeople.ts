import * as THREE from 'three';

/**
 * The crowd for the detailed settings: one picture per seat, 32 people sitting or cheering, rendered from CC0 MakeHuman
 * bodies (tools/colab/job_people.py). Two triangles each, so every seat can be taken for a thirtieth of the old cost.
 */
export const CROWD_PICTURES = '/assets/textures/crowd_people.ktx2';
/** Two bytes per seat of stadium_seats.bin: how much of the sun and of the open sky reaches it. */
export const SEAT_LIGHT = '/assets/stadium_seats_light.bin';

export const PEOPLE = 32;
const COLUMNS = 8, ROWS = 8, WIDE = 1, HIGH = 1.75, LOW = -.4; // as premium_people.py

export type CrowdClock = { crowdTime: { value: number }; crowdReaction: { value: number } };

/** Small seeded generator: the same crowd on every load. */
function generator(seed: number) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let m = Math.imul(state ^ (state >>> 15), state | 1);
    m ^= m + Math.imul(m ^ (m >>> 7), m | 61);
    return ((m ^ (m >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Who sits where. Seats come in a shuffled order, so drawing fewer of them thins the crowd evenly. Neighbours differ:
 * a seat never repeats the person of the seat before it in the file.
 */
export function seatPeople(seats: Float32Array, light: Uint8Array | null, seed = 41) {
  const count = seats.length / 4, rnd = generator(seed), person = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    person[i] = Math.floor(rnd() * PEOPLE);
    if (i && person[i] === person[i - 1]) person[i] = (person[i] + 1 + Math.floor(rnd() * (PEOPLE - 1))) % PEOPLE;
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const place = new Float32Array(count * 4), look = new Float32Array(count * 4), glow = new Float32Array(count * 2), tint = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    const i = order[k];
    place.set([seats[i * 4], seats[i * 4 + 1], seats[i * 4 + 2], .94 + .13 * rnd()], k * 4);
    look.set([person[i], rnd() < .5 ? -1 : 1, rnd() * 30, rnd() ** .7], k * 4); // who, mirrored, time offset, excitability
    glow.set(light ? [light[i * 2] / 255, light[i * 2 + 1] / 255] : [1, 1], k * 2);
    const shade = .86 + .28 * rnd();
    tint.set([shade * (.96 + .08 * rnd()), shade, shade * (.96 + .08 * rnd())], k * 3);
  }
  return { count, place, look, glow, tint };
}

export function crowdOfPeople(map: THREE.Texture, seats: Float32Array, light: Uint8Array | null, night: boolean): { mesh: THREE.Mesh; clock: CrowdClock; seats: number } {
  const made = seatPeople(seats, light);
  const plane = new THREE.PlaneGeometry(WIDE, HIGH).translate(0, LOW + HIGH / 2, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, plane.attributes[name]);
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(made.place, 4));
  geometry.setAttribute('look', new THREE.InstancedBufferAttribute(made.look, 4));
  geometry.setAttribute('glow', new THREE.InstancedBufferAttribute(made.glow, 2));
  geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(made.tint, 3));
  geometry.instanceCount = made.count;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const clock: CrowdClock = { crowdTime: { value: 0 }, crowdReaction: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ name: 'CrowdPeople', map, roughness: 1, alphaTest: .42, alphaToCoverage: true });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, clock);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 place, look;
        attribute vec2 glow;
        attribute vec3 tint;
        uniform float crowdTime, crowdReaction;
        varying vec2 vGlow;
        varying vec3 vTint;
        varying float vFan;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vGlow = glow; vTint = tint; vFan = fract(look.z * 7.13);
        float excited = crowdReaction * (.35 + .9 * look.w) - .1 * (1. - look.w);
        float up = step(.5, excited);${night ? `
        // Phones and cameras flash in the dark stands, many more when something happens.
        if (fract(sin(dot(vec2(look.z * 9.7 + place.x, floor(crowdTime * 7.)), vec2(12.9898, 78.233))) * 43758.5453) > .99985 - .0016 * crowdReaction) vFan = 2.;` : ''}
        // Mirrored half the time. Half a texel stays clear at each edge of a picture.
        vec2 cell = vec2(mod(look.x, ${COLUMNS}.), floor(look.x / ${COLUMNS}.) + up * ${ROWS / 2}.);
        vec2 inside = vec2(look.y > 0. ? uv.x : 1. - uv.x, uv.y) * .992 + .004;
        vMapUv = vec2((cell.x + inside.x) / ${COLUMNS}., (cell.y + 1. - inside.y) / ${ROWS}.);`)
      // Every stand faces the middle of the ground; that, and not the turning picture, decides how the sun falls on it.
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(-normalize(place.xz), .95).xzy);')
      .replace('#include <begin_vertex>', `
        vec2 facing = normalize(cameraPosition.xz - place.xz);
        float t = crowdTime + look.z;
        float sway = .018 * sin(t * .9) * position.y + up * .05 * sin(t * 5.3) * position.y;
        float hop = up * (.16 + .14 * abs(sin(t * (5. + 2. * look.w))));
        vec2 flat_ = vec2(position.x + sway, position.y + hop) * place.w;
        vec3 transformed = place.xyz + vec3(facing.y * flat_.x, flat_.y, -facing.x * flat_.x);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlow;\nvarying vec3 vTint;\nvarying float vFan;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Supporters: most white shirts are in the colours of one side or the other (render/teamKit.ts).
        float white = smoothstep(.42, .62, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
        vec3 colours = vFan < .42 ? vec3(.02, .13, .62) : vFan < .78 ? vec3(.86, .12, .012) : vec3(1.);
        diffuseColor.rgb *= vTint * 1.12 * mix(vec3(1.), colours, white);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directDiffuse *= ${night ? '.3' : 'vGlow.x'};
        reflectedLight.indirectDiffuse *= .35 + .65 * vGlow.y;`)
      .replace('#include <opaque_fragment>', night ? 'if (vFan > 1.5) outgoingLight = vec3(2.2, 2.3, 2.5);\n#include <opaque_fragment>' : '#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'crowd-people' + night;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'CrowdPeople';
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  return { mesh, clock, seats: made.count };
}
