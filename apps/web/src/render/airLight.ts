import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { ROOF_SPAN, type RoofShade } from './roofShade';

/**
 * The air in the ground. By day the sun comes in over the roof and lights the air it passes through; the air under the roof
 * stays dark. So the far stands are paler than the near ones, more so towards the sun, and a beam of light lies across the
 * ground where the shadow ends. By night the air glows round the floodlights and hangs over the lit field.
 *
 * Games usually march through the air in many small steps for this. The sun stands still here and its shadow is known (roofShade.ts):
 * a point is in the shade when its sunbeam lands in the shade, so the path of a look through the air becomes a straight line across
 * that one picture, and a few soft samples of it are enough. The light of a lamp along such a path has a formula.
 */
export interface Air {
  /** Direction to the sun and the shadow of the stadium; none at night. */
  roof?: RoofShade; toSun: THREE.Vector3; sunlight: THREE.Color;
  sky: THREE.Color;
  /** Share of the light lost over a metre. */
  thickness: number;
  lamps: readonly THREE.Vector3[]; lamplight: THREE.Color;
}
const LAMPS = 4, SAMPLES = 8;
/** Edge of the bowl and the height of its rim (m): beyond them there is nothing to light. */
const BOWL = 98, RIM = 46;

const fragment = /* glsl */`
uniform vec3 airEye, airSun, airSunlight, airSky, airLamps[${LAMPS}], airLamplight;
uniform mat3 airRays;
uniform sampler2D airShade;
uniform vec2 airSlope;
uniform float airThick, airDay;
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 ray = airRays * vec3(uv * 2. - 1., 1.);
  float a = max(dot(ray.xz, ray.xz), 1e-6), b = dot(airEye.xz, ray.xz), c = dot(airEye.xz, airEye.xz) - ${(BOWL * BOWL).toFixed(1)};
  float far = min(-getViewZ(depth), (sqrt(max(b * b - a * c, 0.)) - b) / a);
  // Out through the top of the bowl: the two limits melt into one another, or their edge would be a line across the sky.
  if (ray.y > 0.) { float up = max(${RIM.toFixed(1)} - airEye.y, 0.) / ray.y; far = min(far, pow(pow(max(far, .1) * .01, -4.) + pow(max(up, .1) * .01, -4.), -.25) * 100.); }
  vec3 path = ray * max(far, 0.);
  float len = max(length(path), 1e-3), through = exp(-airThick * len);
  vec3 way = path / len, glow = airSky;
  if (airDay > .5) {
    vec2 from = (airEye.xz - airSlope * airEye.y) * ${(1 / ROOF_SPAN).toFixed(6)} + .5, along = (path.xz - airSlope * path.y) * ${(1 / ROOF_SPAN).toFixed(6)};
    float soft = log2(max(1., length(along) * ${(256 / SAMPLES).toFixed(1)})), lit = 0.;
    for (int i = 0; i < ${SAMPLES}; i++) lit += textureLod(airShade, from + along * ((float(i) + .5) * ${(1 / SAMPLES).toFixed(4)}), soft).r;
    // Dust throws light forward: the haze is brightest towards the sun.
    glow += airSunlight * lit * ${(1 / SAMPLES).toFixed(4)} * .6975 / pow(1.3025 - 1.1 * dot(way, airSun), 1.5);
  }
  vec3 color = inputColor.rgb * through + glow * (1. - through);
  if (airDay < .5) for (int i = 0; i < ${LAMPS}; i++) {
    vec3 q = airEye - airLamps[i];
    // Not nearer than 24 m: the lamps shine on the field, not back into the roof beside them (their own halo is a sprite).
    float near = dot(way, q), s = inversesqrt(max(dot(q, q) - near * near, 0.) + 576.);
    color += airLamplight * airThick * s * (atan((len + near) * s) - atan(near * s));
  }
  outputColor = vec4(color, inputColor.a);
}`;

export class AirEffect extends Effect {
  private eye?: THREE.PerspectiveCamera;
  constructor(air: Air) {
    super('AirEffect', fragment, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['airEye', new THREE.Uniform(new THREE.Vector3())], ['airRays', new THREE.Uniform(new THREE.Matrix3())],
        ['airSun', new THREE.Uniform(air.toSun.clone().normalize())], ['airSunlight', new THREE.Uniform(air.sunlight)], ['airSky', new THREE.Uniform(air.sky)],
        ['airShade', new THREE.Uniform(air.roof?.soft ?? null)], ['airSlope', new THREE.Uniform(air.roof?.slope ?? new THREE.Vector2())],
        ['airThick', new THREE.Uniform(air.thickness)], ['airDay', new THREE.Uniform(air.roof ? 1 : 0)],
        ['airLamps', new THREE.Uniform(Array.from({ length: LAMPS }, (_, i) => air.lamps[i]?.clone() ?? new THREE.Vector3(0, 1e4, 0)))], ['airLamplight', new THREE.Uniform(air.lamplight)],
      ]),
    });
  }
  override set mainCamera(camera: THREE.Camera) { this.eye = camera as THREE.PerspectiveCamera; }
  override update() {
    const camera = this.eye;
    if (!camera) return;
    (this.uniforms.get('airEye')!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    raysOf(camera, this.uniforms.get('airRays')!.value as THREE.Matrix3);
  }
}

/** Turns a place on the screen (-1 to 1 each way, and 1) into the way to look, as long as it takes to get 1 m deeper into the picture. */
export function raysOf(camera: THREE.PerspectiveCamera, out: THREE.Matrix3): THREE.Matrix3 {
  const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, x = 1 / p[0], y = 1 / p[5], ox = p[8] / p[0], oy = p[9] / p[5];
  return out.set(e[0] * x, e[4] * y, e[0] * ox + e[4] * oy - e[8], e[1] * x, e[5] * y, e[1] * ox + e[5] * oy - e[9], e[2] * x, e[6] * y, e[2] * ox + e[6] * oy - e[10]);
}
