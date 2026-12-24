import * as THREE from 'three';
import type { RoofLamps } from './nightShow';
import { membraneGlow } from './standDetail';
import { bySector, Ring, sectorOf } from './ring';

/**
 * The crowd for the detailed settings: one picture per seat, 32 people sitting or cheering, rendered from CC0 MakeHuman
 * bodies (tools/colab/job_people.py). Two triangles each, so every seat can be taken for a thirtieth of the old cost.
 */
export const CROWD_PICTURES = '/assets/textures/crowd_people.ktx2';
/** Two bytes per seat of stadium_seats.bin: how much of the sun and of the open sky reaches it. */
export const SEAT_LIGHT = '/assets/stadium_seats_light.bin';

export const PEOPLE = 32;
const COLUMNS = 8, ROWS = 8, WIDE = 1, HIGH = 1.75, LOW = -.4; // as premium_people.py
/** How much of a picture's height somebody who sits fills; the rest of the picture is empty and need not be drawn. */
export const SEATED = .775;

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

/** `share`: how many of the seats are taken. */
export function crowdOfPeople(map: THREE.Texture, seats: Float32Array, light: Uint8Array | null, night: boolean, share = 1, lamps?: RoofLamps) {
  const made = seatPeople(seats, light), placed = Math.round(made.count * share);
  // Round the ring, twice over: whichever arc the camera sees is one run of people (render/ring.ts).
  const { order, starts } = bySector(placed, i => sectorOf(made.place[i * 4], made.place[i * 4 + 2]));
  const ring = new Ring(), at = new THREE.Vector3();
  const FIELDS = { place: 4, look: 4, glow: 2, tint: 3 } as const, STRIDE = 13;
  const people = new THREE.InstancedInterleavedBuffer(new Float32Array(placed * 2 * STRIDE), STRIDE);
  order.forEach((i, k) => {
    let to = k * STRIDE;
    for (const [name, n] of Object.entries(FIELDS)) for (let c = 0; c < n; c++) people.array[to++] = made[name as keyof typeof FIELDS][i * n + c];
    at.fromArray(made.place, i * 4);
    ring.boxes[sectorOf(at.x, at.z)].expandByPoint(at);
  });
  people.array.copyWithin(placed * STRIDE, 0, placed * STRIDE);
  for (const box of ring.boxes) if (!box.isEmpty()) { box.expandByScalar(.7); box.max.y += 1.6; } // a person on their feet, arms up
  const plane = new THREE.PlaneGeometry(WIDE, HIGH).translate(0, LOW + HIGH / 2, 0);
  const starting = (sector: number) => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, plane.attributes[name]);
    let offset = starts[sector] * STRIDE;
    for (const [name, n] of Object.entries(FIELDS)) { geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(people, n, offset)); offset += n; }
    geometry.instanceCount = placed;
    return geometry;
  };
  const arcs: (THREE.InstancedBufferGeometry | undefined)[] = [starting(0)];
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const clock: CrowdClock = { crowdTime: { value: 0 }, crowdReaction: { value: 0 } };
  // Matt cloth on flat pictures: nothing of a full material's shine would show, and it was the dearest thing in the picture.
  const material = new THREE.MeshLambertMaterial({ name: 'CrowdPeople', map, alphaTest: .42, alphaToCoverage: true });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, clock, night ? lamps ?? { roofGlow: { value: membraneGlow(true) }, roofWave: { value: new THREE.Vector3() } } : {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 place, look;
        attribute vec2 glow;
        attribute vec3 tint;
        uniform float crowdTime, crowdReaction;
        varying vec2 vGlow;
        varying vec3 vTint;
        varying float vFan, vHigh, vTall;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vGlow = glow; vTint = tint; vHigh = place.y; vFan = fract(look.z * 7.13);
        // Seven in ten wear a side's colours, and its supporters sit together: whole blocks of blue, then of red.
        if (vFan < .72) vFan = fract(look.z * 3.77) < .5 + .49 * sin(atan(place.z, place.x) * 5. + 1.1) ? .2 : .6;
        float excited = crowdReaction * (.35 + .9 * look.w) - .1 * (1. - look.w);
        float up = step(.5, excited);
        // Between balls somebody here and there is on their feet for a few seconds.
        up = max(up, step(.988, fract(sin(dot(vec2(look.z * 3.1 + place.z, floor(crowdTime * .28 + look.z)), vec2(41.3, 289.1))) * 23758.5453)));${night ? `
        // Phones and cameras flash in the dark stands, many more when something happens.
        if (fract(sin(dot(vec2(look.z * 9.7 + place.x, floor(crowdTime * 7.)), vec2(12.9898, 78.233))) * 43758.5453) > .99985 - .0016 * crowdReaction) vFan = 2.;` : ''}
        float tall = uv.y * mix(${SEATED.toFixed(2)}, 1., up); vTall = tall;
        // Mirrored half the time. Half a texel stays clear at each edge of a picture.
        vec2 cell = vec2(mod(look.x, ${COLUMNS}.), floor(look.x / ${COLUMNS}.) + up * ${ROWS / 2}.);
        vec2 inside = vec2(look.y > 0. ? uv.x : 1. - uv.x, tall) * .992 + .004;
        vMapUv = vec2((cell.x + inside.x) / ${COLUMNS}., (cell.y + 1. - inside.y) / ${ROWS}.);`)
      // Every stand faces the middle of the ground; that, and not the turning picture, decides how the sun falls on it.
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(-normalize(place.xz), .95).xzy);')
      .replace('#include <begin_vertex>', `
        vec2 facing = normalize(cameraPosition.xz - place.xz);
        float t = crowdTime + look.z;
        float over = ${LOW.toFixed(2)} + ${HIGH.toFixed(2)} * tall; // the seat
        float sway = .018 * sin(t * .9) * over + up * .05 * sin(t * 5.3) * over;
        float hop = up * (.16 + .14 * abs(sin(t * (5. + 2. * look.w))));
        vec2 flat_ = vec2(position.x + sway, over + hop) * place.w;
        vec3 transformed = place.xyz + vec3(facing.y * flat_.x, flat_.y, -facing.x * flat_.x);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlow;\nvarying vec3 vTint;\nvarying float vFan, vHigh, vTall;' + (night ? '\nuniform vec3 roofGlow, roofWave;' : ''))
      .replace('#include <map_fragment>', `#include <map_fragment>
        float cloth = dot(diffuseColor.rgb, vec3(.3, .59, .11));
        // Skin is warm and neither dark nor pale; hair is nearly black. The rest of a picture is clothes.
        float skin = smoothstep(1.28, 1.6, diffuseColor.r / max(diffuseColor.b, .004)) * smoothstep(1.03, 1.16, diffuseColor.r / max(diffuseColor.g, .004)) * smoothstep(.025, .07, cloth);
        float wears = (1. - skin) * smoothstep(.006, .022, cloth);
        // Supporters wear their side's shirt whole (render/teamKit.ts), its folds as dark or light as the picture has them. Of the others
        // most are in dark everyday clothes, a few in white.
        vec3 colours = vFan < .4 ? vec3(.024, .048, .150) : vFan < .72 ? vec3(.175, .020, .028) : vFan < .75 ? vec3(.25, .16, .035) : vFan < .92 ? vec3(.045, .047, .056) : vec3(.23, .225, .21);
        diffuseColor.rgb = vTint * mix(diffuseColor.rgb * mix(${night ? '.62' : '.96'}, .9, skin), colours * clamp(.16 + 1.9 * sqrt(cloth), .2, 1.7) * ${night ? '.9' : '1.'}, .92 * wears);
        // Heads and shoulders catch the light; what is below them is behind the row in front. (Lit from head to foot a crowd is confetti.)
        diffuseColor.rgb *= mix(.16, 1.08, smoothstep(.12, .66, vTall));`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directDiffuse *= ${night ? '.4' : '.62 * vGlow.x'};
        // Under a roof most of the light comes up from the bright field in front. The further back a row, the less of it: every tier goes
        // dark towards its back. (Beside the big games our stands were twice as bright as theirs, and flat.)
        reflectedLight.indirectDiffuse *= ${night ? '.32 + 1.25 * vGlow.y' : '.26 + 1.25 * vGlow.y'};
        reflectedLight.indirectDiffuse += diffuseColor.rgb * ${night ? 'vec3(.046, .045, .040)' : 'vec3(.17, .175, .13)'} * (.45 + 1.1 * vGlow.y) * (1. - .4 * smoothstep(4., 32., vHigh));${night ? `
        reflectedLight.indirectDiffuse += diffuseColor.rgb * roofGlow * mix(smoothstep(17., 31., vHigh), 1., .4 * roofWave.z); // the lamps in the roof, on the top tier most` : ''}`)
      .replace('#include <opaque_fragment>', night ? 'if (vFan > 1.5) outgoingLight = vec3(2.2, 2.3, 2.5);\n#include <opaque_fragment>' : '#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'crowd-people' + night;
  const mesh = new THREE.Mesh(arcs[0], material);
  mesh.name = 'CrowdPeople';
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  return {
    mesh, clock, seats: placed,
    /** Only the people in view are drawn. */
    look(view: THREE.Frustum) {
      const { count } = ring.look(view).run(starts), arc = arcs[ring.first] ??= starting(ring.first);
      arc.instanceCount = count;
      mesh.geometry = arc;
    },
    dispose() { for (const g of arcs) g?.dispose(); },
  };
}
