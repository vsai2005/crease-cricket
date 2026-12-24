/**
 * Two parts of the stadium that are drawn by a formula, on every setting, in place of one flat colour each:
 * the pale fabric roof seen from below, and the slats and frame of the sightscreens.
 */
import * as THREE from 'three';
import type { RoofLamps } from './nightShow';

/** From below, a fabric roof glows with the sunlight that comes through it. Seams run round it and steel ribs across it. */
export const MEMBRANE_GLSL = /* glsl */`
#ifdef NIGHT_ROOF
uniform vec3 roofWave;
#endif
vec3 membrane(vec3 at, vec3 glow) {
  float round = atan(at.z * .92, at.x) * ${(96 / (2 * Math.PI)).toFixed(4)}; // 96 bays
  float out_ = length(at.xz * vec2(1., .945));
  float across = length(vec2(dFdx(at.x), dFdy(at.x))) + length(vec2(dFdx(at.z), dFdy(at.z))); // no seam where the angle jumps
  float bay = abs(fract(round) - .5) * 2. * out_ * ${(Math.PI / 96).toFixed(4)}; // metres from the middle of a bay
  float rib = smoothstep(.16 + across, .16, out_ * ${(Math.PI / 96).toFixed(4)} - bay) / (1. + 2.5 * across);
  float seam = smoothstep(.05 + across, .05, abs(fract(out_ / 3.4) - .5) * 3.4) / (1. + 9. * across);
  float sag = 1. - .16 * smoothstep(.2, 1., bay / (out_ * ${(Math.PI / 96).toFixed(4)})); // each bay is a shallow cushion
  // What carries it: a girder at every fourth rib, and two beams that run right round.
  float girder = smoothstep(.27 + across, .27, (.5 - abs(fract(round / 4. + .5) - .5)) * out_ * ${(Math.PI / 12).toFixed(4)}) / (1. + 1.2 * across);
  float beam = smoothstep(.22 + across, .22, min(abs(out_ - 83.), abs(out_ - 93.))) / (1. + 1.2 * across);
  float inner = smoothstep(104., 74., out_); // the open edge catches more light than the back of the stand
  #ifdef NIGHT_ROOF
    // Lamps at the foot of every rib wash the cloth in the ground's colour, brightest beside them.
    float depth = clamp((out_ - 80.) / 21., 0., 1.), beside = bay / (out_ * ${(Math.PI / 96).toFixed(4)});
    float wash = mix(.16, 1.9, depth * depth) * mix(.55, 1.25, beside * beside);
    wash *= 1. + roofWave.y * sin(atan(at.z * .92, at.x) * 5. - roofWave.x) + .35 * roofWave.z; // nightShow.ts
    vec3 lit = (glow + vec3(.05, .03, .02) * wash * wash) * wash * (1. - .8 * rib) * (1. - .45 * seam) * (1. - .8 * max(girder, .85 * beam));
    return lit;
  #else
    return glow * sag * mix(.42, 1.12, inner) * (1. - .62 * rib) * (1. - .2 * seam) * (1. - .78 * max(girder, .85 * beam));
  #endif
}`;
export const membraneGlow = (night: boolean) => night ? new THREE.Color(.36, .028, .035) : new THREE.Color(.40, .435, .475);

/** Behind the glass at the back of a tier and in the pavilion: rooms, a floor every four metres, with their lights on, between dark pillars. `turn` runs round the ground. */
export const ROOMS_GLSL = /* glsl */`
vec3 rooms(vec3 at, float power) {
  float along = atan(at.z * .945, at.x) * 92., cell = along / 5.4, inside = abs(fract(cell) - .5) * 2.;
  float up = fract((at.y - 6.2) / 4.01), soft = fwidth(along) / 5.4 * 2.;
  if (soft > .8) soft = .1; // the seam of the angle
  float pillar = smoothstep(.93 - soft, .93 + soft, inside), who = fract(sin(floor(cell) * 91.7) * 4375.5);
  vec3 wall = mix(vec3(.05, .03, .016), vec3(.52, .33, .17), up * up) * (.45 + .55 * who) * step(.12, who);
  float tube = smoothstep(.06, .03, abs(up - .8)) * smoothstep(.62 + soft, .62, inside) * step(.35, who);
  return mix(wall * power + vec3(1.3, 1.25, 1.1) * tube * power, vec3(.02, .022, .026), pillar);
}`;
export const ROOM_POWER = { day: .1, night: .8 } as const;

/** `at`: metres along the screen and up from the ground. */
export const SCREEN_GLSL = /* glsl */`
vec3 screenBoard(vec2 at, vec3 paint) {
  float fine = fwidth(at.y);
  float slat = fract((at.y - .6) / .34), gap = smoothstep(.0, .1, slat) * smoothstep(1., .93, slat);
  vec3 board = paint * mix(1., mix(.4, .74 + .5 * slat, gap), clamp(1. - fine * 5., 0., 1.));
  float edge = min(7. - abs(at.x), min(at.y - .6, 6.72 - at.y)), post = abs(abs(at.x) - 2.35);
  return mix(board, vec3(.33, .345, .36), max(1. - smoothstep(.1, .1 + fine * 1.5, edge), .55 * (1. - smoothstep(.04, .04 + fine * 1.5, post))));
}`;

/** The three tiers: height of the first step, of every step in an aisle, and of the last one (measured in the model, m). */
export const TIERS = [{ from: 1.6, base: 1.67, rise: .27, to: 6.84 }, { from: 10.5, base: 10.59, rise: .3855, to: 16.02 }, { from: 19.6, base: 19.68, rise: .48, to: 27.4 }] as const;
/** There are 32 aisles on every tier, one above the other. */
export const AISLES = 32;
/**
 * What is painted on the stands: the edge of every step in the aisles in yellow, as the rules for grounds ask, treads worn pale and
 * dark corners under them; and the joints between the panels of the balcony fronts. at: place in the ground (m).
 */
export const STAND_GLSL = /* glsl */`
// How far round the oval a place is (0 to 1), as the aisles count it: the stands lie further out on an oval that grows rounder.
float standTurn(vec3 at) { float z = at.z * .945; return atan(z / (1.01 - .0019 * (length(vec2(at.x, z)) - 76.)), at.x) * ${(1 / (2 * Math.PI)).toFixed(6)}; }
float standUpright(vec3 dx, vec3 dy) { vec3 n = cross(dx, dy); return 1. - smoothstep(.25, .64, n.y * n.y / max(dot(n, n), 1e-12)); }
// dx, dy: steps of the place to the next pixels.
vec3 standSteps(vec3 at, vec3 paint, vec3 dx, vec3 dy) {
  if (at.y < ${TIERS[0].from} || at.y > ${TIERS[2].to}) return paint;
  // ${AISLES} times the angle, without asking for the angle: a direction squared is a direction twice as far round.
  vec2 d = at.xz * vec2(1., .945); float r = length(d); d.y /= 1.01 - .0019 * (r - 76.);
  d = vec2(d.x * d.x - d.y * d.y, 2. * d.x * d.y) / dot(d, d);
  ${'d = vec2(d.x * d.x - d.y * d.y, 2. * d.x * d.y); '.repeat(Math.log2(AISLES) - 1)}
  if (d.x < ${Math.cos(AISLES * .62 * Math.PI / 180).toFixed(4)} || r < 70.5) return paint;
  vec2 tier = at.y > ${TIERS[2].from} ? vec2(${TIERS[2].base}, ${TIERS[2].rise.toFixed(4)}) : at.y > ${TIERS[1].from} ? vec2(${TIERS[1].base}, ${TIERS[1].rise}) : vec2(${TIERS[0].base}, ${TIERS[0].rise.toFixed(4)});
  float top = at.y > ${TIERS[2].from} ? ${TIERS[2].to} : at.y > ${TIERS[1].from} ? ${TIERS[1].to} : ${TIERS[0].to};
  if (at.y > top) return paint;
  float up = fract((at.y - tier.x + .02) / tier.y) * tier.y, fine = abs(dx.y) + abs(dy.y), upright = standUpright(dx, dy), aisle = smoothstep(${Math.cos(AISLES * .62 * Math.PI / 180).toFixed(4)}, ${Math.cos(AISLES * .56 * Math.PI / 180).toFixed(4)}, d.x);
  float edge = smoothstep(tier.y - .062 - fine, tier.y - .062, up) * upright;
  // Under about two pixels a step the edges run together: half their strength over the whole riser.
  edge = mix(edge, .15 * upright, smoothstep(tier.y * .25, tier.y * .6, fine));
  vec3 stair = paint * mix(1.22, mix(.5, .86, smoothstep(0., tier.y * .7, up)), upright);
  return mix(paint, mix(stair, vec3(.40, .35, .22), .8 * edge), aisle);
}
vec3 standPanels(vec3 at, vec3 paint, float upright) {
  float round = standTurn(at) * 160., fine = length(vec2(dFdx(at.x), dFdy(at.x))) + length(vec2(dFdx(at.z), dFdy(at.z)));
  float across = (.5 - abs(fract(round) - .5)) * 3.1, down = abs(fract((at.y - 9.) / 1.42) - .5) * 1.42;
  float joint = max(smoothstep(.03 + fine, .012, across) / (1. + 14. * fine), smoothstep(.70 - fwidth(at.y), .70, down) / (1. + 14. * fwidth(at.y)));
  float each_ = fract(sin(dot(vec2(floor(round), floor((at.y - 9.) / 1.42 + .5)), vec2(12.99, 78.23))) * 43758.5);
  return paint * mix(1., (.90 + .22 * each_) * (1. - .55 * joint), upright);
}
/** The glass on the front of the balconies: panes between posts, under a steel rail. Returns the colour, and how solid it is. */
vec4 standGlass(vec3 at) {
  float foot = at.y > 15. ? 20.45 : 10.6, up = (at.y - foot) / .95, round = standTurn(at) * 384.;
  float fine = length(vec2(dFdx(at.x), dFdy(at.x))) + length(vec2(dFdx(at.z), dFdy(at.z))), across = (.5 - abs(fract(round) - .5)) * 1.3;
  float steel = max(smoothstep(.04 + fine, .03, across) / (1. + 6. * fine), max(smoothstep(.93 - fwidth(up), .93, up), smoothstep(.05, .05 - fwidth(up), up)));
  float glare = smoothstep(.36, .5, abs(fract(round * .5 + up * .33 + .17 * sin(floor(round) * 2.7)) - .5));
  return mix(vec4(mix(vec3(.10, .15, .19), vec3(.34, .43, .50), .25 + .45 * up + .4 * glare), .62), vec4(.46, .48, .50, 1.), steel);
}`;

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const placed = (shader: Shader) => {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStand;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvStand = (modelMatrix * vec4(transformed, 1.)).xyz;');
};

/** The roof and the ceiling under it, for the settings that draw the stadium in its own materials. */
export function fabricRoof(material: THREE.MeshStandardMaterial, night: boolean, lamps?: RoofLamps) {
  if (night) material.defines = { ...material.defines, NIGHT_ROOF: '' };
  material.aoMap = null;
  material.onBeforeCompile = shader => {
    placed(shader as unknown as Shader);
    Object.assign(shader.uniforms, lamps ?? { roofGlow: { value: membraneGlow(night) }, roofWave: { value: new THREE.Vector3() } });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStand; uniform vec3 roofGlow;\n${MEMBRANE_GLSL}`)
      .replace('#include <opaque_fragment>', 'if (cameraPosition.y < vStand.y) outgoingLight = membrane(vStand, roofGlow);\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'fabric-roof';
  material.needsUpdate = true;
}

/** Puts something of STAND_GLSL on a material of the stands; what its shader already does stays. */
function painted(material: THREE.MeshStandardMaterial, what: string, body: string) {
  const before = material.onBeforeCompile, key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : undefined;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    placed(shader as unknown as Shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vStand;\n${STAND_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 standX = dFdx(vStand), standY = dFdy(vStand);\n${body}`);
  };
  material.customProgramCacheKey = () => (key?.call(material) ?? '') + what;
  material.needsUpdate = true;
}
export const paintedSteps = (material: THREE.MeshStandardMaterial) => painted(material, '-steps', 'diffuseColor.rgb = standSteps(vStand, diffuseColor.rgb, standX, standY);');
export const paintedPanels = (material: THREE.MeshStandardMaterial) => painted(material, '-panels', 'diffuseColor.rgb = standPanels(vStand, diffuseColor.rgb, standUpright(standX, standY));');
export const glassFront = (material: THREE.MeshStandardMaterial) => {
  material.transparent = true; material.depthWrite = false; material.opacity = 1;
  painted(material, '-glass', 'diffuseColor = standGlass(vStand);');
};

/** The wall at the back of the lower tier. */
export function litRooms(material: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial, night: boolean) {
  material.onBeforeCompile = shader => {
    placed(shader as unknown as Shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStand;\n${ROOMS_GLSL}`)
      .replace('#include <opaque_fragment>', `outgoingLight = rooms(vStand, ${ROOM_POWER[night ? 'night' : 'day'].toFixed(2)});\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'lit-rooms' + night;
}

export function slattedScreen(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = shader => {
    placed(shader as unknown as Shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStand;\n${SCREEN_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = screenBoard(vStand.xy, diffuseColor.rgb);');
  };
  material.customProgramCacheKey = () => 'slatted-screen';
  material.needsUpdate = true;
}
