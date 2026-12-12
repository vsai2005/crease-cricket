// Copy the animation clips of one GLB into another, matching animated nodes by name. Used when a Blender re-bake loses
// the KTX2 textures (Blender cannot decode KHR_texture_basisu): keep the shipped, textured model and take only the new
// clips. Both files must be uncompressed geometry (no meshopt / Draco); keyframes are copied as plain accessors.
// Usage: node tools/transplant_anims.mjs <textured.glb> <clips.glb> <out.glb>
import { readFileSync, writeFileSync } from 'node:fs';

const [target, source, out] = process.argv.slice(2);
if (!out) { console.error('usage: transplant_anims.mjs <textured.glb> <clips.glb> <out.glb>'); process.exit(2); }

function parse(path) {
  const b = readFileSync(path);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
  let off = 12, json = null, bin = Buffer.alloc(0);
  while (off < b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4), data = b.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8')); else if (type === 0x004e4942) bin = Buffer.from(data);
    off += 8 + len;
  }
  return { json, bin };
}
const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, DIM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

const t = parse(target), s = parse(source);
for (const g of [t, s]) for (const e of g.json.extensionsRequired ?? []) if (/meshopt|draco/i.test(e)) throw new Error(`compressed geometry (${e}) is not supported`);
const byName = new Map(t.json.nodes.map((n, i) => [n.name, i]));
const chunks = [t.bin];
let binLength = t.bin.length;
const pad4 = () => { const p = (4 - (binLength % 4)) % 4; if (p) { chunks.push(Buffer.alloc(p)); binLength += p; } };
const copyAccessor = i => {
  const a = s.json.accessors[i], bv = s.json.bufferViews[a.bufferView];
  if (bv.byteStride && bv.byteStride !== COMP[a.componentType] * DIM[a.type]) throw new Error('strided animation data');
  const size = COMP[a.componentType] * DIM[a.type] * a.count, start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  pad4();
  const data = s.bin.subarray(start, start + size);
  t.json.bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: size });
  chunks.push(Buffer.from(data)); binLength += size;
  const { bufferView, byteOffset, ...rest } = a; void bufferView; void byteOffset;
  t.json.accessors.push({ ...rest, bufferView: t.json.bufferViews.length - 1 });
  return t.json.accessors.length - 1;
};
const animations = [];
for (const anim of s.json.animations ?? []) {
  const samplers = anim.samplers.map(sp => ({ ...sp, input: copyAccessor(sp.input), output: copyAccessor(sp.output) }));
  const channels = anim.channels.map(c => {
    const name = s.json.nodes[c.target.node].name, node = byName.get(name);
    if (node === undefined) throw new Error(`${anim.name}: no node "${name}" in ${target}`);
    return { ...c, target: { ...c.target, node } };
  });
  animations.push({ ...anim, samplers, channels });
}
// Old clips' accessors stay in the buffer unused (harmless); replace the animation list.
t.json.animations = animations;
pad4();
const bin = Buffer.concat(chunks);
t.json.buffers[0].byteLength = bin.length;
let json = Buffer.from(JSON.stringify(t.json), 'utf8');
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([header, jh, json, bh, bin]); glb.writeUInt32LE(glb.length, 8);
writeFileSync(out, glb);
console.log(`${out}: ${animations.length} clips (${animations.map(a => a.name).join(', ')}), ${(glb.length / 1048576).toFixed(2)} MB`);
