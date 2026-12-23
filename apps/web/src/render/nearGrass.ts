/**
 * Standing grass in front of the camera. The turf is a flat picture; near a low camera real blades stand up from it, cover
 * the soles of the boots and give the ground a surface.
 *
 * A blade has no colour of its own. Each of its pixels takes the colour the turf has behind it, seen along the same line, from
 * the turf's own shader (mowing, wear, paint, shade of the roof and all), a little darker at the root and lighter at the tip.
 * So blades can neither stand out as dark specks (the tufts by the rope once did) nor drift away from the turf when that changes.
 *
 * One draw call, after the players: a blade hides a boot behind it, but leaves no mark in the depth picture. Shadows pressed onto
 * the turf therefore fall on the blades too, and Ultra's ambient occlusion does not take each one for a dent and blacken it.
 */
import * as THREE from 'three';

/** Mown outfield; the square round the pitch is cut to half of this. Metres. */
export const BLADE = .034;
/** A blade lower than this on the screen is not worth drawing. Pixels. */
const LEAST = 2.6;
const TUFT = 4;
/** Finest grid, metres. Every coarser one doubles the step. */
export const FINEST = .022;
const LEVELS = 5;

/** How far blades can be seen (m) through this lens, in a picture this many pixels high. */
export const sightFor = (fov: number, height: number) => Math.min(BLADE * height / (2 * LEAST * Math.tan(THREE.MathUtils.degToRad(fov / 2))), 24);

const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const all = new THREE.Matrix4(), ahead = new THREE.Vector3(), corner = new THREE.Vector3();

/**
 * Which tufts stand in the picture: written to `out` as cell x, cell z, grid, height (0..1000); returns how many.
 *
 * The step of the grid grows with the distance, so that tufts are about equally far apart on the screen, as close as `out` has
 * room for. Each grid is fixed to the ground. Where one gives way to the next its tufts sink in while the others rise, so
 * nothing jumps when the camera moves.
 */
export function tufts(camera: THREE.PerspectiveCamera, height: number, out: Int16Array, thin = 1): number {
  const eye = camera.position, room = out.length / 4, tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), far = sightFor(camera.fov, height);
  if (eye.y <= .05 || eye.y >= far) return 0;
  camera.updateMatrixWorld();
  const e = all.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  camera.getWorldDirection(ahead);
  const steep = Math.asin(THREE.MathUtils.clamp(-ahead.y, -1, 1)) + Math.atan(tan);
  if (steep <= .02) return 0; // the picture's bottom edge is above the ground
  const near = Math.max(.6, eye.y / Math.sin(Math.min(steep, Math.PI / 2)));
  if (near >= far) return 0;
  // Tufts in a wedge whose step is `share` of the distance: the width of the picture at 1 m, over the share squared, for each
  // time the distance grows e-fold. The rest is lost at the seams of the grids.
  const share = Math.max(FINEST / far, Math.sqrt(2 * tan * camera.aspect * (Math.log(far / near) + .4) / (room * .62))) * thin;
  const flat = Math.hypot(ahead.x, ahead.z) || 1e-6, fx = ahead.x / flat, fz = ahead.z / flat;
  let n = 0;
  for (let level = 0; level < LEVELS; level++) {
    const step = FINEST * 2 ** level, from = level ? step / share * .81 : 0, to = level === LEVELS - 1 ? far : Math.min(far, 2 * step / share);
    if (to <= near || from >= far) continue;
    // The box round this grid's part of the wedge.
    const a = Math.sqrt(Math.max(0, Math.max(from, near) ** 2 - eye.y ** 2)) * .8, b = Math.sqrt(Math.max(0, to ** 2 - eye.y ** 2));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [d, side] of [[a, -1], [a, 1], [b, -1], [b, 1], [b, 0]] as const) {
      const w = side * Math.hypot(d, eye.y) * tan * camera.aspect * 1.15;
      corner.set(eye.x + fx * d - fz * w, 0, eye.z + fz * d + fx * w);
      x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); z0 = Math.min(z0, corner.z); z1 = Math.max(z1, corner.z);
    }
    const last = level === LEVELS - 1, nearest = Math.max(from, near * .9) ** 2, furthest = to * to, high = eye.y * eye.y;
    for (let cz = Math.floor(Math.max(z0, -76) / step); cz <= Math.min(z1, 76) / step; cz++) {
      const z = (cz + .5) * step, dz = (z - eye.z) ** 2 + high;
      if (dz > furthest) continue;
      // The part of this row that is in the picture: each edge of the picture (a little outside it) cuts the row once.
      const X = e[8] * z + e[12], Y = e[9] * z + e[13], W = e[11] * z + e[15], reach = Math.sqrt(furthest - dz);
      let west = Math.max(x0, -74, eye.x - reach), east = Math.min(x1, 74, eye.x + reach);
      for (let k = 0; k < 5; k++) {
        const slope = k === 0 ? 1.04 * e[3] + e[0] : k === 1 ? 1.04 * e[3] - e[0] : k === 2 ? 1.16 * e[3] + e[1] : k === 3 ? 1.02 * e[3] - e[1] : e[3];
        const rest = k === 0 ? 1.04 * W + X : k === 1 ? 1.04 * W - X : k === 2 ? 1.16 * W + Y : k === 3 ? 1.02 * W - Y : W - .1;
        if (slope > 1e-9) west = Math.max(west, -rest / slope); else if (slope < -1e-9) east = Math.min(east, -rest / slope); else if (rest < 0) east = -Infinity;
      }
      const pitch = Math.abs(z) < 11.6;
      for (let cx = Math.ceil(west / step - .5), end = east / step - .5; cx <= end; cx++) {
        const x = (cx + .5) * step, dd = (x - eye.x) * (x - eye.x) + dz;
        if (dd < nearest || dd > furthest || (pitch && x > -1.6 && x < 1.6)) continue;
        const d = Math.sqrt(dd), wide = share * d / step; // 1: this grid is just right here, 2: the next one is
        let tall = 1;
        if (level && wide < 1) tall = ease(.81, 1, wide);
        if (!last && wide > 1.62) tall *= 1 - ease(1.62, 2, wide);
        if (d > far * .6) tall *= 1 - ease(.6, 1, d / far);
        if (tall < .03) continue;
        if (n >= room) return thin > 6 ? n : tufts(camera, height, out, thin * 1.12); // full before the far end: again, a little further apart
        const at = n++ * 4;
        out[at] = cx; out[at + 1] = cz; out[at + 2] = level; out[at + 3] = tall * 1000;
      }
    }
  }
  return n;
}

const GROW = /* glsl */`
  vec4 grassDice(vec2 p) { // four numbers 0..1 from a place, without sin(): phones differ in that
    vec4 q = fract(vec4(p.xyx, p.y) * vec4(.1031, .1030, .0973, .1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }`;

export class NearGrass {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private readonly uniforms = {
    grassSize: { value: new THREE.Vector3() }, // height, width of a pixel at 1 m, how far
    grassMap: { value: new THREE.Vector4() }, // picture of the turf: u = x * a + b, v = z * c + d
  };
  private readonly cells: THREE.InstancedBufferAttribute;
  private readonly seen = new THREE.Matrix4();
  private tall = 0;
  private source?: THREE.Material;
  private version = -1;

  /** `most`: how many tufts may be drawn at once. */
  constructor(private readonly turf: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, most = 9000) {
    const g = new THREE.InstancedBufferGeometry(), at: number[] = [], up: number[] = [];
    for (let b = 0; b < TUFT; b++) { at.push(-1, 0, b, 1, 0, b, 0, 1, b); up.push(0, 1, 0, 0, 1, 0, 0, 1, 0); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
    g.setAttribute('grassCell', this.cells = new THREE.InstancedBufferAttribute(new Int16Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute);
    g.instanceCount = 0;
    this.uniforms.grassMap.value.copy(flatMap(turf.geometry));
    this.mesh = new THREE.Mesh(g, turf.material);
    this.mesh.name = 'NearGrass';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  /** Before each picture. */
  aim(camera: THREE.PerspectiveCamera, height: number, on: boolean) {
    const g = this.mesh.geometry;
    camera.updateMatrixWorld();
    if (on && (this.tall !== height || !this.seen.equals(all.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)))) {
      this.seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.tall = height;
      g.instanceCount = tufts(camera, height, this.cells.array as Int16Array);
      this.cells.clearUpdateRanges(); this.cells.addUpdateRange(0, g.instanceCount * 4); this.cells.needsUpdate = true;
    }
    this.mesh.visible = on && g.instanceCount > 0;
    if (!this.mesh.visible) return;
    this.dress();
    this.uniforms.grassSize.value.set(BLADE, 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height, sightFor(camera.fov, height));
  }

  /** The blades wear the turf's own material: a copy whose corners stand up. Made again when the turf changes its own. */
  dress() {
    const own = this.turf.material;
    if (this.source === own && this.version === own.version) return;
    this.source = own; this.version = own.version;
    if (this.mesh.material !== own) this.mesh.material.dispose();
    const blades = own.clone();
    blades.name = 'NearGrass'; blades.side = THREE.DoubleSide; blades.vertexColors = false; blades.depthWrite = false;
    blades.onBeforeCompile = (shader, renderer) => {
      own.onBeforeCompile(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 grassCell; uniform vec3 grassSize; uniform vec4 grassMap; varying vec3 vBlade;${GROW}`)
        .replace('#include <uv_vertex>', `
          vec3 grassPoint, grassGround;
          {
            float gap = ${FINEST} * exp2(grassCell.z);
            vec2 cell = grassCell.xy;
            vec4 dice = grassDice(cell + 57.3 * position.z + 311. * grassCell.z), more = grassDice(cell.yx + 31.7 * position.z);
            vec2 root = (cell + dice.xy) * gap;
            vec3 sight = cameraPosition - vec3(root.x, 0., root.y);
            float away = length(sight);
            // Not on the pitch, and half as high on the square.
            float strip = max(abs(root.x) - 1.62 - .16 * dice.w, abs(root.y) - 11.7), square = max(abs(root.x) - 13.6, abs(root.y) - 11.6);
            float tall = grassSize.x * grassCell.w * .001 * (.55 + .75 * dice.z) * smoothstep(0., .12, strip) * mix(.5, 1., smoothstep(-.3, .3, square));
            float turn = 6.2832 * more.x, mown = sin((root.x + 76.5) * 1.12200) > 0. ? 1. : -1.; // the mower's passes lean to and fro
            vec2 lean = (vec2(cos(turn), sin(turn)) * (.25 + .5 * more.y) + vec2(0., .35 * mown)) * tall;
            vec2 flank = normalize(vec2(sight.z, -sight.x)) * position.x * max(.05 * gap + .0011, .62 * grassSize.y * away) * step(.002, tall);
            float up = position.y;
            grassPoint = vec3(root.x + lean.x * up + flank.x, tall * up, root.y + lean.y * up + flank.y);
            // Where the line of sight through this point meets the turf.
            grassGround = cameraPosition + (grassPoint - cameraPosition) * (cameraPosition.y / max(cameraPosition.y - grassPoint.y, .05));
            vBlade = vec3(up, more.z, 1. - .6 * smoothstep(.25, .9, away / grassSize.z));
          }
          vec2 grassUv = grassGround.xz * grassMap.xz + grassMap.yw;
          #define uv grassUv
          #include <uv_vertex>
          #undef uv`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = grassPoint;')
        .replace('#include <project_vertex>', 'turfWorld = grassGround;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          // A triangle has a third of its height as its middle: root and tip are chosen so that a whole blade is as bright as the turf.
          diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.74, .77, .76), vec3(1.54, 1.48, 1.28), vBlade.x) * (.92 + .16 * vBlade.y), vBlade.z);`);
    };
    blades.customProgramCacheKey = () => 'blades-' + own.customProgramCacheKey();
    this.mesh.material = blades;
  }

  dispose() { this.mesh.geometry.dispose(); if (this.mesh.material !== this.turf.material) this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

/** The turf's picture lies flat on it: the straight line from metres to picture, read off its corners. */
export function flatMap(geometry: THREE.BufferGeometry): THREE.Vector4 {
  const { position: p, uv } = geometry.attributes;
  let west = 0, east = 0, north = 0, south = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) < p.getX(west)) west = i; if (p.getX(i) > p.getX(east)) east = i;
    if (p.getZ(i) < p.getZ(north)) north = i; if (p.getZ(i) > p.getZ(south)) south = i;
  }
  const a = (uv.getX(east) - uv.getX(west)) / (p.getX(east) - p.getX(west)), c = (uv.getY(south) - uv.getY(north)) / (p.getZ(south) - p.getZ(north));
  return new THREE.Vector4(a, uv.getX(east) - a * p.getX(east), c, uv.getY(south) - c * p.getZ(south));
}
