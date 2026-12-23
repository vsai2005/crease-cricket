import * as THREE from 'three';

/**
 * Batting gloves and pads up close: padded rolls with grooves sewn between them, thread, the grain of leather, a band in the colour of
 * the side and tan palms. Drawn from the place on the body in the pose it was modelled in (metres, arms out along x, back of the hand
 * up), so no pictures are needed and the same lines fit every way of drawing a player.
 *
 * `hideLook(p, n, pixel)`: p, n as above; pixel: how much of the body one pixel covers (m). Leaves the slope of the surface in
 * `hideSlope`, what it does to the dye in `hideDye`, and how much of the side's colour shows in `hideBand`.
 */
export const HIDE_GLSL = /* glsl */`
vec3 hideSlope, hideDye; float hideBand;
/** A groove pressed into the padding at distance d along an axis; returns how deep in it we are (0..1). */
float hideGroove(float d, float wide, vec3 axis, float deep, float seen) {
  float e = exp(-d * d / (wide * wide)) * seen;
  hideSlope += axis * (2. * d / (wide * wide) * e * deep);
  return e;
}
/** A row of thread along s, at distance d from it. */
void hideThread(float d, float s, float seen) {
  float on = (1. - smoothstep(.0004, .0011, abs(d))) * smoothstep(.22, .34, abs(fract(s * 210.) - .5) * 2.) * seen;
  hideDye *= 1. + .55 * on;
}
void hideLook(vec3 p, vec3 n, float pixel) {
  hideSlope = vec3(0.); hideDye = vec3(1.); hideBand = 0.;
  float ax = abs(p.x), side = p.x < 0. ? -1. : 1.;
  vec3 X = vec3(side, 0., 0.);
  float close_ = 1. - smoothstep(.0009, .0024, pixel), near_ = 1. - smoothstep(.0022, .0060, pixel);
  if (ax > .62) {
    float back = smoothstep(-.10, .25, n.y), deep = 0.;
    float little = 1. - smoothstep(-.079, -.069, p.z), thumb = smoothstep(.006, .014, p.z) * (1. - smoothstep(.835, .845, ax));
    float along = ax + .024 * little;
    if (ax < .742) {
      // The cuff: ribbed elastic between its bands.
      float rib = sin(ax * 1570.) * smoothstep(.694, .700, ax) * (1. - smoothstep(.732, .738, ax)) * close_;
      hideSlope += X * .30 * cos(ax * 1570.) * smoothstep(.694, .700, ax) * (1. - smoothstep(.732, .738, ax)) * close_; hideDye *= 1. + .05 * rib;
      hideBand = smoothstep(.6455, .6475, ax) * (1. - smoothstep(.6625, .6645, ax));
    } else if (thumb > .5) {
      float t = ax + .55 * p.z;
      for (int i = 0; i < 2; i++) deep = max(deep, hideGroove(t - (i == 0 ? .792 : .822), .0022, (X + vec3(0., 0., .55)) * back, .0016, near_ * back));
    } else {
      // Three rolls to a finger, and rolls along the back of the hand that lead to them.
      float finger = smoothstep(.800, .806, along), hand = (1. - finger) * smoothstep(.748, .756, ax);
      for (int i = 0; i < 3; i++) deep = max(deep, hideGroove(along - (.812 + .029 * float(i)), .0023, X * back, .0018, near_ * back * step(.795, along)));
      for (int i = 0; i < 3; i++) deep = max(deep, hideGroove(p.z + .018 + .026 * float(i), .0024, vec3(0., 0., 1.) * back, .0017, near_ * back * hand));
      hideBand = back * smoothstep(.8125, .8145, along) * (1. - smoothstep(.8385, .8405, along));
      float seam = min(abs(along - .7955), abs(abs(along - .841) - .0045));
      hideThread(seam, p.z, close_ * back * step(.79, along));
    }
    hideDye *= 1. - .55 * deep;
    // The palm: thin tan leather, darker where it holds the bat.
    float palm = (1. - smoothstep(-.45, -.05, n.y)) * smoothstep(.742, .752, ax);
    hideDye = mix(hideDye, vec3(.70, .52, .33) * (1. - .18 * smoothstep(.78, .84, ax)), palm);
  } else {
    // Pads: seams across at the ankle and above and below the knee, sewn twice, and a hem round the top.
    float front = smoothstep(-.15, .25, n.z), deep = 0.;
    vec3 Y = vec3(0., 1., 0.);
    for (int i = 0; i < 3; i++) {
      float d = p.y - (i == 0 ? .186 : i == 1 ? .431 : .553);
      deep = max(deep, hideGroove(d, .0028, Y, .0020, near_ * front));
      hideThread(abs(d) - .0062, ax, close_ * front);
    }
    float hem = ax < .115 ? .672 : .664;
    hideThread(p.y - hem + .004, ax, close_ * front);
    hideDye *= 1. - .5 * deep;
    // Each knee roll has a welt along its middle.
    for (int i = 0; i < 3; i++) hideDye *= 1. - .20 * exp(-pow((p.y - (.457 + .0365 * float(i))) / .0012, 2.)) * close_ * front;
  }
  // Leather: soft bumps a millimetre and a half across, never in rows.
  vec2 g = (ax > .62 ? p.xz : p.xy) * 2050.;
  g += 1.4 * sin(g.yx * .37 + 1.3);
  float seen = 1. - smoothstep(.0005, .0013, pixel);
  vec2 grain = vec2(cos(g.x) * sin(g.y), sin(g.x) * cos(g.y)) * .10 * seen;
  hideSlope += ax > .62 ? vec3(grain.x, 0., grain.y) : vec3(grain.x, grain.y, 0.);
  hideDye *= 1. + .035 * sin(g.x) * sin(g.y) * seen;
}
/** The normal of a surface that rises by \`slope\` (per metre of the modelled pose) as the camera sees it. */
vec3 hideNormal(vec3 normal, vec3 seen, vec3 p, float facing) {
  vec2 rise = vec2(dot(hideSlope, dFdx(p)), dot(hideSlope, dFdy(p)));
  vec3 px = dFdx(seen), py = dFdy(seen), a = cross(py, normal), b = cross(normal, px);
  float det = dot(px, a) * facing;
  if (abs(det) < 1e-12) return normal;
  vec3 grad = (rise.x * a + rise.y * b) * facing / det;
  return normalize(normal - grad / (1. + .3 * dot(grad, grad)));
}
`;

/** Leather and thread for the gloves and pads of a fully drawn batter. `band` is the colour of his side (shared, set with the kit). */
export function sewn(material: THREE.MeshStandardMaterial, band: { value: THREE.Color }) {
  material.customProgramCacheKey = () => 'sewn-hide';
  material.onBeforeCompile = shader => {
    shader.uniforms.hideSide = band;
    shader.vertexShader = 'varying vec3 hideP, hideN;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nhideP = position; hideN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 hideP, hideN; uniform vec3 hideSide;\n' + HIDE_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        hideLook(hideP, normalize(hideN), .7 * length(fwidth(hideP)));
        diffuseColor.rgb = mix(diffuseColor.rgb, hideSide * vColor.g, hideBand) * hideDye;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = hideNormal(normal, -vViewPosition, hideP, faceDirection);');
  };
  material.needsUpdate = true;
}

/**
 * Shade in the hollows of a mesh, written into its colours: where the surface bends in on itself less light gets in. `groups`: the
 * parts to shade. Done once, on the model all players of a kind share.
 */
export function shadeHollows(geometry: THREE.BufferGeometry, groups: readonly { start: number; count: number }[], strength: number): void {
  const at = geometry.attributes.position, n = geometry.attributes.normal, index = geometry.index!, colour = geometry.attributes.color;
  if (!colour || !n) return;
  // Vertices in one place count as one, or every seam of the texture would end the surface.
  const place = new Map<string, number>(), own = new Map<number, number>(), sum: number[] = [], count: number[] = [], normals: THREE.Vector3[] = [], points: THREE.Vector3[] = [];
  const id = (i: number) => {
    let w = own.get(i);
    if (w === undefined) {
      const key = `${Math.round(at.getX(i) * 2e4)},${Math.round(at.getY(i) * 2e4)},${Math.round(at.getZ(i) * 2e4)}`;
      w = place.get(key);
      if (w === undefined) { place.set(key, w = sum.length); sum.push(0); count.push(0); normals.push(new THREE.Vector3()); points.push(new THREE.Vector3().fromBufferAttribute(at, i)); }
      normals[w].x += n.getX(i); normals[w].y += n.getY(i); normals[w].z += n.getZ(i);
      own.set(i, w);
    }
    return w;
  };
  const edges: [number, number][] = [];
  for (const { start, count: long } of groups) for (let t = start; t < start + long; t += 3) { const [a, b, c] = [0, 1, 2].map(k => id(index.getX(t + k))); edges.push([a, b], [b, c], [c, a]); }
  for (const v of normals) v.normalize();
  const way = new THREE.Vector3();
  for (const [a, b] of edges) {
    if (a === b) continue;
    way.subVectors(points[b], points[a]).normalize();
    sum[a] += normals[a].dot(way); count[a]++; sum[b] -= normals[b].dot(way); count[b]++;
  }
  for (const [i, w] of own) {
    const hollow = Math.min(1, Math.max(0, sum[w] / Math.max(1, count[w]) * 2.2)), k = 1 - strength * hollow;
    colour.setXYZ(i, colour.getX(i) * k, colour.getY(i) * k, colour.getZ(i) * k);
  }
  colour.needsUpdate = true;
}
