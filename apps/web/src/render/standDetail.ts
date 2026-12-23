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
  float inner = smoothstep(104., 74., out_); // the open edge catches more light than the back of the stand
  #ifdef NIGHT_ROOF
    // Lamps at the foot of every rib wash the cloth in the ground's colour, brightest beside them.
    float depth = clamp((out_ - 80.) / 21., 0., 1.), beside = bay / (out_ * ${(Math.PI / 96).toFixed(4)});
    float wash = mix(.16, 1.9, depth * depth) * mix(.55, 1.25, beside * beside);
    wash *= 1. + roofWave.y * sin(atan(at.z * .92, at.x) * 5. - roofWave.x) + .35 * roofWave.z; // nightShow.ts
    vec3 lit = (glow + vec3(.05, .03, .02) * wash * wash) * wash * (1. - .8 * rib) * (1. - .45 * seam);
    return lit;
  #else
    return glow * sag * mix(.5, 1.12, inner) * (1. - .62 * rib) * (1. - .2 * seam);
  #endif
}`;
export const membraneGlow = (night: boolean) => night ? new THREE.Color(.36, .028, .035) : new THREE.Color(.46, .5, .545);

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
