import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { barber, length, scalp } from '../apps/web/src/render/barber';
import { CAP, HAT, headgear } from '../apps/web/src/render/caps';
import { sewCollar } from '../apps/web/src/render/collar';
import { FACE } from '../apps/web/src/render/faces';
import { CROWN, matchHelmet, pieces } from '../apps/web/src/render/helmet';
import { carriage, NECK_LIFT, refit, shapeKit, straightLegs, takeIn } from '../apps/web/src/render/kitFit';
import { mergeSkinned } from '../apps/web/src/render/mergeSkinned';
import { plainBuckles } from '../apps/web/src/render/pads';
import { drawnUp, offArm, shorten, SLEEVE, tuckIn } from '../apps/web/src/render/sleeves';
import { OUTFITS, tailor } from '../apps/web/src/render/squadKit';
import { HEM, section, untuck } from '../apps/web/src/render/untuck';

/** The figures of the match as they come out of the wardrobe (stadium.ts goes the same way): the real files, nothing drawn. */
const load = async (file: string) => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
  return (await loader.parseAsync(new Uint8Array(readFileSync(`public/assets/${file}.glb`)).buffer, '')).scene;
};
type Skinned = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>;
const part = (root: THREE.Object3D, name: RegExp) => { let found: Skinned | undefined; root.traverse(o => { if (!found && o instanceof THREE.SkinnedMesh && !Array.isArray(o.material) && name.test(o.material.name)) found = o as Skinned; }); return found!; };
const reach = (g: THREE.BufferGeometry, axis: 0 | 1 | 2, keep = (_i: number) => true) => { const p = g.attributes.position; let low = Infinity, high = -Infinity; for (const i of new Set(Array.from(g.index!.array))) if (keep(i)) { const v = p.getComponent(i, axis); low = Math.min(low, v); high = Math.max(high, v); } return [low, high] as const; };
/** Triangles and corners of one material of a figure that is one mesh. */
const worn = (root: THREE.Object3D, name: RegExp) => {
  const mesh = root.getObjectByName('CharacterMerged') as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material[]>, g = mesh.geometry, list: number[] = [];
  for (const q of g.groups) if (name.test(mesh.material[q.materialIndex!].name)) for (let i = q.start; i < q.start + q.count; i++) list.push(g.index!.getX(i));
  return { mesh, p: g.attributes.position, n: g.attributes.normal, list, corners: [...new Set(list)] };
};

let batter: THREE.Group, squad: THREE.Group, bowler: THREE.Group, umpire: THREE.Group, old: { shirt: THREE.BufferGeometry; helmet: THREE.BufferGeometry; cap: THREE.BufferGeometry; hair: THREE.BufferGeometry };
const seen: Record<string, number> = {};
beforeAll(async () => {
  [batter, squad, bowler, umpire] = await Promise.all(['batter_premium', 'squad_premium', 'bowler', 'umpire'].map(load)) as THREE.Group[];
  const copy = (root: THREE.Object3D, name: RegExp) => part(root, name).geometry.clone();
  old = { shirt: copy(batter, /_KitWhite$/), helmet: copy(batter, /_Helmet$/), cap: copy(squad, /_Cap$/), hair: (squad.getObjectByName('Squad_Hair_ash') as Skinned).geometry.clone() };
  seen.hem = untuck(batter); seen.sleeves = shorten(batter); seen.helmet = matchHelmet(batter); seen.buckles = plainBuckles(batter); seen.heads = barber(squad); seen.hats = headgear(squad);
  tailor(batter, squad, OUTFITS.bowler)(bowler); tailor(batter, squad, OUTFITS.umpire)(umpire);
  for (const root of [bowler, umpire]) { shapeKit(root); mergeSkinned(root); takeIn(root); refit(root); straightLegs(root); carriage(root); }
  seen.neck = sewCollar(bowler); seen.arms = offArm(bowler); offArm(umpire); seen.tucked = tuckIn(umpire);
}, 60000);

describe('the shirt', () => {
  it('hangs over the trousers down to one even hem', () => {
    expect(seen.hem).toBeGreaterThan(500);
    const shirt = part(batter, /_KitWhite$/).geometry, [low] = reach(shirt, 1);
    expect(low).toBeCloseTo(HEM, 3); expect(reach(old.shirt, 1)[0]).toBeGreaterThan(HEM + .1);
    const uv = undefined, index = Array.from(shirt.index!.array), hem = section(shirt.attributes.position as never, shirt.attributes.normal as never, uv, index, HEM + .004);
    expect(hem.every(({ r }) => r > .09 && r < .22)).toBe(true); // closed all the way round
  });

  it('has no step where the hanging part is sewn on', () => {
    const shirt = part(batter, /_KitWhite$/).geometry, index = Array.from(shirt.index!.array), cut = (y: number) => section(shirt.attributes.position as never, shirt.attributes.normal as never, undefined, index, y);
    const over = cut(1.0975), under = cut(1.0945);
    over.forEach(({ r }, k) => expect(Math.abs(r - under[k].r), `direction ${k}`).toBeLessThan(.0035));
  });

  it('has sleeves that end above the elbow and stand off the arm all the way round', () => {
    expect(seen.sleeves).toBeGreaterThan(100); expect(seen.arms).toBeGreaterThan(50);
    for (let x = .2, last = 0; x < .44; x += .005) { const now = x - drawnUp(x); expect(now).toBeGreaterThan(last); last = now; } // nothing folds over
    const cloth = worn(bowler, /_KitWhite$/), skin = worn(bowler, /_Skin$/), edge = Math.max(...cloth.corners.map(i => Math.abs(cloth.p.getX(i))));
    expect(edge).toBeCloseTo(SLEEVE, 3);
    for (const side of [-1, 1]) {
      const near = (list: number[], x: number, wide: number) => list.filter(i => Math.abs(cloth.p.getX(i) * side - x) < wide && cloth.p.getY(i) > 1.2), arm = near(skin.corners, SLEEVE, .012), hem = near(cloth.corners, SLEEVE, .004);
      expect(arm.length).toBeGreaterThan(8); expect(hem.length).toBeGreaterThan(8);
      const mid = [1, 2].map(axis => { const v = arm.map(i => cloth.p.getComponent(i, axis)); return (Math.min(...v) + Math.max(...v)) / 2; }), polar = (i: number) => { const dy = cloth.p.getY(i) - mid[0], dz = cloth.p.getZ(i) - mid[1]; return { r: Math.hypot(dy, dz), turn: Math.atan2(dz, dy) }; };
      for (const i of hem) { const { r, turn } = polar(i), under = arm.map(polar).filter(a => Math.abs(Math.atan2(Math.sin(a.turn - turn), Math.cos(a.turn - turn))) < .35); for (const a of under) expect(r, `side ${side}, ${turn.toFixed(1)}`).toBeGreaterThan(a.r + .002); }
    }
  });

  it('is tucked in under the coat of an umpire', () => {
    expect(seen.tucked).toBeGreaterThan(200);
    const wide = (root: THREE.Object3D, name: RegExp) => { const { p, corners } = worn(root, name); return Math.max(...corners.filter(i => p.getY(i) < 1 && Math.abs(p.getX(i)) < .26).map(i => Math.hypot(p.getX(i), p.getZ(i) + .024))); };
    expect(wide(umpire, /_Shirt$/)).toBeLessThan(wide(bowler, /_KitWhite$/) - .015);
  });
});

describe('the collar', () => {
  it('lies on the shirt with two points in front, and is one piece with it at the neck', () => {
    expect(seen.neck).toBeGreaterThan(60);
    const { p, corners, list } = worn(bowler, /_Collar$/), leaf = corners.filter(i => p.getY(i) > 1.36), front = leaf.filter(i => p.getZ(i) > .03);
    const tip = (side: number) => front.filter(i => p.getX(i) * side > .02).reduce((low, i) => p.getY(i) < p.getY(low) ? i : low);
    const [a, b] = [tip(-1), tip(1)]; expect(Math.abs(p.getX(a) + p.getX(b))).toBeLessThan(.008); expect(Math.abs(p.getY(a) - p.getY(b))).toBeLessThan(.006);
    expect(list.length / 3).toBeGreaterThan(500);
    const shirt = worn(bowler, /_KitWhite$/); // the yoke goes in under the collar: no skin between them
    expect(Math.min(...shirt.corners.filter(i => p.getY(i) > 1.42 && Math.abs(p.getX(i)) < .1).map(i => Math.hypot(p.getX(i), p.getZ(i) + .023)))).toBeLessThan(.062);
  });
});

describe('the helmet', () => {
  it('is a closed round dome at the height of a padded head', () => {
    expect(seen.helmet).toBeGreaterThan(300);
    const g = part(batter, /_Helmet$/).geometry, p = g.attributes.position, index = Array.from(g.index!.array), [, top] = reach(g, 1), skull = 1.726;
    expect(top).toBeCloseTo(CROWN, 3); expect(top - skull).toBeGreaterThan(.025); expect(reach(old.helmet, 1)[1]).toBeGreaterThan(CROWN + .01);
    // No edge near the top belongs to one triangle only.
    const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 20000)).join(), sides = new Map<string, number>();
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) { const a = index[t + k], b = index[t + (k + 1) % 3]; if (p.getY(a) < CROWN - .02 || p.getY(b) < CROWN - .02) continue; const id = [key(a), key(b)].sort().join('|'); sides.set(id, (sides.get(id) ?? 0) + 1); }
    expect(sides.size).toBeGreaterThan(50); expect([...sides.values()].filter(n => n === 1)).toHaveLength(0);
    // Two thirds of the way up it is still as wide as a ball, not an egg.
    const wide = (g: THREE.BufferGeometry, from: number, to: number) => reach(g, 0, i => { const y = g.attributes.position.getY(i); return y > from && y < to; })[1];
    expect(wide(g, 1.725, 1.740) / wide(g, 1.68, 1.69)).toBeGreaterThan(.80);
  });

  it('has a neck guard under its back rim and faces outwards everywhere', () => {
    const g = part(batter, /_Helmet$/).geometry, { position: p, normal: n, uv } = g.attributes, guard = [...new Set(Array.from(g.index!.array))].filter(i => uv.getY(i) === 1);
    expect(guard.length).toBeGreaterThan(60); expect(Math.max(...guard.map(i => p.getZ(i)))).toBeLessThan(0); expect(Math.min(...guard.map(i => p.getY(i)))).toBeCloseTo(1.532, 2);
    for (let i = 0; i < p.count; i++) { expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 1); if (p.getY(i) > 1.72 && !uv.getY(i)) expect(n.getX(i) * p.getX(i) + n.getY(i) * (p.getY(i) - 1.66) + n.getZ(i) * (p.getZ(i) + .004), `corner ${i}`).toBeGreaterThan(0); }
  });

  it('keeps no loose boxes, and moves with the head in one piece when the neck is made longer', () => {
    const straps = part(batter, /_PadStraps$/).geometry, high = pieces(straps.attributes.position as never, Array.from(straps.index!.array)).filter(t => Math.max(...t.map(i => straps.attributes.position.getY(straps.index!.getX(i)))) > 1.45);
    expect(high).toHaveLength(2); // the two halves of the chin strap
    const root = new THREE.Group(), heights = () => ['_Helmet', '_HelmetGrille', '_PadStraps'].map(name => { const g = part(root, new RegExp(name + '$')).geometry; return reach(g, 1, i => g.attributes.position.getY(i) > 1.53)[1]; });
    batter.traverse(o => { if (o instanceof THREE.SkinnedMesh && !Array.isArray(o.material) && /_(Helmet|HelmetGrille|PadStraps)$/.test(o.material.name)) root.add(new THREE.SkinnedMesh(o.geometry.clone(), o.material)); });
    const before = heights(); carriage(root); heights().forEach((y, i) => expect(y - before[i]).toBeCloseTo(NECK_LIFT, 3));
  });
});

describe('caps and hats', () => {
  it('lose the jewel and know their panels, peak, piping and button', () => {
    expect(seen.hats).toBe(2);
    const cap = part(squad, /_Cap$/).geometry, hat = part(squad, /_Hat$/).geometry;
    expect((old.cap.index!.count - cap.index!.count) / 3).toBe(192); // the ring and the stone
    const kinds = (g: THREE.BufferGeometry) => { const n = new Map<number, number>(); for (const i of new Set(Array.from(g.index!.array))) n.set(g.attributes.uv.getX(i), (n.get(g.attributes.uv.getX(i)) ?? 0) + 1); return n; };
    expect([...kinds(cap).keys()].sort()).toEqual([CAP.crown, CAP.peak, CAP.under, CAP.edge, CAP.button]); expect([...kinds(hat).keys()].sort()).toEqual([HAT.felt, HAT.band]);
    const mean = (kind: number) => { const p = cap.attributes.position, own = [...new Set(Array.from(cap.index!.array))].filter(i => cap.attributes.uv.getX(i) === kind); return own.reduce((s, i) => s + p.getY(i), 0) / own.length; };
    expect(mean(CAP.peak)).toBeGreaterThan(mean(CAP.under));
  });
});

describe('heads', () => {
  it('have short back and sides, longer on top', () => {
    expect(seen.heads).toBeGreaterThanOrEqual(4);
    expect(length(0, 90)).toBeLessThan(.005); expect(length(70, 0)).toBeGreaterThan(.012); expect(length(-10, 180)).toBeLessThan(.006);
    const skins: THREE.BufferAttribute[] = []; squad.getObjectByName('Squad_Skin_ash')!.traverse(o => { if (o instanceof THREE.SkinnedMesh) skins.push(o.geometry.attributes.position as THREE.BufferAttribute); });
    const skull = scalp(skins), v = new THREE.Vector3(), temples = (g: THREE.BufferGeometry) => { let thick = 0, n = 0; const p = g.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.y -= 1.655; const r = v.length(), turn = Math.atan2(v.x, v.z) * 57.2958, up = Math.asin(v.y / r) * 57.2958; if (Math.abs(Math.abs(turn) - 90) > 25 || up < 0 || up > 25) continue; thick += r - skull(turn, up); n++; } return thick / n; };
    expect(temples(old.hair)).toBeGreaterThan(.010); expect(temples((squad.getObjectByName('Squad_Hair_ash') as Skinned).geometry)).toBeLessThan(.005);
  });

  it('are painted where their features are modelled', () => {
    // The profile of a face, from the chin to the nose: two lips with a dent between them.
    for (const who of ['ash', 'oak', 'elm']) {
      const front = new Map<number, number>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      squad.getObjectByName('Squad_Skin_' + who)!.traverse(o => { if (!(o instanceof THREE.SkinnedMesh)) return; const { index, attributes: { position: p } } = o.geometry; for (let t = 0; t < index!.count; t += 3) { [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index!.getX(t + k))); for (const [u, w] of [[a, b], [b, c], [c, a]]) { if (u.x * w.x > 0 || u.x === w.x) continue; const s = u.x / (u.x - w.x), y = u.y + (w.y - u.y) * s, z = u.z + (w.z - u.z) * s; if (z > .07) { const k = Math.round(y * 1000); front.set(k, Math.max(front.get(k) ?? 0, z)); } } } });
      const at = (y: number) => Math.max(...[-1, 0, 1].map(d => front.get(Math.round(y * 1000) + d) ?? 0)), most = (from: number, to: number) => { let best = from; for (let y = from; y <= to; y += .001) if (at(y) > at(best)) best = y; return best; };
      const upper = most(FACE.mouth + .002, FACE.nose), lower = most(FACE.fold, FACE.mouth - .001); let line = lower; for (let y = lower; y <= upper; y += .001) if (at(y) && at(y) < at(line)) line = y;
      expect(Math.abs(line - FACE.mouth), who).toBeLessThan(.004); expect(upper).toBeLessThan(FACE.upper + .004); expect(lower).toBeGreaterThan(FACE.lower - .004);
    }
  });
});

it('has no sky-blue buckles on the pads', () => {
  expect(seen.buckles).toBeGreaterThan(100);
  const { position: p, color: c } = part(batter, /_PadStraps$/).geometry.attributes;
  for (let i = 0; i < c.count; i++) if (p.getY(i) < .8) expect(c.getZ(i) > .15 && c.getZ(i) > 3 * c.getX(i), `corner ${i}`).toBe(false);
});
