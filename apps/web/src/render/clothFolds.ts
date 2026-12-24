import * as THREE from 'three';

/**
 * Folds in shirts and trousers. The pictures come from a simulation of cloth that is a little too long for its place
 * (tools/cloth_folds.mjs): squeezed, as it bunches over a belt, behind a knee and on a shoe; twisted, as it hangs over a chest and a
 * thigh. They are wrapped round each limb in the pose the body was modelled in, and grow deeper where the player bends
 * (clothMotion.ts tells how far knees and hips are bent).
 */
export const CLOTH_FOLDS = '/assets/textures/cloth_folds.webp';
const SIZE = 512;
/** The slope that full white stands for (printed by the tool). */
const STEEPEST = 1.3;
/** Shallower than simulated: at full depth dark cloth looked like camouflage. */
const DEPTH = .8;

/** One picture for every material; level cloth until it has arrived, so nothing waits for it and no shader is built twice. */
export const foldMap: { value: THREE.Texture } = { value: level() };
function level() { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1); t.needsUpdate = true; return t; }

/** The four grey pictures under each other as the four channels of one. */
export function packFolds(grey: ArrayLike<number>, stride = 1): Uint8Array<ArrayBuffer> {
  const n = SIZE * SIZE, out = new Uint8Array(n * 4);
  for (let c = 0; c < 4; c++) for (let i = 0; i < n; i++) out[i * 4 + c] = grey[(c * n + i) * stride];
  return out;
}

export async function loadFolds(url: string, anisotropy: number): Promise<void> {
  const image = await new THREE.ImageLoader().loadAsync(url), canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE * 4;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const map = new THREE.DataTexture(packFolds(context.getImageData(0, 0, SIZE, SIZE * 4).data, 4), SIZE, SIZE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.anisotropy = Math.min(4, anisotropy); map.needsUpdate = true;
  foldMap.value.dispose(); foldMap.value = map;
}

/**
 * `foldedCloth(normal, seen, p, n, part, bend, facing)`: the normal of the cloth as the camera sees it, with its folds. seen: its
 * place before the camera; p, n: place and normal in the modelled pose (metres, arms out along x); part 0 shirt, 1 trousers; bend: how far the knee or the hips are bent (0..1).
 */
export const FOLDS_GLSL = /* glsl */`
uniform sampler2D foldMap;
/** How much light the folds leave on the cloth here: least on their steep sides, where the next fold is in the way. */
float foldLight = 1.;
vec3 foldedCloth(vec3 normal, vec3 seen, vec3 p, vec3 n, int part, float bend, float facing) {
  const float TURN = .15915494;
  float side = p.x < 0. ? -1. : 1., ax = abs(p.x), squeezed, twisted, times = 1.;
  vec2 at; // round the limb (in turns) and along it (in half metres)
  if (part == 1) {
    vec2 c = vec2(ax - .098, p.z + mix(.086, .012, smoothstep(.36, .70, p.y)));
    at = vec2(atan(c.y, c.x) * TURN, p.y * 2.);
    float knee = 1. - smoothstep(.06, .17, abs(p.y - .49)), shoe = 1. - smoothstep(.15, .30, p.y), hip = smoothstep(.70, .84, p.y) * (1. - smoothstep(.95, 1.02, p.y));
    squeezed = .16 + .95 * shoe + knee * (.30 + 1.1 * bend) * (.55 - .45 * n.z) + .5 * hip * bend;
    twisted = .34 + .75 * hip * (1. - smoothstep(.02, .15, ax)) + .25 * bend * (1. - shoe);
  } else if (ax > .2) {
    at = vec2(atan(p.y - 1.43, p.z + .03) * TURN, ax * 2.);
    squeezed = .26 + .30 * smoothstep(.27, .40, ax); twisted = .30;
  } else {
    times = 2.; // two pictures round the chest
    at = vec2(atan(p.x, p.z + .02) * TURN * times, p.y * 2.); side = 1.;
    // It hangs over the trousers: folds across it only where he bends, long ones down it below the ribs.
    float low = 1. - smoothstep(1.03, 1.19, p.y), arm = smoothstep(.09, .19, ax) * smoothstep(1.16, 1.34, p.y);
    squeezed = .10 + (.14 + .85 * bend) * low; twisted = .34 + .50 * arm + .30 * low + .25 * bend;
  }
  vec2 dx = dFdx(at), dy = dFdy(at);
  dx.x -= times * floor(dx.x / times + .5); dy.x -= times * floor(dy.x / times + .5); // across the line where the turns begin again
  vec4 f = (textureGrad(foldMap, vec2(at.x * side, at.y), dx * vec2(side, 1.), dy * vec2(side, 1.)) * 255. - 128.) * ${(STEEPEST * DEPTH / 127).toFixed(5)};
  vec2 slope = f.xy * squeezed + f.zw * twisted;
  slope.x *= side;
  foldLight = mix(1., .82, 1. - exp(-1.6 * dot(slope, slope)));
  // From slopes round and along the limb to a slope on the screen, and from there to a normal.
  vec2 rise = .5 * vec2(dot(slope, dx), dot(slope, dy));
  vec3 px = dFdx(seen), py = dFdy(seen), a = cross(py, normal), b = cross(normal, px);
  float det = dot(px, a) * facing;
  if (abs(det) < 1e-12) return normal;
  vec3 grad = (rise.x * a + rise.y * b) * facing / det;
  return normalize(normal - grad / (1. + .22 * dot(grad, grad)));
}
`;

/** Folds for clothes that are neither painted nor moved by the wind: the umpires'. Keeps what the material's shader already does. */
export function foldStill(material: THREE.Material, part: 0 | 1) {
  const before = material.onBeforeCompile, own = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : undefined;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.foldMap = foldMap;
    shader.vertexShader = 'varying vec3 foldP, foldN;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfoldP = position; foldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 foldP, foldN;\n' + FOLDS_GLSL)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, foldedCloth(normal, -vViewPosition, foldP, foldN, ${part}, .15, faceDirection), .5)); // plain dark cloth: at full depth it looked like silk`);
  };
  material.customProgramCacheKey = () => (own ? own.call(material) : String(before)) + '-folds' + part;
  material.needsUpdate = true;
}
