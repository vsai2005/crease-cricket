// Graphics V2 step 2 (runs ON the Colab VM, Node + gltf-transform 4): put the Quaternius Universal Base Characters
// (Standard, CC0) head, face, hands and hair on the existing cricket players. No Blender.
//
// The players already use the UBC skeleton (all 65 joints match in name and rest pose), plus Root_Motion and four
// sockets. For each role GLB this script:
//   1. removes the MakeHuman body, eyes, brows, lashes and hair meshes;
//   2. merges in the UBC body, keeping only what the kit leaves visible (head, neck, collar V, forearms, hands), the
//      UBC eyes and brows, and the role's UBC hairstyles; their joints are remapped by name onto the role's skin, and
//      each vertex is re-expressed through inverse(roleIBM) * ubcIBM so any bind offset between the rigs is absorbed;
//   3. keeps the material names the game keys on (<Role>_Skin, Batter.high-poly, Batter.eyebrow001, <Role>_Hair) and
//      tags the opaque UBC hair and brows (extras.crease = 'solid-hair');
//   4. leaves the kit, sockets, clips and KTX2 kit textures untouched (prune keeps empty leaf nodes).
// The new PNG textures are compressed to KTX2 afterwards (job_ubc_players.py).
// Usage: node ubc_players.mjs <stage dir with roles/ and ubc/> <out dir>
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [stage, out] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
fs.mkdirSync(out, { recursive: true });

// hands: false where gloves always cover them (the batter). lod: fraction of body indices kept by the simplifier.
const ROLES = {
  batter: { skin: 'Batter_Skin', hair: [], hands: false },
  bowler: { skin: 'Bowler_Skin', hair: ['Hair_SimpleParted'], hairMat: 'Bowler_Hair', hands: true },
  fielder: { skin: 'Fielder_Skin', hair: ['Hair_Buzzed', 'Hair_Beard'], hairMat: 'Fielder_Hair', hands: false }, // keeper only: gloves always on
  umpire: { skin: 'Umpire_Skin', hair: ['Hair_Buzzed'], hairMat: 'Umpire_Hair', hands: true },
  fielder_lod: { skin: 'Fielder_Skin', hair: ['Hair_Buzzed', 'Hair_Beard'], hairMat: 'Fielder_Hair', hands: true, lod: .3 },
};
const REMOVE = /^(male_generic|eyebrow001|eyelashes01|high-poly|short02)$/;
const NECK_DROP = Number(process.env.NECK_DROP ?? -.01); // m below the neck joint kept as skin (the collar hides the rest)
// Greyscale UBC hair maps are meant to be tinted. Dark brown; squad.ts varies it per player.
const HAIR = [.13, .09, .065, 1], BROW = [.11, .075, .055, 1];

// --- 4x4 column-major helpers ---
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
function inv(m) {
  const a = m, o = new Array(16);
  const b00 = a[0]*a[5]-a[1]*a[4], b01 = a[0]*a[6]-a[2]*a[4], b02 = a[0]*a[7]-a[3]*a[4], b03 = a[1]*a[6]-a[2]*a[5];
  const b04 = a[1]*a[7]-a[3]*a[5], b05 = a[2]*a[7]-a[3]*a[6], b06 = a[8]*a[13]-a[9]*a[12], b07 = a[8]*a[14]-a[10]*a[12];
  const b08 = a[8]*a[15]-a[11]*a[12], b09 = a[9]*a[14]-a[10]*a[13], b10 = a[9]*a[15]-a[11]*a[13], b11 = a[10]*a[15]-a[11]*a[14];
  const d = 1 / (b00*b11 - b01*b10 + b02*b09 + b03*b08 - b04*b07 + b05*b06);
  o[0]=(a[5]*b11-a[6]*b10+a[7]*b09)*d; o[1]=(a[2]*b10-a[1]*b11-a[3]*b09)*d; o[2]=(a[13]*b05-a[14]*b04+a[15]*b03)*d; o[3]=(a[10]*b04-a[9]*b05-a[11]*b03)*d;
  o[4]=(a[6]*b08-a[4]*b11-a[7]*b07)*d; o[5]=(a[0]*b11-a[2]*b08+a[3]*b07)*d; o[6]=(a[14]*b02-a[12]*b05-a[15]*b01)*d; o[7]=(a[8]*b05-a[10]*b02+a[11]*b01)*d;
  o[8]=(a[4]*b10-a[5]*b08+a[7]*b06)*d; o[9]=(a[1]*b08-a[0]*b10-a[3]*b06)*d; o[10]=(a[12]*b04-a[13]*b02+a[15]*b00)*d; o[11]=(a[9]*b02-a[8]*b04-a[11]*b00)*d;
  o[12]=(a[5]*b07-a[4]*b09-a[6]*b06)*d; o[13]=(a[0]*b09-a[1]*b07+a[2]*b06)*d; o[14]=(a[13]*b01-a[12]*b03-a[14]*b00)*d; o[15]=(a[8]*b03-a[9]*b01+a[10]*b00)*d;
  return o;
}
const ibms = skin => { const a = skin.getInverseBindMatrices().getArray(); return skin.listJoints().map((_, i) => Array.from(a.slice(i * 16, i * 16 + 16))); };

/** Rebuild a primitive from the kept triangles (old vertex ids), carrying every attribute across. */
function compact(doc, prim, tris) {
  const used = new Map(), order = [];
  for (const v of tris) if (!used.has(v)) { used.set(v, order.length); order.push(v); }
  const buffer = doc.getRoot().listBuffers()[0];
  for (const sem of prim.listSemantics()) {
    const acc = prim.getAttribute(sem), n = acc.getElementSize(), src = acc.getArray();
    const dst = new src.constructor(order.length * n);
    order.forEach((v, i) => { for (let k = 0; k < n; k++) dst[i * n + k] = src[v * n + k]; });
    prim.setAttribute(sem, doc.createAccessor().setType(acc.getType()).setArray(dst).setNormalized(acc.getNormalized()).setBuffer(buffer));
  }
  const idx = order.length < 65536 ? new Uint16Array(tris.length) : new Uint32Array(tris.length);
  tris.forEach((v, i) => { idx[i] = used.get(v); });
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer));
}

/** Bind a merged UBC primitive to the role skin; keep the triangles `keep` accepts; optionally simplify. */
function rebind(doc, prim, ubcSkin, roleSkin, keep, lod) {
  const uNames = ubcSkin.listJoints().map(n => n.getName());
  const rIndex = new Map(roleSkin.listJoints().map((n, i) => [n.getName(), i]));
  const uI = ibms(ubcSkin), rI = ibms(roleSkin);
  const fix = uNames.map((name, j) => { const r = rIndex.get(name); if (r === undefined) throw new Error(`role skin lacks ${name}`); return mul(inv(rI[r]), uI[j]); });
  for (const sem of ['TANGENT', 'COLOR_0', 'TEXCOORD_1']) if (prim.getAttribute(sem)) prim.setAttribute(sem, null);
  const P = prim.getAttribute('POSITION').getArray(), N = prim.getAttribute('NORMAL')?.getArray();
  const J = prim.getAttribute('JOINTS_0').getArray(), W = prim.getAttribute('WEIGHTS_0').getArray();
  const count = P.length / 3, dom = new Array(count), J2 = new Uint8Array(count * 4);
  let maxShift = 0;
  for (let v = 0; v < count; v++) {
    let best = 0; const p = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const j = J[v * 4 + k], w = W[v * 4 + k]; J2[v * 4 + k] = rIndex.get(uNames[j]);
      if (w > W[v * 4 + best]) best = k;
      if (!w) continue; const m = fix[j], x = P[v*3], y = P[v*3+1], z = P[v*3+2];
      p[0] += w * (m[0]*x + m[4]*y + m[8]*z + m[12]); p[1] += w * (m[1]*x + m[5]*y + m[9]*z + m[13]); p[2] += w * (m[2]*x + m[6]*y + m[10]*z + m[14]);
    }
    const wsum = W[v*4] + W[v*4+1] + W[v*4+2] + W[v*4+3] || 1;
    for (let a = 0; a < 3; a++) { const nv = p[a] / wsum; maxShift = Math.max(maxShift, Math.abs(nv - P[v*3+a])); P[v*3+a] = nv; }
    const d = J[v * 4 + best], m = fix[d];
    if (N) { const x = N[v*3], y = N[v*3+1], z = N[v*3+2]; N[v*3] = m[0]*x+m[4]*y+m[8]*z; N[v*3+1] = m[1]*x+m[5]*y+m[9]*z; N[v*3+2] = m[2]*x+m[6]*y+m[10]*z; }
    dom[v] = uNames[d];
  }
  prim.getAttribute('POSITION').setArray(P); if (N) prim.getAttribute('NORMAL').setArray(N);
  prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J2).setBuffer(doc.getRoot().listBuffers()[0]));
  const I = prim.getIndices().getArray(); let tris = [];
  for (let t = 0; t < I.length; t += 3) {
    const vs = [I[t], I[t + 1], I[t + 2]];
    if (vs.some(v => keep(dom[v], P[v*3], P[v*3+1], P[v*3+2]))) tris.push(...vs);
  }
  if (lod) {
    const [simple] = MeshoptSimplifier.simplify(new Uint32Array(tris), P, 3, Math.floor(tris.length * lod / 3) * 3, .02, ['LockBorder']);
    tris = Array.from(simple);
  }
  compact(doc, prim, tris);
  return { kept: tris.length / 3, of: I.length / 3, maxShift };
}

/** Bind-space bounds of the vertices whose strongest joint is `joint`. */
function headBox(prim, names, joint = 'Head') {
  const P = prim.getAttribute('POSITION').getArray(), J = prim.getAttribute('JOINTS_0').getArray(), W = prim.getAttribute('WEIGHTS_0').getArray();
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < P.length / 3; v++) {
    let b = 0; for (let k = 1; k < 4; k++) if (W[v*4+k] > W[v*4+b]) b = k;
    if (names[J[v*4+b]] !== joint) continue;
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[v*3+a]); hi[a] = Math.max(hi[a], P[v*3+a]); }
  }
  return { lo, hi, size: hi.map((h, a) => h - lo[a]) };
}
/** Move and scale each vertex by its Head weight (scale about the Head joint, then offset): the kit (helmet, caps,
 *  hat) was fitted to the old head, so the new head takes the old head's bounds. */
function fitHead(prim, names, origin, scale, offset) {
  const P = prim.getAttribute('POSITION').getArray(), J = prim.getAttribute('JOINTS_0').getArray(), W = prim.getAttribute('WEIGHTS_0').getArray();
  const head = names.indexOf('Head');
  for (let v = 0; v < P.length / 3; v++) {
    let w = 0, sum = 0; for (let k = 0; k < 4; k++) { sum += W[v*4+k]; if (J[v*4+k] === head) w += W[v*4+k]; }
    w /= sum || 1; if (!w) continue;
    for (let a = 0; a < 3; a++) P[v*3+a] += w * ((scale[a] - 1) * (P[v*3+a] - origin[a]) + offset[a]);
  }
  prim.getAttribute('POSITION').setArray(P);
}
/** Narrow neck-weighted vertices horizontally about the neck joint (the collar was cut for a slimmer neck). */
function fitNeck(prim, names, origin, scale) {
  const P = prim.getAttribute('POSITION').getArray(), J = prim.getAttribute('JOINTS_0').getArray(), W = prim.getAttribute('WEIGHTS_0').getArray();
  const neck = names.indexOf('neck_01');
  for (let v = 0; v < P.length / 3; v++) {
    let w = 0, sum = 0; for (let k = 0; k < 4; k++) { sum += W[v*4+k]; if (J[v*4+k] === neck) w += W[v*4+k]; }
    w /= sum || 1; if (!w) continue;
    // Taper: the cut edge at the collar is pulled in 20% more than the top of the neck, so it tucks inside the collar.
    const taper = .8 + .2 * Math.min(1, Math.max(0, (P[v*3+1] - origin[1]) / .08));
    for (const a of [0, 2]) P[v*3+a] += w * (scale[a] * taper - 1) * (P[v*3+a] - origin[a]);
  }
  prim.getAttribute('POSITION').setArray(P);
}
const neckY = skin => { const i = skin.listJoints().findIndex(n => n.getName() === 'neck_01'); return inv(ibms(skin)[i])[13]; };
const report = {};
for (const [role, cfg] of Object.entries(ROLES)) {
  const doc = await io.read(path.join(stage, 'roles', `${role}.glb`));
  const root = doc.getRoot();
  const skinned = root.listNodes().filter(n => n.getSkin());
  const roleSkin = skinned[0].getSkin(), parent = skinned[0].getParentNode(), scene = root.listScenes()[0];
  const oldSkin = root.listMaterials().find(m => m.getName() === cfg.skin);
  const roleNames = roleSkin.listJoints().map(n => n.getName());
  const oldBody = skinned.find(n => n.getMesh()?.getName() === 'male_generic')?.getMesh().listPrimitives()[0];
  const oldHead = oldBody && headBox(oldBody, roleNames);
  const removed = [];
  for (const n of skinned) if (REMOVE.test(n.getMesh()?.getName() ?? '')) { removed.push(n.getMesh().getName()); n.getMesh().dispose(); n.dispose(); }
  const ny = neckY(roleSkin);
  // The kit draws everything else, including the bare forearms of short sleeves (squad.ts paints the tapered sleeve),
  // so UBC skin under it would only poke through: the superhero torso and arms are larger than the tailored kit.
  const visibleBody = (name, x, y, z) => (/^(Head|neck_01)$/.test(name) && y > ny - NECK_DROP)
    || (cfg.hands && /^(hand_|index_|middle_|ring_|pinky_|thumb_)/.test(name));
  const parts = [], ubcPrims = [];
  const sources = [['Superhero_Male_FullBody', null], ...cfg.hair.map(h => [h, h])];
  for (const [file, hairName] of sources) {
    const src = await io.read(path.join(stage, 'ubc', `${file}.gltf`));
    const map = mergeDocuments(doc, src);
    const srcNodes = src.getRoot().listNodes();
    for (const sn of srcNodes.filter(n => n.getSkin() && n.getMesh())) {
      const tn = map.get(sn), mesh = tn.getMesh(), ubcSkin = tn.getSkin();
      for (const prim of mesh.listPrimitives()) {
        const mat = prim.getMaterial(), mname = mat.getName();
        let keep = () => true, name = hairName ?? 'UBC_Body';
        // Download budget: only the skin keeps a normal map; the roughness map becomes a factor (UASTC maps are ~1 MB each).
        if (mname !== 'MI_Superhero_Male') mat.setNormalTexture(null);
        if (hairName) { mat.setName(cfg.hairMat).setExtras({ crease: 'solid-hair' }).setBaseColorFactor(HAIR); }
        else if (mname === 'MI_Superhero_Male') { mat.setName(cfg.skin).setMetallicRoughnessTexture(null).setRoughnessFactor(.6); keep = visibleBody; }
        else if (mname === 'MI_Eyes') { mat.setName('Batter.high-poly'); name = 'UBC_Eyes'; }
        else if (mname === 'MI_Hair_1') { mat.setName('Batter.eyebrow001').setExtras({ crease: 'solid-hair' }).setBaseColorFactor(BROW); name = 'UBC_Brows'; }
        const r = rebind(doc, prim, ubcSkin, roleSkin, keep, mname === 'MI_Superhero_Male' ? cfg.lod : undefined);
        ubcPrims.push(prim);
        const m = doc.createMesh(name).addPrimitive(prim);
        (parent ?? scene).addChild(doc.createNode(name).setMesh(m).setSkin(roleSkin));
        parts.push({ name, ...r, shift: +r.maxShift.toFixed(4) });
      }
    }
    // Drop the merged UBC scene graph (its skeleton, skin and empty meshes); the primitives now live in new meshes.
    for (const sn of srcNodes) { const tn = map.get(sn); tn?.getSkin()?.dispose(); tn?.getMesh()?.dispose(); tn?.dispose(); }
    for (const ss of src.getRoot().listScenes()) map.get(ss)?.dispose();
  }
  const bodyPrim = ubcPrims.find(p => p.getMaterial().getName() === cfg.skin);
  const newHead = headBox(bodyPrim, roleNames);
  const headJoint = inv(ibms(roleSkin)[roleNames.indexOf('Head')]).slice(12, 15);
  // One scale for all axes keeps the face's proportions (per-axis fitting made faces long and narrow).
  const uniform = oldHead ? Math.min(1.05, Math.max(.85, oldHead.size.reduce((t, o, a) => t + o / newHead.size[a], 0) / 3)) : 1;
  const headScale = [uniform, uniform, uniform];
  // Match the old head's bounds: scale about the joint, then line up the centres (the UBC skull sat higher).
  const centre = (b, sc) => b.lo.map((l, a) => headJoint[a] + sc[a] * ((l + b.hi[a]) / 2 - headJoint[a]));
  const headOffset = oldHead ? centre(oldHead, [1, 1, 1]).map((c, a) => c - centre(newHead, headScale)[a]) : [0, 0, 0];
  for (const p of ubcPrims) fitHead(p, roleNames, headJoint, headScale, headOffset);
  const oldNeck = oldBody && headBox(oldBody, roleNames, 'neck_01'), newNeck = headBox(bodyPrim, roleNames, 'neck_01');
  const neckJoint = inv(ibms(roleSkin)[roleNames.indexOf('neck_01')]).slice(12, 15);
  // The tighter horizontal ratio for both axes: the old neck's x bounds include the trapezius, so x alone barely narrows.
  const neckRatio = oldNeck && isFinite(newNeck.size[0]) ? Math.min(1, Math.max(.7, Math.min(oldNeck.size[0] / newNeck.size[0], oldNeck.size[2] / newNeck.size[2]))) : 1;
  const neckScale = [neckRatio, 1, neckRatio];
  fitNeck(bodyPrim, roleNames, neckJoint, neckScale);
  const live = root.listMeshes().flatMap(m => m.listPrimitives());
  const stale = live.filter(p => p.getMaterial() === oldSkin);
  if (oldSkin && stale.length) throw new Error(`${role}: old skin still used by ${stale.length} live primitives`);
  oldSkin?.dispose();
  // One buffer: the UBC files brought their own.
  const [buffer, ...extra] = root.listBuffers();
  for (const a of root.listAccessors()) a.setBuffer(buffer);
  extra.forEach(b => b.dispose());
  // Write without meshopt: re-encoding would quantize skinned positions. KTX2 kit textures stay as they are.
  root.listExtensionsUsed().find(e => e.extensionName === 'EXT_meshopt_compression')?.dispose();
  await doc.transform(dedup({ propertyTypes: [PropertyType.TEXTURE, PropertyType.ACCESSOR] }), prune({ keepLeaves: true, keepAttributes: true }));
  if (root.listScenes().length > 1) throw new Error(`${role}: extra scenes`);
  await io.write(path.join(out, `${role}.glb`), doc);
  const tris = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
  report[role] = { removed, headScale: headScale.map(v => +v.toFixed(3)), headOffset: headOffset.map(v => +v.toFixed(4)), neckScale: neckScale.map(v => +v.toFixed(3)), oldHead: oldHead?.size.map(v => +v.toFixed(3)), newHead: newHead.size.map(v => +v.toFixed(3)), parts, tris, joints: roleSkin.listJoints().length, clips: root.listAnimations().length, bytes: fs.statSync(path.join(out, `${role}.glb`)).size };
  console.log(role, JSON.stringify(report[role]));
}
fs.writeFileSync(path.join(out, 'ubc_report.json'), JSON.stringify(report, null, 1));
