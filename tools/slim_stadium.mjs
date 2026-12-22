/**
 * Two small files out of public/assets/stadium.glb, for phones:
 *   stadium_phone.glb  everything but the 226,560 triangles of single seats (a phone paints its seats), with the
 *                      lightmap at half its width and height
 *   stadium_seats.glb  those seats alone, fetched only when a phone is set to better graphics
 * Nothing is recompressed: meshes are copied as they are, and the smaller lightmap is the big one without its first level.
 * Run: node tools/slim_stadium.mjs [--check]
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const ASSETS = new URL('../public/assets/', import.meta.url), SOURCE = 'stadium.glb', SEATS = 'Seats', LIGHTMAP = 'StadiumLight';
const pad = (n, to = 4) => (n + to - 1) & ~(to - 1);

export function readGlb(bytes) {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), json = view.readUInt32LE(12);
  if (view.readUInt32LE(0) !== 0x46546c67 || view.readUInt32LE(4) !== 2) throw new Error('Not a glTF 2 binary');
  return { gltf: JSON.parse(view.subarray(20, 20 + json).toString()), bin: view.subarray(28 + json, 28 + json + view.readUInt32LE(20 + json)) };
}

export function writeGlb(gltf, bin) {
  const text = Buffer.from(JSON.stringify(gltf)), json = Buffer.concat([text, Buffer.alloc(pad(text.length) - text.length, 0x20)]), body = Buffer.concat([bin, Buffer.alloc(pad(bin.length) - bin.length)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + body.length, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(body.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, json, mid, body]);
}

/** A KTX2 picture without its `drop` largest levels. Every level is packed on its own, so the rest stay as they are. */
export function dropLevels(ktx, drop) {
  const u32 = i => ktx.readUInt32LE(i), levels = u32(40), scheme = u32(44);
  if (scheme === 1) throw new Error('BasisLZ levels share data and cannot be dropped');
  if (drop >= levels) throw new Error(`Only ${levels} levels`);
  const left = levels - drop, info = [u32(48), u32(52), u32(56), u32(60)], indexAt = 80, from = Array.from({ length: left }, (_, i) => {
    const at = indexAt + (i + drop) * 24; return { offset: Number(ktx.readBigUInt64LE(at)), size: Number(ktx.readBigUInt64LE(at + 8)), full: ktx.readBigUInt64LE(at + 16) };
  });
  const head = Buffer.from(ktx.subarray(0, indexAt + left * 24)), shift = drop * 24;
  head.writeUInt32LE(Math.max(1, u32(20) >> drop), 20); head.writeUInt32LE(Math.max(1, u32(24) >> drop), 24); head.writeUInt32LE(left, 40);
  head.writeUInt32LE(info[0] - shift, 48); if (info[3]) head.writeUInt32LE(info[2] - shift, 56);
  const describe = ktx.subarray(info[0], info[0] + info[1]), notes = ktx.subarray(info[2], info[2] + info[3]);
  const parts = [head, describe, notes]; let at = head.length + describe.length + notes.length;
  // Smallest level first, as the format asks. Packed levels need no alignment.
  for (let i = left - 1; i >= 0; i--) { const { offset, size, full } = from[i]; head.writeBigUInt64LE(BigInt(at), indexAt + i * 24); head.writeBigUInt64LE(BigInt(size), indexAt + i * 24 + 8); head.writeBigUInt64LE(full, indexAt + i * 24 + 16); parts.push(ktx.subarray(offset, offset + size)); at += size; }
  return Buffer.concat(parts);
}

/** The file with only the nodes that `keep` accepts, and nothing that no longer belongs to one. */
export function subset({ gltf, bin }, keep, image = (_, bytes) => bytes) {
  const out = structuredClone(gltf), used = { meshes: new Map(), materials: new Map(), textures: new Map(), images: new Map(), samplers: new Map(), accessors: new Map(), bufferViews: new Map() };
  const take = (kind, i) => { const m = used[kind]; if (!m.has(i)) m.set(i, m.size); return m.get(i); };
  const nodes = gltf.nodes.filter(keep).map(n => { if (n.children) throw new Error('Only flat scenes'); return { ...n, mesh: take('meshes', n.mesh) }; });
  const textures = value => { // every { index, … } that points at a texture
    if (Array.isArray(value)) return value.map(textures);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /texture$/i.test(k) && Number.isInteger(v?.index) ? { ...textures(v), index: take('textures', v.index) } : textures(v)]));
  };
  const list = (kind, change) => { const done = []; for (const [i] of used[kind]) done.push(change(gltf[kind][i], i)); return done; };
  out.nodes = nodes; out.scenes = [{ ...gltf.scenes[0], nodes: nodes.map((_, i) => i) }];
  out.meshes = list('meshes', m => ({ ...m, primitives: m.primitives.map(p => ({ ...p, material: take('materials', p.material), indices: take('accessors', p.indices), attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, take('accessors', v)])) })) }));
  out.materials = list('materials', textures);
  out.textures = list('textures', t => { const basis = t.extensions?.KHR_texture_basisu; return { ...t, ...(t.sampler !== undefined && { sampler: take('samplers', t.sampler) }), ...(t.source !== undefined && { source: take('images', t.source) }), ...(basis && { extensions: { ...t.extensions, KHR_texture_basisu: { ...basis, source: take('images', basis.source) } } }) }; });
  out.samplers = list('samplers', s => s);
  out.accessors = list('accessors', a => { if (a.sparse) throw new Error('Sparse accessors'); return { ...a, bufferView: take('bufferViews', a.bufferView) }; });
  const pictures = new Map(); out.images = list('images', im => { const view = take('bufferViews', im.bufferView); pictures.set(im.bufferView, im); return { ...im, bufferView: view }; });
  const body = []; let at = 0, spare = 0;
  const put = bytes => { const start = at; body.push(bytes, Buffer.alloc(pad(bytes.length, 8) - bytes.length)); at = pad(at + bytes.length, 8); return start; };
  out.bufferViews = list('bufferViews', (v, i) => {
    const packed = v.extensions?.EXT_meshopt_compression;
    if (packed) { const from = packed.byteOffset ?? 0, start = put(bin.subarray(from, from + packed.byteLength)), empty = spare; spare = pad(spare + v.byteLength, 8); return { ...v, byteOffset: empty, extensions: { ...v.extensions, EXT_meshopt_compression: { ...packed, byteOffset: start } } }; }
    const from = v.byteOffset ?? 0, raw = bin.subarray(from, from + v.byteLength), bytes = pictures.has(i) ? image(pictures.get(i), raw) : raw;
    return { ...v, byteOffset: put(bytes), byteLength: bytes.length };
  });
  out.buffers = gltf.buffers.map((b, i) => ({ ...b, byteLength: i === 0 ? at : spare }));
  for (const kind of ['textures', 'images', 'samplers']) if (!out[kind].length) delete out[kind];
  if (!out.images) for (const k of ['extensionsUsed', 'extensionsRequired']) if (out[k]) out[k] = out[k].filter(e => e !== 'KHR_texture_basisu');
  return writeGlb(out, Buffer.concat(body));
}

export function slim(source) {
  const file = readGlb(source);
  return {
    'stadium_phone.glb': subset(file, n => n.name !== SEATS, (im, bytes) => im.name === LIGHTMAP ? dropLevels(bytes, 1) : bytes),
    'stadium_seats.glb': subset(file, n => n.name === SEATS),
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const check = process.argv.includes('--check'); let same = true;
  for (const [name, bytes] of Object.entries(slim(readFileSync(new URL(SOURCE, ASSETS))))) {
    if (check) { const ok = readFileSync(new URL(name, ASSETS)).equals(bytes); same &&= ok; console.log(name, ok ? 'is up to date' : 'DIFFERS'); }
    else { writeFileSync(new URL(name, ASSETS), bytes); console.log(name, bytes.length, createHash('sha256').update(bytes).digest('hex')); }
  }
  if (!same) process.exitCode = 1;
}
