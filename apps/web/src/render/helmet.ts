import { Box3, BufferAttribute, MathUtils, SkinnedMesh, Vector3, type BufferGeometry, type InterleavedBufferAttribute, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { NECK_LIFT } from './kitFit';
import { HIDE_GLSL } from './padding';
import { CELLS, KIT_GLSL, MARKS, type KitPaint } from './teamKit';

/**
 * The batter's helmet. It was modelled as an egg, six centimetres of nothing over the skull, with an open hole at the top and little boxes
 * stuck on for air vents. Here the crown closes in a round dome at the height a padded shell has, the hole is shut, a neck guard hangs from
 * the back rim as batters wear them now, and everything on the surface (vents, the raised band over the top, crest, maker's name) is
 * painted by its place on the head, so it is as sharp as the screen and wears the colours of the side.
 */
type Values = BufferAttribute | InterleavedBufferAttribute;
type Shell = SkinnedMesh<BufferGeometry, Material>;

/** Where the dome begins, how high it was, and the height it gets, in the pose the body was modelled in (m). The skull ends at 1.726. */
const BROW = 1.684, WAS = 1.778;
export const CROWN = 1.763;
/** The middle of the helmet from front to back, and how full the dome is (2: an ellipse). */
const MIDDLE = -.004, FULL = 2.28;
const place = (p: Values, i: number) => `${Math.round(p.getX(i) * 20000)},${Math.round(p.getY(i) * 20000)},${Math.round(p.getZ(i) * 20000)}`;

/** The pieces a mesh is made of: triangles (their first index) that hang together. */
export function pieces(p: Values, index: ArrayLike<number>): number[][] {
  const ids = new Map<string, number>(), id = Array.from({ length: p.count }, (_, i) => { const k = place(p, i); let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); return v; }), up = Array.from({ length: ids.size }, (_, i) => i);
  const top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < index.length; t += 3) { const a = top(id[index[t]]); up[top(id[index[t + 1]])] = a; up[top(id[index[t + 2]])] = top(a); }
  const out = new Map<number, number[]>();
  for (let t = 0; t < index.length; t += 3) { const k = top(id[index[t]]), l = out.get(k); if (l) l.push(t); else out.set(k, [t]); }
  return [...out.values()].sort((a, b) => b.length - a.length);
}

/** `wear`: what it belongs to (KIND), and where it is along it. */
interface Corner { at: Vector3; facing: Vector3; shade: number; like: number; along?: number; kind?: number }
const KIND = { shell: 0, guard: 1, welt: 2 } as const;
/** `mesh` with these corners and triangles at its end. Each corner hangs on the bones of an old one (`like`). */
function sewOn(mesh: Shell, corners: readonly Corner[], triangles: readonly number[]) {
  const g = mesh.geometry, first = g.attributes.position.count, old = g.index!;
  for (const name of Object.keys(g.attributes)) {
    const list = g.attributes[name] as Values, { itemSize, normalized } = list, Kind = list.array.constructor as new (n: number) => Float32Array;
    const out = new BufferAttribute(new Kind((first + corners.length) * itemSize), itemSize, normalized);
    for (let i = 0; i < first; i++) for (let c = 0; c < itemSize; c++) out.setComponent(i, c, list.getComponent(i, c));
    corners.forEach((v, i) => { for (let c = 0; c < itemSize; c++) out.setComponent(first + i, c, name === 'position' ? v.at.getComponent(c) : name === 'normal' ? v.facing.getComponent(c) : name === 'color' ? (c < 3 ? v.shade : 1) : list.getComponent(v.like, c)); });
    g.setAttribute(name, out);
  }
  const wear = new BufferAttribute(new Float32Array((first + corners.length) * 2), 2);
  corners.forEach((v, i) => wear.setXY(first + i, v.along ?? 0, v.kind ?? KIND.shell));
  g.setAttribute('uv', wear);
  const all = new Uint32Array(old.count + triangles.length);
  for (let i = 0; i < old.count; i++) all[i] = old.getX(i);
  triangles.forEach((v, i) => { all[old.count + i] = v < 0 ? -v - 1 : first + v; }); // below zero: a corner that was there before
  g.setIndex(new BufferAttribute(first + corners.length > 65535 ? all : new Uint16Array(all), 1));
  return first;
}

/** Flat steel arms, two a side, from the last upright of the grille back onto the shell, each with its screw. */
const ARMS = [{ y: 1.6165, front: .068, back: .020, x: .1018 }, { y: 1.5705, front: .064, back: -.004, x: .0985 }] as const;
function arms(cage: Shell) {
  const corners: Corner[] = [], triangles: number[] = [], p = cage.geometry.attributes.position as Values;
  for (const side of [-1, 1]) for (const { y, front, back, x } of ARMS) {
    let like = 0; for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - side * x) + Math.abs(p.getY(i) - y) + Math.abs(p.getZ(i) - front) < Math.abs(p.getX(like) - side * x) + Math.abs(p.getY(like) - y) + Math.abs(p.getZ(like) - front)) like = i;
    const box = (zs: readonly [number, number], half: number, out: number, deep: number) => {
      const first = corners.length;
      for (const z of zs) for (const [dy, dx] of [[-half, 0], [-half * .8, deep], [half * .8, deep], [half, 0]]) corners.push({ at: new Vector3(side * (x + out + dx), y + dy, z), facing: new Vector3(side * (dx ? 1 : .35), dy / half * (dx ? .5 : 1), 0).normalize(), shade: 1, like });
      for (let k = 0; k < 3; k++) { const u = first + k, v = first + 4 + k; triangles.push(...(side > 0 ? [u, u + 1, v, v, u + 1, v + 1] : [u, v, u + 1, v, v + 1, u + 1])); }
      triangles.push(...(side > 0 ? [first, first + 3, first + 1, first + 1, first + 3, first + 2, first + 4, first + 5, first + 7, first + 5, first + 6, first + 7] : [first, first + 1, first + 3, first + 1, first + 2, first + 3, first + 4, first + 7, first + 5, first + 5, first + 7, first + 6]));
    };
    box([back, front], .0042, 0, .0022);
    // The screw: a low eight-sided head.
    const at = corners.length, z = back + .007; corners.push({ at: new Vector3(side * (x + .0046), y, z), facing: new Vector3(side, 0, 0), shade: .8, like });
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; corners.push({ at: new Vector3(side * (x + .0022), y + Math.sin(t) * .0046, z + Math.cos(t) * .0046), facing: new Vector3(side * .5, Math.sin(t), Math.cos(t)).normalize(), shade: .55, like }); }
    for (let k = 0; k < 8; k++) { const u = at + 1 + k, v = at + 1 + (k + 1) % 8; triangles.push(...(side > 0 ? [at, v, u] : [at, u, v])); }
  }
  sewOn(cage, corners, triangles);
}

/** Reshapes the helmet of a figure whose parts are still separate meshes. Returns how many triangles were added (0: another make of helmet). */
export function matchHelmet(root: Object3D): number {
  let shell: Shell | undefined, straps: Shell | undefined, cage: Shell | undefined;
  root.traverse(o => { if (!(o instanceof SkinnedMesh) || Array.isArray(o.material)) return; if (/_Helmet$/.test(o.material.name)) shell = o as Shell; else if (/_PadStraps$/.test(o.material.name)) straps = o as Shell; else if (/_HelmetGrille$/.test(o.material.name)) cage = o as Shell; });
  if (!shell?.geometry.index || !shell.geometry.attributes.color || shell.userData.fitted) return 0;
  shell.userData.fitted = true;
  const g = shell.geometry, p = g.attributes.position as Values, n = g.attributes.normal as Values, index = Array.from(g.index!.array), dome = pieces(p, index)[0], corners = new Set(dome.flatMap(t => [index[t], index[t + 1], index[t + 2]]));

  // How far out the shell is at the brow, all the way round.
  const ring: { turn: number; r: number }[] = [], a = new Vector3(), b = new Vector3();
  for (const t of dome) for (let k = 0; k < 3; k++) { a.fromBufferAttribute(p, index[t + k]); b.fromBufferAttribute(p, index[t + (k + 1) % 3]); const d = a.y - BROW, e = b.y - BROW; if (d * e >= 0) continue; a.lerp(b, d / (d - e)); ring.push({ turn: Math.atan2(a.x, a.z - MIDDLE), r: Math.hypot(a.x, a.z - MIDDLE) }); }
  if (ring.length < 20) return 0;
  ring.sort((u, v) => u.turn - v.turn);
  // As one even curve, the same on both sides: every corner stands for the stretch of the way round that it covers.
  const waves = [0, 1, 2, 3, 4].map(k => ring.reduce((sum, q, i) => sum + q.r * Math.cos(k * q.turn) * MathUtils.euclideanModulo(ring[(i + 1) % ring.length].turn - ring[(i - 1 + ring.length) % ring.length].turn, 2 * Math.PI) / 2, 0) / (k ? Math.PI : 2 * Math.PI));
  const out = (turn: number) => waves.reduce((sum, w, k) => sum + w * Math.cos(k * turn), 0), bend = (turn: number) => waves.reduce((sum, w, k) => sum - k * w * Math.sin(k * turn), 0);
  const looks = new Map<number, Vector3>();
  for (const i of corners) {
    const y = p.getY(i); if (y <= BROW - .022) continue;
    const x = p.getX(i), z = p.getZ(i) - MIDDLE, r = Math.hypot(x, z), turn = Math.atan2(x, z), wide = out(turn);
    if (y <= BROW) { a.set(Math.sin(turn) - Math.cos(turn) * bend(turn) / wide, .06, Math.cos(turn) + Math.sin(turn) * bend(turn) / wide); looks.set(i, a.clone().normalize()); continue; }
    const up = Math.atan2((y - BROW) / (WAS - BROW), r / wide);
    const on = MathUtils.smoothstep(up, 0, .55), far = MathUtils.lerp(r, wide * Math.cos(up) ** (2 / FULL), on), high = MathUtils.lerp((y - BROW) * (CROWN - BROW) / (WAS - BROW), (CROWN - BROW) * Math.sin(up) ** (2 / FULL), on);
    p.setXYZ(i, Math.sin(turn) * far, BROW + high, MIDDLE + Math.cos(turn) * far);
    // Which way that curve faces here.
    const along = Math.max(1e-4, far / wide) ** (FULL - 1) / wide, over = Math.max(0, high / (CROWN - BROW)) ** (FULL - 1) / (CROWN - BROW), round = -along * bend(turn) / wide;
    looks.set(i, new Vector3(Math.sin(turn) * along + Math.cos(turn) * round, over, Math.cos(turn) * along - Math.sin(turn) * round).normalize());
  }

  // The shade that was painted round the old vents and badge.
  const shade = g.attributes.color as Values;
  for (const i of corners) if (p.getY(i) > 1.612) shade.setXYZ(i, 1, 1, 1);

  // The hole at the top: its edge, and a lid from its middle.
  const sides = new Map<string, { a: number; b: number; n: number }>();
  for (const t of dome) for (let k = 0; k < 3; k++) { const u = index[t + k], v = index[t + (k + 1) % 3], U = place(p, u), V = place(p, v); if (U === V) continue; const id = U < V ? `${U}|${V}` : `${V}|${U}`, e = sides.get(id); if (e) e.n++; else sides.set(id, { a: u, b: v, n: 1 }); }
  const lid = [...sides.values()].filter(e => e.n === 1 && p.getY(e.a) > CROWN - .012 && p.getY(e.b) > CROWN - .012).flatMap(e => [-e.b - 1, -e.a - 1, 0]);
  const top = [...corners].reduce((best, i) => p.getY(i) > p.getY(best) ? i : best);
  const added: Corner[] = [{ at: new Vector3(0, CROWN, MIDDLE), facing: new Vector3(0, 1, 0), shade: 1, like: top }], triangles: number[] = lid;

  // The neck guard: a padded strip that hangs from the back rim.
  const COLUMNS = 17, HALF = .92, back = [...corners].reduce((best, i) => p.getZ(i) < p.getZ(best) ? i : best);
  const strip = added.length;
  for (let k = 0; k < COLUMNS; k++) {
    const u = k / (COLUMNS - 1) * 2 - 1, turn = Math.PI + u * HALF, end = Math.abs(u), x = Math.sin(turn), z = Math.cos(turn);
    const high = 1.594 - .008 * end * end, low = 1.532 + .034 * end ** 3, rx = .0855, rz = .1045, thick = .0095 * (1 - .55 * end ** 6);
    // Outside from the top down, round the edge, and up again inside.
    for (const [t, d] of [[0, 1], [.38, 1.12], [.80, 1.05], [1, .5], [.80, 0], [0, 0]] as const) {
      const lean = -.006 * t, y = MathUtils.lerp(high, low, t);
      const at = new Vector3(x * (rx + lean + thick * d), y, MIDDLE + z * (rz + lean + thick * d));
      const facing = new Vector3(x / rx * (d - .45), t >= 1 ? -6 : (.38 - t) * 3 * d, z / rz * (d - .45)).normalize();
      added.push({ at, facing, shade: d > .4 ? 1 : .5, like: back, along: u, kind: KIND.guard });
    }
  }
  for (let k = 0; k + 1 < COLUMNS; k++) for (let r = 0; r < 5; r++) { const u = strip + k * 6 + r, v = u + 6; triangles.push(u, u + 1, v, v, u + 1, v + 1); }
  for (let r = 1; r < 5; r++) { const u = strip, v = strip + (COLUMNS - 1) * 6; triangles.push(u, u + r + 1, u + r, v, v + r, v + r + 1); }

  // The welt round the edge of the peak was one of the small black parts: it belongs to the shell. Vents and badge are painted.
  if (straps?.geometry.index && straps.geometry.attributes.color) {
    const s = straps.geometry, q = s.attributes.position as Values, list = Array.from(s.index!.array), keep: number[] = [];
    for (const part of pieces(q, list)) {
      const all = part.flatMap(t => [list[t], list[t + 1], list[t + 2]]), low = Math.min(...all.map(i => q.getY(i)));
      // Screws and ear caps floated before the shell's edge; the arms of the grille take their place.
      const size = new Box3().setFromPoints(all.map(i => new Vector3().fromBufferAttribute(q, i))).getSize(a);
      if (low < 1.57 || size.y > .06) { for (const i of all) keep.push(i); continue; }
      if (part.length < 200) continue;
      const own = new Map<number, number>(), m = s.attributes.normal as Values;
      for (const i of all) { let v = own.get(i); if (v === undefined) { own.set(i, v = added.length); added.push({ at: new Vector3().fromBufferAttribute(q, i), facing: new Vector3().fromBufferAttribute(m, i), shade: 1, like: back, kind: KIND.welt }); } triangles.push(v); }
    }
    const Kind = s.index!.array.constructor as new (from: number[]) => Uint32Array;
    s.setIndex(new BufferAttribute(new Kind(keep), 1));
  }
  sewOn(shell, added, triangles);
  if (cage?.geometry.index) arms(cage);

  const facing = g.attributes.normal as BufferAttribute;
  // Down to the brow; round the opening for the face the edge is rolled in, and keeps its own.
  const rolled = [...sides.values()].filter(e => e.n === 1 && p.getY(e.a) < CROWN - .02).map(e => new Vector3().fromBufferAttribute(p, e.a));
  for (const [i, way] of looks) {
    a.fromBufferAttribute(p, i); const edge = rolled.reduce((d, e) => Math.min(d, e.distanceTo(a)), 1), on = Math.max(MathUtils.smoothstep(a.y, BROW + .001, BROW + .012), MathUtils.smoothstep(a.y, BROW - .022, BROW - .006) * MathUtils.smoothstep(edge, .004, .012)); 
    a.set(n.getX(i), n.getY(i), n.getZ(i)).lerp(way, on).normalize(); facing.setXYZ(i, a.x, a.y, a.z);
  }
  shell.geometry.computeBoundingSphere();
  return triangles.length / 3;
}

/**
 * `helmetLook(p, wear, pixel)`: the dye of the helmet at a point of the head as it was modelled (`wear`: which part of it, set in
 * `matchHelmet`; `pixel`: how much of the head one pixel covers, m). Leaves the slope of the surface in `shellSlope` and how shiny it is
 * in `shellShine`. Uses the colours of the side (teamKit.ts).
 */
export const HELMET_GLSL = /* glsl */`
vec3 shellSlope; float shellShine;
float shellSlot(vec3 p, vec3 a, vec3 b) { vec3 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)); }
vec3 helmetLook(vec3 p, vec2 wear, float pixel) {
  shellSlope = vec3(0.); shellShine = 1.;
  p.y -= ${NECK_LIFT};
  vec3 q = vec3(abs(p.x), p.yz), dye = kitOn > .5 ? kitMain * .30 + kitSide * .35 : vec3(.0072, .0156, .0467);
  float side = p.x < 0. ? -1. : 1., fine = pixel * .8 + 1e-5, near_ = 1. - smoothstep(.0012, .0040, pixel);
  if (wear.y > 1.5) return dye * .75;
  if (wear.y > .5) {
    // The neck guard: foam in four blocks.
    float cut = abs(fract(wear.x * 2. + .5) - .5) * .5;
    shellShine = .25; return dye * .6 * (1. - .6 * exp(-cut * cut * 2400.) * near_);
  }
  // A raised band over the top, a hand wide at the brow and narrower behind.
  float dome = smoothstep(1.690, 1.704, p.y), edge = q.x - mix(.026, .037, smoothstep(-.10, .08, p.z));
  shellSlope += vec3(-side, 0., 0.) * .34 * exp(-edge * edge / 7e-6) * dome * near_;
  dye *= 1. - .22 * exp(-(edge - .0012) * (edge - .0012) / 3e-6) * dome * near_;
  // Air vents: slots with a rolled edge, three a side. Measured as directions from the middle of the head, so that they follow the dome.
  vec3 o = vec3(0., 1.65, -.004), from = q - o; float far = length(from); from /= far;
  float slot = far * min(min(shellSlot(from, normalize(vec3(.0445, 1.7195, .0800) - o), normalize(vec3(.0635, 1.7125, .0655) - o)), shellSlot(from, normalize(vec3(.0800, 1.7100, .0320) - o), normalize(vec3(.0865, 1.7080, .0030) - o))), shellSlot(from, normalize(vec3(.0850, 1.7080, -.0300) - o), normalize(vec3(.0725, 1.7100, -.0600) - o)));
  float open = 1. - smoothstep(.0030 - fine, .0030 + fine, slot), lip = exp(-pow((slot - .0044) / .0012, 2.));
  dye = mix(dye * (1. + .35 * lip * near_), vec3(.0035), open); shellShine *= 1. - open;
  // In the shade of the join with the peak.
  if (p.z > .035) dye *= mix(.55, 1., smoothstep(.000, .012, p.y - 1.6835));
  if (p.z > .04 && p.y > 1.688) {
    vec4 crest = kitCrest(vec2(p.x, p.y - 1.7125), fine);
    dye = mix(dye, crest.rgb, crest.a); shellShine *= 1. - .7 * crest.a;
  }
  // The maker's name on both sides and behind.
  vec3 maker = vec3(${MARKS.maker[0]}., ${CELLS - 1 - MARKS.maker[1]}., ${MARKS.maker[2]}.); vec2 size = vec2(.066, .022);
  float ink = p.z < -.085 ? kitStamp(vec2(-p.x * kitFlip, p.y - 1.655), vec3(-kitFlip, 0., 0.), vec3(0., 1., 0.), size, maker)
    : q.x > .06 ? kitStamp(vec2(-side * kitFlip * (p.z + .022), p.y - 1.655), vec3(0., 0., -side * kitFlip), vec3(0., 1., 0.), size, maker) : 0.;
  return mix(dye, vec3(.62), .92 * ink);
}
`;

/** The shell of a fully drawn batter's helmet (phones draw it in onePiece.ts). */
export function lacquer(material: MeshStandardMaterial, paint: KitPaint) {
  material.color.set('#ffffff'); // the paint is the shader's; the model's own shade stays
  material.customProgramCacheKey = () => 'match-helmet';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, paint.uniforms);
    shader.vertexShader = 'varying vec3 shellP; varying vec2 shellWear;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nshellP = position; shellWear = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 shellP; varying vec2 shellWear;\n' + KIT_GLSL + HIDE_GLSL + HELMET_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\nkitSteps(shellP); diffuseColor.rgb *= helmetLook(shellP, shellWear, .7 * length(fwidth(shellP)));')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nhideSlope = shellSlope; normal = hideNormal(normal, -vViewPosition, shellP, faceDirection);')
      // The slots and the foam behind do not shine.
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= shellShine; material.specularF90 *= shellShine;\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= shellShine;\n#endif');
  };
  material.needsUpdate = true;
}
