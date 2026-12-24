import { BufferAttribute, MathUtils, SkinnedMesh, Triangle, Vector3, type BufferGeometry, type InterleavedBufferAttribute, type Material, type Object3D } from 'three';

/**
 * The collar was modelled as a wide flat one that covers the wide neck of the shirt and ends inside it, with two dark rings along its edge.
 * Painted partly like the shirt it left slits and stray corners round the neck. It is replaced by one that is made as a shirt's is: a yoke
 * sewn to the edge of the neck, corner to corner, so that there is one surface everywhere; on it a stand, a fold, and a leaf that comes down
 * on the cloth with two points in front. Done once, after the tailor's fittings (kitFit.ts).
 */
type Values = BufferAttribute | InterleavedBufferAttribute;

/** How far the leaf stands off the shirt (m). */
const LIFT = .0045;
/** Corners round the neck, from one point of the collar to the other, and from the foot of its stand to the edge of the leaf. */
const ROUND = 51, ROWS = 7;
/** The middle of the neck behind the seam of the shoulders (m). */
const NECK_Z = -.023;

function longer(list: Values, more: number): BufferAttribute {
  const { itemSize, normalized, count } = list, Kind = list.array.constructor as new (n: number) => Float32Array, out = new BufferAttribute(new Kind((count + more) * itemSize), itemSize, normalized);
  for (let i = 0; i < count; i++) for (let c = 0; c < itemSize; c++) out.setComponent(i, c, list.getComponent(i, c));
  return out;
}

const CELL = .025;
/** The nearest place on some triangles of a mesh, and the way the surface faces there; for places close to them. */
function surface(p: Values, n: Values, index: ArrayLike<number>) {
  const cells = new Map<string, number[]>(), at = (v: number) => Math.round(v / CELL), tri = new Triangle(), spot = new Vector3(), best = new Vector3(), bary = new Vector3(), facing = new Vector3();
  for (let i = 0; i < index.length; i += 3) for (const id of new Set([0, 1, 2].map(k => `${at(p.getX(index[i + k]))},${at(p.getZ(index[i + k]))}`))) { const l = cells.get(id); if (l) l.push(i); else cells.set(id, [i]); }
  return (from: Vector3): { far: number; at: Vector3; facing: Vector3 } | null => {
    let far = Infinity, hit = -1;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of cells.get(`${at(from.x) + a},${at(from.z) + b}`) ?? []) {
      tri.a.fromBufferAttribute(p, index[i]); tri.b.fromBufferAttribute(p, index[i + 1]); tri.c.fromBufferAttribute(p, index[i + 2]); tri.closestPointToPoint(from, spot);
      const d = spot.distanceTo(from); if (d < far) { far = d; hit = i; best.copy(spot); }
    }
    if (hit < 0) return null;
    tri.a.fromBufferAttribute(p, index[hit]); tri.b.fromBufferAttribute(p, index[hit + 1]); tri.c.fromBufferAttribute(p, index[hit + 2]);
    if (!tri.getBarycoord(best, bary)) return null;
    facing.set(0, 0, 0); [bary.x, bary.y, bary.z].forEach((w, k) => { spot.fromBufferAttribute(n, index[hit + k]); facing.addScaledVector(spot, w); });
    return { far, at: best, facing: facing.normalize() };
  };
}

/** The edge of the shirt's neck, once round, from the triangles that have it on one side only. */
export function neckline(p: Values, index: ArrayLike<number>): number[] {
  const key = (v: number) => `${Math.round(p.getX(v) * 5000)},${Math.round(p.getY(v) * 5000)},${Math.round(p.getZ(v) * 5000)}`, sides = new Map<string, { a: number; b: number; n: number }>();
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) { const a = index[i + k], b = index[i + (k + 1) % 3], A = key(a), B = key(b); if (A === B) continue; const id = A < B ? `${A}|${B}` : `${B}|${A}`, e = sides.get(id); if (e) e.n++; else sides.set(id, { a, b, n: 1 }); }
  const next = new Map<string, { v: number; to: string[] }>();
  for (const { a, b, n } of sides.values()) if (n === 1 && [a, b].every(v => p.getY(v) > 1.42 && Math.abs(p.getX(v)) < .19)) for (const [u, w] of [[a, b], [b, a]]) { const e = next.get(key(u)) ?? { v: u, to: [] }; e.to.push(key(w)); next.set(key(u), e); }
  let best: number[] = []; const seen = new Set<string>();
  for (const from of next.keys()) { const loop: number[] = []; let at: string | undefined = from; while (at && !seen.has(at)) { seen.add(at); const e: { v: number; to: string[] } = next.get(at)!; loop.push(e.v); at = e.to.find(t => !seen.has(t)); } if (loop.length > best.length) best = loop; }
  const turn = (v: number) => Math.atan2(p.getX(v), p.getZ(v) + .023);
  return best.sort((a, b) => turn(a) - turn(b));
}

/** How near the neck the yoke goes (m): well under the collar. */
const UNDER = .058;
const mix = MathUtils.lerp, soft = MathUtils.smoothstep;
/** The fold of the collar, `u` from the button (0) to the back of the neck (1): the way round from the front (radians), how far from the middle of the neck, how high over the yoke (m). */
const fold = (u: number) => ({ turn: MathUtils.DEG2RAD * mix(7, 180, u), far: mix(mix(.060, .066, soft(u, 0, .4)), .061, soft(u, .55, 1)), high: mix(mix(.005, .027, soft(u, 0, .42)), .033, soft(u, .4, 1)) });

/** Gives a figure whose parts are one mesh its collar. Returns how many corners the edge of its shirt's neck has (0: a figure of another make). */
export function sewCollar(root: Object3D): number {
  let corners = 0;
  root.traverse(o => {
    if (!(o instanceof SkinnedMesh) || !Array.isArray(o.material) || o.userData.collared) return;
    const mesh = o as SkinnedMesh<BufferGeometry, Material[]>, { geometry: g } = mesh, slot = mesh.material.findIndex(m => /_Collar$/.test(m.name)), shirt = mesh.material.findIndex(m => /_(KitWhite|TeamKit|Shirt)$/.test(m.name)), index = g.index;
    if (slot < 0 || shirt < 0 || !index || !g.attributes.uv || !g.groups.some(q => q.materialIndex === slot)) return;
    const p = g.attributes.position as Values, faced = g.attributes.normal as Values, order: number[] = [], lists = new Map<number, number[]>(), into = (m: number) => { let l = lists.get(m); if (!l) lists.set(m, l = []); return l; };
    const own: number[] = []; for (const q of g.groups) if (q.materialIndex === shirt) for (let i = q.start; i < q.start + q.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (t.every(v => p.getY(v) > 1.36 && Math.abs(p.getX(v)) < .24)) own.push(...t); }
    const edge = neckline(p, own);
    if (edge.length < 24) return;
    mesh.userData.collared = true; corners = Math.max(corners, edge.length);
    // Everything stays but the old collar; its buttons do.
    for (const q of [...g.groups].sort((a, b) => a.start - b.start)) {
      if (!order.includes(q.materialIndex ?? 0)) order.push(q.materialIndex ?? 0);
      for (let i = q.start; i < q.start + q.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (q.materialIndex !== slot || t.every(v => Math.abs(p.getX(v)) < .008 && p.getZ(v) > .05) || t.some(v => p.getY(v) < 1.3)) into(q.materialIndex ?? 0).push(...t); }
    }
    const first = p.count, leaf = first + edge.length, yoke: number[] = [];
    edge.forEach((v, i) => { const w = edge[(i + 1) % edge.length], a = first + i, b = first + (i + 1) % edge.length; yoke.push(v, w, a, a, w, b); }); into(shirt).push(...yoke);
    for (const name of Object.keys(g.attributes)) g.setAttribute(name, longer(g.attributes[name] as Values, edge.length + ROUND * ROWS));
    const at = g.attributes.position as BufferAttribute, n = g.attributes.normal as BufferAttribute, uv = g.attributes.uv as BufferAttribute, colour = g.attributes.color as BufferAttribute | undefined, si = g.attributes.skinIndex as BufferAttribute, sw = g.attributes.skinWeight as BufferAttribute;
    const here = new Vector3(), way = new Vector3(), turnOf = (v: number) => Math.atan2(at.getX(v), at.getZ(v) - NECK_Z), turns = edge.map(turnOf);
    edge.forEach((v, i) => {
      for (const list of Object.values(g.attributes)) for (let c = 0; c < list.itemSize; c++) list.setComponent(first + i, c, list.getComponent(v, c));
      const x = at.getX(v), z = at.getZ(v) - NECK_Z, r = Math.hypot(x, z), to = Math.min(UNDER, r - .008) / r;
      at.setXYZ(first + i, x * to, at.getY(v) + .007, z * to + NECK_Z);
      way.fromBufferAttribute(faced, v).lerp(here.set(x / r * .25, 1, z / r * .25), .7).normalize(); n.setXYZ(first + i, way.x, way.y, way.z);
    });
    /** The corner of the neck's edge in a direction. */
    const nearest = (turn: number) => { let best = 0, least = 9; turns.forEach((t, i) => { const d = Math.abs(Math.atan2(Math.sin(t - turn), Math.cos(t - turn))); if (d < least) { least = d; best = i; } }); return edge[best]; };
    const under = surface(at, n, [...own, ...yoke]), neck = mesh.skeleton.bones.findIndex(b => b.name === 'neck_01');
    const place = (row: number, col: number) => leaf + row * ROUND + col, spot = (out: Vector3, turn: number, far: number, y: number) => out.set(Math.sin(turn) * far, y, Math.cos(turn) * far + NECK_Z);
    const crest = new Vector3(), end = new Vector3(), side_ = new Vector3();
    for (let c = 0; c < ROUND; c++) {
      const way_ = c / (ROUND - 1) * 2, side = way_ <= 1 ? 1 : -1, u = way_ <= 1 ? way_ : 2 - way_, f = fold(u), turn = side * f.turn, base = at.getY(nearest(turn)) + .006;
      // Where the edge of the leaf lies: the point in front, two hands' breadths under the chin; then round over the shoulders to the back.
      const round = side * MathUtils.DEG2RAD * mix(34, 180, u ** .86), point = 1 - soft(u, 0, .24);
      spot(end, round, mix(f.far + .030, .094, point), base - .052 * point); if (point > 0) end.x = mix(end.x, side * .053, point);
      const down = under(end); if (down) end.copy(down.at).addScaledVector(down.facing, LIFT);
      for (let row = 0; row < ROWS; row++) {
        const v = place(row, c), t = Math.max(0, (row - 2) / (ROWS - 3));
        if (row === 0) spot(here, turn, f.far - .003, base - .006); else if (row === 1) spot(here, turn, f.far, base + f.high); else {
          spot(crest, turn, f.far + .0045, base + f.high + .0022); here.lerpVectors(crest, end, t);
          // It bellies out a little on its way down, and nowhere goes through the shirt.
          side_.set(Math.sin(turn), .5, Math.cos(turn)).normalize(); here.addScaledVector(side_, .0065 * Math.sin(Math.PI * t));
          const cloth = t > 0 ? under(here) : null; if (cloth && cloth.far < .03) { const over = side_.copy(here).sub(cloth.at).dot(cloth.facing); if (over < LIFT) here.addScaledVector(cloth.facing, LIFT - over); }
        }
        at.setXYZ(v, here.x, here.y, here.z);
        // x: how far from the edge (decimetres), for the piping; y: this is a collar.
        uv.setXY(v, row < 2 ? .9 : Math.min(.9, (1 - t) * crest.distanceTo(end) * 10), 1);
        const shade = row === 0 ? .45 : row === 1 ? .7 : 1; if (colour) for (let k = 0; k < Math.min(3, colour.itemSize); k++) colour.setComponent(v, k, shade); if (colour && colour.itemSize > 3) colour.setComponent(v, 3, 1);
        // It goes with the shirt, and at the stand partly with the neck.
        const from = nearest(row > 3 ? round : turn), up = neck < 0 ? 0 : row < 3 ? .4 : .25 * (1 - t), share = new Map<number, number>(); if (up) share.set(neck, up);
        for (let k = 0; k < 4; k++) { const b = si.getComponent(from, k), w = sw.getComponent(from, k) * (1 - up); if (w > 0) share.set(b, (share.get(b) ?? 0) + w); }
        const best = [...share].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((q, [, w]) => q + w, 0) || 1; for (let k = 0; k < 4; k++) { si.setComponent(v, k, best[k]?.[0] ?? 0); sw.setComponent(v, k, (best[k]?.[1] ?? 0) / sum); }
      }
    }
    const sewn: number[] = []; for (let row = 0; row < ROWS - 1; row++) for (let c = 0; c < ROUND - 1; c++) sewn.push(place(row, c), place(row + 1, c), place(row, c + 1), place(row, c + 1), place(row + 1, c), place(row + 1, c + 1));
    const sum = new Float32Array(ROUND * ROWS * 3), a = new Vector3(), b = new Vector3(), d = new Vector3();
    for (let i = 0; i < sewn.length; i += 3) { a.fromBufferAttribute(at, sewn[i]); b.fromBufferAttribute(at, sewn[i + 1]).sub(a); d.fromBufferAttribute(at, sewn[i + 2]).sub(a); b.cross(d); for (let k = 0; k < 3; k++) { const o = (sewn[i + k] - leaf) * 3; sum[o] += b.x; sum[o + 1] += b.y; sum[o + 2] += b.z; } }
    for (let v = 0; v < ROUND * ROWS; v++) { way.fromArray(sum, v * 3); if (way.lengthSq() > 0) way.normalize(); else way.set(0, 1, 0); n.setXYZ(leaf + v, way.x, way.y, way.z); }
    into(slot).push(...sewn); if (!order.includes(slot)) order.push(slot);
    const all: number[] = []; g.clearGroups();
    for (const m of order) { const list = lists.get(m); if (!list?.length) continue; g.addGroup(all.length, list.length, m); for (const v of list) all.push(v); }
    g.setIndex(all);
  });
  return corners;
}
