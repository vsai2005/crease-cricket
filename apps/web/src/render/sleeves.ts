import { MathUtils, SkinnedMesh, Vector3, type BufferAttribute, type InterleavedBufferAttribute, type Object3D } from 'three';

/**
 * Short sleeves. They were modelled down to the elbow and tight round the arm: with the arm hanging, the muscle came through the front of
 * the cloth and its edge looked torn. `shorten` ends them where a match shirt's do, on the wardrobe all are dressed from; `offArm` holds
 * them off the arm, all the way round, on each figure once it is dressed and its shoulders have their slope.
 */
type Values = BufferAttribute | InterleavedBufferAttribute;

/** Where a sleeve ends, along the arm from the middle of the body, and where it ended (m, arms straight out). */
export const SLEEVE = .405;
const LONG = .439;
const { lerp, smoothstep: soft } = MathUtils;

/** How far a point of the sleeve is drawn up the arm (m). */
export const drawnUp = (along: number) => (LONG - SLEEVE) * soft(along, .30, .42);

export function shorten(root: Object3D): number {
  let moved = 0;
  root.traverse(o => {
    if (!(o instanceof SkinnedMesh) || Array.isArray(o.material) || !/_KitWhite$/.test(o.material.name) || o.userData.shortened) return;
    o.userData.shortened = true;
    const p = o.geometry.attributes.position as Values;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), up = drawnUp(Math.abs(x)); if (up > 0) { p.setX(i, x - Math.sign(x) * up); moved++; } }
    p.needsUpdate = true;
  });
  return moved;
}

/** Directions round the arm, and the places along it where it is measured (m). */
const ROUND = 16, FROM = .345, STEP = .0125, PLACES = 9;
/** How far the cloth stands off the arm, high up and at its edge (m). */
const NEAR = .0045, WIDE = .0115;
const worn = new WeakSet<object>();

/** An arm in its sleeve: its middle line, how far out it is all the way round, and how much of it already turns with the forearm. */
interface Arm { y: number[]; z: number[]; out: number[][]; fore: number[] }
function measure(p: Values, index: Values, weight: Values, skin: readonly number[], side: number, forearm: number): Arm | null {
  const arm: Arm = { y: [], z: [], out: [], fore: [] };
  for (let k = 0; k < PLACES; k++) {
    const x = FROM + k * STEP, near = skin.filter(i => Math.abs(p.getX(i) * side - x) < .0145);
    if (near.length < 5) { if (!k) return null; for (const l of [arm.y, arm.z, arm.fore]) l.push(l[k - 1]); arm.out.push(arm.out[k - 1]); continue; }
    const ys = near.map(i => p.getY(i)), zs = near.map(i => p.getZ(i)), y = (Math.min(...ys) + Math.max(...ys)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2, far = new Array<number>(ROUND).fill(0);
    for (const i of near) { const dy = p.getY(i) - y, dz = p.getZ(i) - z, turn = Math.atan2(dz, dy) / (2 * Math.PI) * ROUND, r = Math.hypot(dy, dz); for (const d of [Math.floor(turn), Math.ceil(turn)]) { const at = MathUtils.euclideanModulo(d, ROUND); far[at] = Math.max(far[at], r); } }
    const full = far.map((r, d) => { if (r) return r; let a = 1, b = 1; while (!far[MathUtils.euclideanModulo(d - a, ROUND)]) a++; while (!far[(d + b) % ROUND]) b++; return (far[MathUtils.euclideanModulo(d - a, ROUND)] * b + far[(d + b) % ROUND] * a) / (a + b); });
    arm.y.push(y); arm.z.push(z); arm.out.push(full);
    let fore = 0; for (const i of near) for (let c = 0; c < 4; c++) if (index.getComponent(i, c) === forearm) fore += weight.getComponent(i, c) / near.length;
    arm.fore.push(fore);
  }
  return arm;
}

/** An umpire's shirt is tucked in: under the coat of a red-ball match its hem came out on both sides. */
export function tuckIn(root: Object3D): number {
  let moved = 0;
  root.traverse(o => {
    if (!(o instanceof SkinnedMesh) || !Array.isArray(o.material) || !o.geometry.index || o.geometry.userData.tucked) return;
    o.geometry.userData.tucked = true;
    const p = o.geometry.attributes.position as Values, index = o.geometry.index, materials = o.material, shirt = new Set<number>();
    for (const q of o.geometry.groups) if (/_Shirt$/.test(materials[q.materialIndex ?? 0]?.name ?? '')) for (let i = q.start; i < q.start + q.count; i++) shirt.add(index.getX(i));
    for (const i of shirt) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i) + .024, r = Math.hypot(x, z), take = .020 * (1 - soft(y, 1.04, 1.16)); if (Math.abs(x) > .26 || take <= 0) continue; p.setX(i, x * (r - take) / r); p.setZ(i, -.024 + z * (r - take) / r); moved++; }
    p.needsUpdate = true;
  });
  return moved;
}

/** Holds both sleeves of a dressed figure off its arms. Returns how many corners it moved. */
export function offArm(root: Object3D): number {
  let moved = 0;
  root.traverse(o => {
    if (!(o instanceof SkinnedMesh) || !Array.isArray(o.material) || !o.geometry.index) return;
    const g = o.geometry, p = g.attributes.position as Values, n = g.attributes.normal as Values, index = g.index!, si = g.attributes.skinIndex as Values, sw = g.attributes.skinWeight as Values;
    if (worn.has(p)) return;
    worn.add(p);
    const materials = o.material, cloth = new Set<number>(), skin = new Set<number>(), triangles: number[] = [], bare: number[] = [];
    for (const q of g.groups) {
      const name = materials[q.materialIndex ?? 0]?.name ?? '', shirt = /_(KitWhite|TeamKit|Shirt)$/.test(name);
      if (!shirt && !/_Skin$/.test(name)) continue;
      for (let i = q.start; i < q.start + q.count; i += 3) {
        const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        if (!t.some(v => Math.abs(p.getX(v)) > .30 && p.getY(v) > 1.2)) continue;
        (shirt ? triangles : bare).push(i); for (const v of t) (shirt ? cloth : skin).add(v);
      }
    }
    if (!cloth.size || !skin.size) return;
    const touched = new Set<number>(), arms = [...skin].filter(i => p.getY(i) > 1.2);
    for (const side of [-1, 1]) {
      const forearm = o.skeleton.bones.findIndex(b => b.name === (side > 0 ? 'lowerarm_l' : 'lowerarm_r')), arm = measure(p, si, sw, arms.filter(i => p.getX(i) * side > .30), side, forearm);
      if (!arm) continue;
      for (const i of cloth) {
        const x = p.getX(i) * side; if (x < .315) continue;
        const k = MathUtils.clamp((x - FROM) / STEP, 0, PLACES - 1.001), a = Math.floor(k), t = k - a, at = (l: number[]) => lerp(l[a], l[a + 1], t);
        const cy = at(arm.y), cz = at(arm.z), dy = p.getY(i) - cy, dz = p.getZ(i) - cz, r = Math.hypot(dy, dz) || 1e-6, d = MathUtils.euclideanModulo(Math.atan2(dz, dy) / (2 * Math.PI) * ROUND, ROUND), e = Math.floor(d), f = (e + 1) % ROUND;
        const need = lerp(lerp(arm.out[a][e % ROUND], arm.out[a][f], d - e), lerp(arm.out[a + 1][e % ROUND], arm.out[a + 1][f], d - e), t) + lerp(NEAR, WIDE, soft(x, .345, SLEEVE)), on = soft(x, .315, .350);
        const far = (r + need + Math.hypot(r - need, .005)) / 2, to = lerp(r, far, on);
        if (to - r > 1e-5) { p.setY(i, cy + dy * to / r); p.setZ(i, cz + dz * to / r); touched.add(i); moved++; }
        // Near its edge it turns with the forearm as much as the skin under it does.
        const fore = at(arm.fore) * soft(x, .350, .385);
        if (fore > .005 && forearm >= 0) {
          let own = -1, least = 0, had = 0; for (let c = 0; c < 4; c++) { if (si.getComponent(i, c) === forearm && sw.getComponent(i, c) > 0) own = c; if (sw.getComponent(i, c) < sw.getComponent(i, least)) least = c; }
          const slot = own < 0 ? least : own; had = own < 0 ? 0 : sw.getComponent(i, own);
          if (had < fore) { let rest = 0; for (let c = 0; c < 4; c++) if (c !== slot) rest += sw.getComponent(i, c); if (rest > 0) { for (let c = 0; c < 4; c++) if (c !== slot) sw.setComponent(i, c, sw.getComponent(i, c) / rest * (1 - fore)); si.setComponent(i, slot, forearm); sw.setComponent(i, slot, fore); } }
        }
      }
    }
    // Skin well inside a sleeve is not drawn: nothing can come through.
    for (const i of bare) { const t = [0, 1, 2].map(c => index.getX(i + c)); if (t.every(v => Math.abs(p.getX(v)) < SLEEVE - .024 && Math.abs(p.getX(v)) > .30 && p.getY(v) > 1.2)) { index.setX(i + 1, t[0]); index.setX(i + 2, t[0]); } }
    // The way the moved cloth faces, from its triangles.
    if (touched.size) {
      const place = (i: number) => `${Math.round(p.getX(i) * 20000)},${Math.round(p.getY(i) * 20000)},${Math.round(p.getZ(i) * 20000)}`, sum = new Map<string, Vector3>(), a = new Vector3(), b = new Vector3(), c = new Vector3(), own = new Vector3();
      for (const i of triangles) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; a.fromBufferAttribute(p, t[0]); b.fromBufferAttribute(p, t[1]).sub(a); c.fromBufferAttribute(p, t[2]).sub(a); b.cross(c); for (const v of t) { const id = place(v), s = sum.get(id); if (s) s.add(b); else sum.set(id, b.clone()); } }
      for (const i of touched) { const s = sum.get(place(i)); if (!s || s.lengthSq() < 1e-16) continue; own.fromBufferAttribute(n, i); a.copy(s).normalize(); if (a.dot(own) < 0) a.negate(); own.lerp(a, soft(Math.abs(p.getX(i)), .315, .35)).normalize(); n.setXYZ(i, own.x, own.y, own.z); }
      n.needsUpdate = true;
    }
    p.needsUpdate = true; index.needsUpdate = true; si.needsUpdate = true; sw.needsUpdate = true;
  });
  return moved;
}
