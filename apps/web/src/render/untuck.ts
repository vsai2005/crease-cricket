import { BufferAttribute, MathUtils, SkinnedMesh, Vector3, type BufferGeometry, type InterleavedBufferAttribute, type Material, type Object3D } from 'three';

/**
 * A shirt for limited-overs cricket hangs over the trousers, down to the hip pockets. The figures were modelled with theirs tucked in and
 * blousing over a wide waistband, like a bomber jacket: from every side the first thing that said "toy". Here the shirt gets a lower part
 * of its own, straight down from its widest line to a hem that stands a finger off the body; what is under it (waistband, tuck, top of the
 * trousers) is left out, so nothing comes through and nothing is drawn twice. Done once, on the figures as they are loaded.
 */

/** Where the shirt ends, in the pose the body was modelled in (m). */
export const HEM = .868;
/** Above this the shirt has the picture of its fabric (creases, weave); the new part has none, and it fades out over the first height. */
export const FABRIC = [1.100, 1.140] as const;
/** The plain cloth of that picture. */
export const WEAVE = 'vec3(.760, .768, .708)';
/** Heights of its rings, from just under the shirt's widest line to the hem; and how many corners each has. */
const RINGS = [1.096, 1.078, 1.058, 1.018, .978, .938, .902, HEM] as const, ROUND = 44;
/** The old shirt ends here, a finger's breadth under the new part. */
const CUT = RINGS[0] - .008;
/** How far the cloth stands off what is under it (m), at the top and at the hem. */
const OFF = [.0008, .0015, .003, .006, .009, .011, .012, .013] as const;
/** The middle of the body behind the seam of the shoulders (m). */
const SPINE_Z = -.024;
type Values = BufferAttribute | InterleavedBufferAttribute;

const cloth = (root: Object3D, name: RegExp) => { let found: SkinnedMesh<BufferGeometry, Material> | undefined; root.traverse(o => { if (!found && o instanceof SkinnedMesh && !Array.isArray(o.material) && name.test(o.material.name)) found = o as SkinnedMesh<BufferGeometry, Material>; }); return found; };

/** How far out the cloth lies in every direction at each of these heights (m): the outermost corner near it, filled in between. */
export function outline(parts: readonly Values[], heights: readonly number[], round = ROUND): number[][] {
  return heights.map(y => {
    const far = new Array<number>(round).fill(0);
    for (const p of parts) for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - y) > .021 || Math.abs(p.getX(i)) > .26) continue;
      const x = p.getX(i), z = p.getZ(i) - SPINE_Z, turn = Math.atan2(x, z) / (2 * Math.PI) * round, r = Math.hypot(x, z);
      for (const k of [Math.floor(turn), Math.ceil(turn)]) { const at = MathUtils.euclideanModulo(k, round); far[at] = Math.max(far[at], r); }
    }
    if (!far.some(r => r > 0)) return far;
    // Directions without a corner of their own: from their neighbours.
    const full = far.map((r, k) => { if (r > 0) return r; let a = 1, b = 1; while (!far[MathUtils.euclideanModulo(k - a, round)]) a++; while (!far[(k + b) % round]) b++; return (far[MathUtils.euclideanModulo(k - a, round)] * b + far[(k + b) % round] * a) / (a + b); });
    return full.map((r, k) => Math.max(r, (full[MathUtils.euclideanModulo(k - 1, round)] + 2 * r + full[(k + 1) % round]) / 4));
  });
}

/** The cut through a piece of cloth at one height: how far out it is in every direction, the way it faces there and its place on the fabric. */
export function section(p: Values, n: Values, uv: Values | undefined, index: ArrayLike<number>, y: number, round = ROUND): { r: number; facing: Vector3; u: number; v: number }[] {
  const out = Array.from({ length: round }, () => ({ r: 0, facing: new Vector3(), u: 0, v: 0 })), a = new Vector3(), b = new Vector3();
  const at = (i: number, j: number) => { const t = (y - p.getY(i)) / (p.getY(j) - p.getY(i)), mix = (list: Values, c: number) => MathUtils.lerp(list.getComponent(i, c), list.getComponent(j, c), t); return { x: mix(p, 0), z: mix(p, 2) - SPINE_Z, n: [mix(n, 0), mix(n, 1), mix(n, 2)] as const, u: uv ? mix(uv, 0) : 0, v: uv ? mix(uv, 1) : 0 }; };
  for (let t = 0; t < index.length; t += 3) {
    const cut = [0, 1, 2].flatMap(k => { const i = index[t + k], j = index[t + (k + 1) % 3]; return (p.getY(i) - y) * (p.getY(j) - y) < 0 ? [at(i, j)] : []; });
    if (cut.length !== 2 || cut.some(c => Math.abs(c.x) > .26)) continue;
    const [e, f] = cut, turn = (c: { x: number; z: number }) => Math.atan2(c.x, c.z) / (2 * Math.PI) * round;
    const from = turn(e); let to = turn(f); if (to - from > round / 2) to -= round; else if (from - to > round / 2) to += round;
    for (let k = Math.ceil(Math.min(from, to)); k <= Math.max(from, to); k++) {
      const s = Math.sin(k / round * 2 * Math.PI), c = Math.cos(k / round * 2 * Math.PI), dx = f.x - e.x, dz = f.z - e.z, cross = s * dz - c * dx; if (Math.abs(cross) < 1e-9) continue;
      const w = MathUtils.clamp((c * e.x - s * e.z) / cross, 0, 1), r = Math.hypot(e.x + dx * w, e.z + dz * w), place = out[MathUtils.euclideanModulo(k, round)]; if (r <= place.r) continue;
      place.r = r; place.facing.copy(a.set(...e.n)).lerp(b.set(...f.n), w).normalize(); place.u = MathUtils.lerp(e.u, f.u, w); place.v = MathUtils.lerp(e.v, f.v, w);
    }
  }
  return out;
}

/** `list` with room for `more` corners at its end, in the same kind of numbers. */
function longer(list: Values, more: number): BufferAttribute {
  const { itemSize, normalized, count } = list, Kind = list.array.constructor as new (n: number) => Float32Array, out = new BufferAttribute(new Kind((count + more) * itemSize), itemSize, normalized);
  for (let i = 0; i < count; i++) for (let c = 0; c < itemSize; c++) out.setComponent(i, c, list.getComponent(i, c));
  return out;
}

/** Cuts a piece of cloth off at a height: what lies below is left out, triangles across the line are shortened to it. The new edge goes in a
 * little, under the cloth that is sewn over it. Returns the corners of the triangles that are left. */
export function scissors(g: BufferGeometry, y: number, under = .0025): number[] {
  const index = g.index!, from = g.attributes.position as Values, high = (i: number) => from.getY(i) >= y, left: number[] = [], cuts = new Map<string, number>(), edge: { a: number; b: number; t: number }[] = [], first = from.count;
  const between = (a: number, b: number) => { const id = a < b ? `${a},${b}` : `${b},${a}`; let v = cuts.get(id); if (v === undefined) { cuts.set(id, v = first + edge.length); edge.push({ a, b, t: (y - from.getY(a)) / (from.getY(b) - from.getY(a)) }); } return v; };
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], n = t.filter(high).length;
    if (n === 3) left.push(...t); if (n === 0 || n === 3) continue;
    // Turned so that the odd one out comes first: it keeps the way round it had.
    const k = t.findIndex(v => high(v) === (n === 1)), [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]], ab = between(a, b), ac = between(a, c);
    if (n === 1) left.push(a, ab, ac); else left.push(ab, b, c, ab, c, ac);
  }
  for (const name of Object.keys(g.attributes)) {
    const list = longer(g.attributes[name] as Values, edge.length), bones = /^skin/.test(name);
    edge.forEach(({ a, b, t }, i) => { for (let c = 0; c < list.itemSize; c++) list.setComponent(first + i, c, bones ? list.getComponent(t < .5 ? a : b, c) : MathUtils.lerp(list.getComponent(a, c), list.getComponent(b, c), t)); });
    if (name === 'position') edge.forEach((_, i) => { const v = first + i, x = list.getX(v), z = list.getZ(v) - SPINE_Z, r = Math.hypot(x, z) || 1, k = (r - under) / r; list.setX(v, x * k); list.setZ(v, SPINE_Z + z * k); });
    g.setAttribute(name, list);
  }
  return left;
}

/** Gives the figure's shirt its lower part. Returns how many triangles it has (0: this figure's clothes are of another make). */
export function untuck(root: Object3D): number {
  const shirt = cloth(root, /_KitWhite$/), legs = cloth(root, /_Trousers$/), band = cloth(root, /_Collar$/);
  if (!shirt?.geometry.index || !legs?.geometry.index || shirt.userData.untucked) return 0;
  const worn = shirt.geometry.attributes.position as Values, under = legs.geometry.attributes.position as Values;
  const heights = [...RINGS], out = outline([worn, under], heights);
  if (out.some(ring => !ring.some(r => r > .05))) return 0;
  // It hangs: never narrower than the ring above it, but for a little; and always off what is under it.
  // The first two rings lie on the shirt itself, or its edge showed as a step across the belly.
  const cut = [0, 1].map(k => section(worn, shirt!.geometry.attributes.normal as Values, shirt!.geometry.attributes.uv as Values | undefined, shirt!.geometry.index!.array, RINGS[k]));
  cut.forEach((ring, k) => ring.forEach(({ r }, a) => { if (r > .05) out[k][a] = r; }));
  for (let k = 0; k < out.length; k++) for (let a = 0; a < ROUND; a++) out[k][a] = Math.max(out[k][a] + OFF[k], k > 2 ? out[k - 1][a] - .0025 : 0);
  const rings = RINGS.length + 1, more = rings * ROUND, first = worn.count, g = shirt.geometry;
  for (const name of Object.keys(g.attributes)) g.setAttribute(name, longer(g.attributes[name] as Values, more));
  const p = g.attributes.position as BufferAttribute, n = g.attributes.normal as BufferAttribute, uv = g.attributes.uv as BufferAttribute | undefined, si = g.attributes.skinIndex as BufferAttribute, sw = g.attributes.skinWeight as BufferAttribute;
  const joint = (from: SkinnedMesh, i: number) => shirt.skeleton.bones.findIndex(b => b.name === from.skeleton.bones[i].name);
  const spot = new Vector3(), other = new Vector3();
  /** The limbs that carry a point of the cloth: those of the corners of the figure's own clothes round it. */
  const carried = (at: Vector3) => {
    const near: { d: number; mesh: SkinnedMesh; i: number }[] = [];
    for (const mesh of [shirt, legs]) { const q = mesh.geometry.attributes.position as Values, count = mesh === shirt ? first : q.count; for (let i = 0; i < count; i++) { const dy = q.getY(i) - at.y; if (Math.abs(dy) > .06) continue; const d = other.fromBufferAttribute(q, i).distanceToSquared(at); if (d > .08 ** 2) continue; if (near.length < 6 || d < near[near.length - 1].d) { near.push({ d, mesh, i }); near.sort((a, b) => a.d - b.d); if (near.length > 6) near.pop(); } } }
    const share = new Map<number, number>();
    for (const { d, mesh, i } of near) { const w = 1 / (d + 1e-5), index = mesh.geometry.attributes.skinIndex as Values, weight = mesh.geometry.attributes.skinWeight as Values; for (let c = 0; c < 4; c++) { const own = weight.getComponent(i, c) * w; if (own > 0) { const b = joint(mesh, index.getComponent(i, c)); share.set(b, (share.get(b) ?? 0) + own); } } }
    const best = [...share].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0) || 1;
    return best.map(([b, w]) => [b, w / sum] as const);
  };
  // Which corner of the shirt itself lies nearest: its place on the fabric's picture.
  const fabric = Array.from({ length: ROUND }, (_, a) => { const turn = a / ROUND * 2 * Math.PI; spot.set(Math.sin(turn) * out[0][a], RINGS[0], SPINE_Z + Math.cos(turn) * out[0][a]); let best = 0, least = Infinity; for (let i = 0; i < first; i++) { const d = other.fromBufferAttribute(p, i).distanceToSquared(spot); if (d < least) { least = d; best = i; } } return best; });
  for (let k = 0; k < rings; k++) for (let a = 0; a < ROUND; a++) {
    // The last ring is the edge turned under, back to the trousers.
    const lip = k === rings - 1, ring = lip ? k - 1 : k, turn = a / ROUND * 2 * Math.PI, r = lip ? out[ring][a] - OFF[ring] - .002 : out[ring][a], y = RINGS[ring] + (lip ? .012 : 0), v = first + k * ROUND + a;
    p.setXYZ(v, Math.sin(turn) * r, y, SPINE_Z + Math.cos(turn) * r);
    const above = out[Math.max(0, ring - 1)][a], below = out[Math.min(RINGS.length - 1, ring + 1)][a], drop = RINGS[Math.max(0, ring - 1)] - RINGS[Math.min(RINGS.length - 1, ring + 1)], left = out[ring][(a + 1) % ROUND], right = out[ring][MathUtils.euclideanModulo(a - 1, ROUND)], step = 4 * Math.PI / ROUND;
    // Out of a wall that is not quite round and leans a little.
    const round = (right - left) / (step * r), up = lip ? -.9 : (below - above) / Math.max(.02, drop);
    spot.set(Math.sin(turn) + round * Math.cos(turn), up, Math.cos(turn) - round * Math.sin(turn)).normalize(); if (!k && cut[0][a].r) spot.copy(cut[0][a].facing); n.setXYZ(v, spot.x, spot.y, spot.z);
    if (uv) { if (cut[0][a].r) uv.setXY(v, cut[0][a].u, cut[0][a].v); else uv.setXY(v, uv.getX(fabric[a]), uv.getY(fabric[a])); }
    const limbs = carried(spot.set(p.getX(v), y, p.getZ(v)));
    for (let c = 0; c < 4; c++) { si.setComponent(v, c, limbs[c]?.[0] ?? 0); sw.setComponent(v, c, limbs[c]?.[1] ?? 0); }
  }
  const kept = (mesh: SkinnedMesh<BufferGeometry, Material>, hidden: (y: number) => boolean) => { const index = mesh.geometry.index!, q = mesh.geometry.attributes.position as Values, list: number[] = []; for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (!t.every(v => hidden(q.getY(v)))) list.push(...t); } return list; };
  const all = scissors(g, CUT); let made = 0;
  for (let k = 0; k < rings - 1; k++) for (let a = 0; a < ROUND; a++) { const b = (a + 1) % ROUND, up = first + k * ROUND, down = up + ROUND; all.push(up + a, down + a, up + b, up + b, down + a, down + b); made += 2; }
  g.setIndex(all);
  legs.geometry.setIndex(kept(legs, y => y > HEM + .05));
  if (band) band.geometry.setIndex(kept(band, y => y < 1.12));
  shirt.userData.untucked = true;
  return made;
}
