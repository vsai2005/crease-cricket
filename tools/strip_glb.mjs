// Usage: node tools/strip_glb.mjs <original.glb> <optimized.glb>
// Reads a self-contained, uncompressed character GLB. The original is never overwritten.
import { readFileSync, writeFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { read as readKtx, write as writeKtx } from 'three/addons/libs/ktx-parse.module.js';

const MESHOPT = 'EXT_meshopt_compression';
const TRANSLATION_TOLERANCE = 0.0005;
const ROTATION_TOLERANCE = 0.05 * Math.PI / 180;
const UNIT_SCALE_EPSILON = 1e-5; // Noise from the baked float32 transforms.
const DEFAULT_POSE = { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
const IMAGE_EXTENSIONS = ['KHR_texture_basisu', 'EXT_texture_webp', 'EXT_texture_avif'];
const SUPPORTED_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, 'KHR_texture_transform']);
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const align = size => Math.ceil(size / 4) * 4;

function readGlb(bytes) {
  if (bytes.length < 28 || bytes.toString('ascii', 0, 4) !== 'glTF'
      || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error('Expected a GLB 2.0 file');
  }
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  if (jsonEnd + 8 > bytes.length || bytes.toString('ascii', 16, 20) !== 'JSON'
      || bytes.readUInt32LE(jsonEnd + 4) !== 0x004e4942
      || jsonEnd + 8 + bytes.readUInt32LE(jsonEnd) !== bytes.length) {
    throw new Error('Expected JSON and BIN chunks');
  }
  const doc = JSON.parse(bytes.subarray(20, jsonEnd));
  const bin = bytes.subarray(jsonEnd + 8);
  if (doc.buffers?.length !== 1 || doc.buffers[0].uri || align(doc.buffers[0].byteLength) !== bin.length) {
    throw new Error('Expected one embedded buffer');
  }
  for (const extension of new Set([...(doc.extensionsUsed ?? []), ...(doc.extensionsRequired ?? [])])) {
    if (!SUPPORTED_EXTENSIONS.has(extension)) throw new Error(`Unsupported input extension: ${extension}`);
  }
  const data = doc.bufferViews.map(view => {
    const start = view.byteOffset ?? 0;
    const end = start + view.byteLength;
    if (view.buffer !== 0 || start < 0 || end > doc.buffers[0].byteLength) throw new Error('Invalid buffer view');
    return bin.subarray(start, end);
  });
  return { doc, data };
}

function writeGlb(doc, bin) {
  const json = Buffer.from(JSON.stringify(doc));
  const binStart = 28 + align(json.length);
  const bytes = Buffer.alloc(binStart + align(bin.length));
  bytes.write('glTF');
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(align(json.length), 12);
  bytes.write('JSON', 16);
  bytes.fill(0x20, 20, binStart - 8);
  json.copy(bytes, 20);
  bytes.writeUInt32LE(align(bin.length), binStart - 8);
  bytes.writeUInt32LE(0x004e4942, binStart - 4);
  bin.copy(bytes, binStart);
  return bytes;
}

function readTrack(doc, data, index, type) {
  const accessor = doc.accessors[index];
  if (accessor.type !== type || accessor.componentType !== 5126 || accessor.normalized || accessor.sparse) {
    throw new Error(`Unsupported animation accessor: ${index}`);
  }
  const width = TYPE_WIDTH[type];
  const view = doc.bufferViews[accessor.bufferView];
  const start = accessor.byteOffset ?? 0;
  const stride = view.byteStride ?? width * 4;
  const raw = data[accessor.bufferView];
  return Array.from({ length: accessor.count }, (_, key) =>
    Array.from({ length: width }, (_, component) => raw.readFloatLE(start + key * stride + component * 4)));
}

const vectorError = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));
const scaleError = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
const rotationError = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));

// Bound the quaternion chord error between samples. For slerp the second derivative
// has norm equal to the squared half-angle swept over a unit parameter interval.
function rotationIntervalFits(actualStart, actualEnd, fittedStart, fittedEnd, actualAngle, fittedAngle) {
  const actualSign = Math.sign(actualStart.dot(actualEnd)) || 1;
  const fittedSign = Math.sign(fittedStart.dot(fittedEnd)) || 1;
  const startSign = Math.sign(actualStart.dot(fittedStart)) || 1;
  if (actualEnd.dot(fittedEnd) * actualSign * fittedSign * startSign < 0) return false;
  const maxChord = 2 * Math.sin(ROTATION_TOLERANCE / 4);
  const pending = [[0, 1, actualStart, actualEnd, fittedStart, fittedEnd]];
  while (pending.length) {
    const [left, right, a0, a1, b0, b1] = pending.pop();
    const endError = Math.max(rotationError(a0, b0), rotationError(a1, b1));
    if (endError > ROTATION_TOLERANCE) return false;
    const width = right - left;
    const curvature = (actualAngle ** 2 + fittedAngle ** 2) * width ** 2 / 8;
    if (2 * Math.sin(endError / 4) + curvature <= maxChord) continue;
    // A borderline interval may retain its original key instead of subdividing indefinitely.
    if (width <= 1 / 32) return false;
    const mid = (left + right) / 2;
    const a = actualStart.clone().slerp(actualEnd, mid).normalize();
    const b = fittedStart.clone().slerp(fittedEnd, mid).normalize();
    pending.push([left, mid, a0, a, b0, b], [mid, right, a, a1, b, b1]);
  }
  return true;
}

function reduceLinear(times, values, path, translationLimit) {
  const rotation = path === 'rotation';
  const tolerance = rotation ? ROTATION_TOLERANCE : translationLimit;
  const error = rotation ? rotationError : vectorError;
  const keep = new Set([0, times.length - 1]);
  const pending = [[0, times.length - 1]];
  while (pending.length) {
    const [first, last] = pending.pop();
    if (last - first < 2) continue;
    const start = values[first], end = values[last];
    const duration = times[last] - times[first];
    let split = first + 1, maxError = 0;
    let fitted = start;
    let bounded = true;
    const fittedAngle = rotation ? rotationError(start, end) / 2 : 0;
    for (let i = first + 1; i <= last; i++) {
      const ratio = (times[i] - times[first]) / duration;
      const next = rotation ? start.clone().slerp(end, ratio).normalize()
        : start.map((value, axis) => value + ratio * (end[axis] - value));
      const deviation = error(values[i], next);
      if (deviation > maxError) {
        maxError = deviation;
        if (i < last) split = i;
      }
      if (rotation && bounded && maxError <= tolerance) {
        const actualAngle = rotationError(values[i - 1], values[i]) / 2;
        const intervalAngle = fittedAngle * (times[i] - times[i - 1]) / duration;
        bounded = rotationIntervalFits(values[i - 1], values[i], fitted, next, actualAngle, intervalAngle);
      }
      fitted = next;
    }
    if (maxError > tolerance || !bounded) {
      keep.add(split);
      pending.push([first, split], [split, last]);
    }
  }
  return [...keep].sort((a, b) => a - b);
}

// Rebuild every live animation accessor, including those packed together with obsolete keys.
// Intern identical streams and group the other streams by element width for compression.
function animationStorage(doc, data) {
  const groups = new Map();
  const interned = new Map();
  return {
    store(values, type) {
      const width = TYPE_WIDTH[type] * 4;
      const bytes = Buffer.alloc(values.length * width);
      values.forEach((value, i) => value.forEach((n, c) => bytes.writeFloatLE(n, i * width + c * 4)));
      const signature = `${type}:${bytes.toString('base64')}`;
      if (interned.has(signature)) return interned.get(signature);
      if (!groups.has(width)) {
        groups.set(width, { index: doc.bufferViews.length, chunks: [], byteLength: 0 });
        doc.bufferViews.push({ buffer: 0, byteLength: 0 });
      }
      const group = groups.get(width);
      const accessor = { bufferView: group.index, byteOffset: group.byteLength, componentType: 5126, count: values.length, type };
      if (type === 'SCALAR') {
        accessor.min = values[0];
        accessor.max = values.at(-1);
      }
      group.chunks.push(bytes);
      group.byteLength += bytes.length;
      const index = doc.accessors.push(accessor) - 1;
      interned.set(signature, index);
      return index;
    },
    finish() {
      for (const { index, chunks, byteLength } of groups.values()) {
        data[index] = Buffer.concat(chunks, byteLength);
        doc.bufferViews[index].byteLength = byteLength;
      }
    },
  };
}

// Apply once to the unstripped HQ bake. The exported clavicles are constant,
// often just two keys, while the upper arms have a full 30 Hz sample grid.
function relaxKeeper(tracks, rise) {
  for (const side of ['l', 'r']) {
    const rotation = name => tracks.find(t => t.path === 'rotation' && t.node.name === name + '_' + side);
    const clavicle = rotation('clavicle'), arm = rotation('upperarm');
    const rest = new Quaternion(...clavicle.values[0]).normalize();
    if (!clavicle.values.every(v => rest.angleTo(new Quaternion(...v).normalize()) < .001))
      throw new Error('Expected stationary keeper clavicles');
    clavicle.times = arm.times;
    clavicle.interpolation = 'LINEAR';
    clavicle.values = arm.times.map((time, i) => {
      const t = time / arm.times.at(-1);
      const weight = rise ? 1 - t*t*(3 - 2*t) : 1;
      const lowered = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1),
        (side === 'l' ? -.32 : .32) * weight).multiply(rest);
      // Counter-rotate the humerus so the palms keep their cupped orientation.
      arm.values[i] = lowered.clone().invert().multiply(rest).multiply(new Quaternion(...arm.values[i])).normalize().toArray();
      return lowered.toArray();
    });
  }
}

function resample(doc, data) {
  const metrics = { channelsRemoved: 0, keysRemoved: 0 };
  const storage = animationStorage(doc, data);
  const parents = new Map(doc.nodes.flatMap((node, i) => (node.children ?? []).map(child => [child, i])));
  for (const clip of doc.animations ?? []) {
    const tracks = clip.channels.map(channel => {
      const sampler = clip.samplers[channel.sampler];
      const { node: nodeIndex, path } = channel.target;
      const node = doc.nodes[nodeIndex];
      const interpolation = sampler.interpolation ?? 'LINEAR';
      if (!DEFAULT_POSE[path] || !node || node.matrix || !['LINEAR', 'STEP'].includes(interpolation)) {
        throw new Error(`Unsupported animation channel in ${clip.name}: ${path} / ${interpolation}`);
      }
      const type = path === 'rotation' ? 'VEC4' : 'VEC3';
      const times = readTrack(doc, data, sampler.input, 'SCALAR').map(([time]) => time);
      const values = readTrack(doc, data, sampler.output, type);
      if (times.length !== values.length || !times.length || times.some((t, i) => i && t <= times[i - 1])) {
        throw new Error(`Invalid animation keys in ${clip.name}`);
      }
      return { channel, node, nodeIndex, path, type, interpolation, times, values };
    });
    if (extra[0] === '--keeper' && ['Keep_Crouch', 'Keep_Rise'].includes(clip.name))
      relaxKeeper(tracks, clip.name === 'Keep_Rise');
    const scaleByNode = new Map(tracks.filter(track => track.path === 'scale').map(track => [
      track.nodeIndex, Math.max(...track.values.flat().map(Math.abs)),
    ]));
    const start = Math.min(...tracks.map(track => track.times[0]));
    const end = Math.max(...tracks.map(track => track.times.at(-1)));
    for (const track of tracks) {
      const { node, nodeIndex, path, interpolation, times, values } = track;
      const rotation = path === 'rotation';
      const samples = rotation ? values.map(value => new Quaternion(...value).normalize()) : values;
      const rest = node[path] ?? DEFAULT_POSE[path];
      const restValue = rotation ? new Quaternion(...rest).normalize() : rest;
      const error = rotation ? rotationError : path === 'scale' ? scaleError : vectorError;
      const bindEpsilon = path === 'scale' ? UNIT_SCALE_EPSILON : 1e-7;
      track.drop = samples.every(value => error(value, restValue) <= bindEpsilon);
      // Leaving a non-unit rest scale in place would change a unit-scale animation.
      if (path === 'scale' && scaleError(rest, DEFAULT_POSE.scale) <= UNIT_SCALE_EPSILON
          && values.every(value => scaleError(value, DEFAULT_POSE.scale) <= UNIT_SCALE_EPSILON)) {
        track.drop = true;
      }
      if (track.drop) continue;
      if (interpolation === 'STEP') {
        track.keys = [0];
        for (let i = 1; i < times.length; i++) {
          if (i === times.length - 1 || error(samples[i], samples[track.keys.at(-1)]) > (rotation ? 1e-7 : 0)) {
            track.keys.push(i);
          }
        }
      } else if (rotation) {
        track.keys = reduceLinear(times, samples, path, TRANSLATION_TOLERANCE);
      } else if (path === 'translation') {
        // Convert the local translation error to an upper bound in metres after parent scales.
        let parentScale = 1;
        for (let parent = parents.get(nodeIndex); parent !== undefined; parent = parents.get(parent)) {
          const ancestor = doc.nodes[parent];
          if (ancestor.matrix) throw new Error('Animated nodes with matrix ancestors are unsupported');
          parentScale *= Math.max(1, scaleByNode.get(parent) ?? 1, ...((ancestor.scale ?? [1]).map(Math.abs)));
        }
        track.keys = reduceLinear(times, samples, path, TRANSLATION_TOLERANCE / parentScale);
      }
    }
    // A clip's duration is implicit in its inputs. Keep an endpoint track when necessary.
    for (const matches of [track => track.times[0] === start, track => track.times.at(-1) === end]) {
      if (!tracks.some(track => !track.drop && matches(track))) tracks.find(matches).drop = false;
    }
    clip.channels = [];
    clip.samplers = [];
    for (const { channel, drop, keys, times, values, type, interpolation } of tracks) {
      if (drop) {
        metrics.channelsRemoved++;
        metrics.keysRemoved += times.length;
        continue;
      }
      const kept = keys ?? times.map((_, i) => i);
      metrics.keysRemoved += times.length - kept.length;
      clip.channels.push({ ...channel, sampler: clip.samplers.length });
      clip.samplers.push({
        input: storage.store(kept.map(i => [times[i]]), 'SCALAR'),
        output: storage.store(kept.map(i => values[i]), type),
        interpolation,
      });
    }
  }
  storage.finish();
  return metrics;
}

function ref(owner, key) {
  return owner?.[key] === undefined ? [] : [[owner, key]];
}

function compact(doc, table, references) {
  const kept = new Set(references.map(([owner, key]) => owner[key]));
  const mapping = new Map();
  const rows = (doc[table] ?? []).filter((_, index) => {
    if (!kept.has(index)) return false;
    mapping.set(index, mapping.size);
    return true;
  });
  for (const [owner, key] of references) {
    if (!mapping.has(owner[key])) throw new Error(`Invalid ${table} reference: ${owner[key]}`);
    owner[key] = mapping.get(owner[key]);
  }
  if (rows.length) doc[table] = rows;
  else delete doc[table];
  return [...mapping.keys()];
}

function stripUnused(doc, data) {
  const primitives = (doc.meshes ?? []).flatMap(mesh => mesh.primitives);
  compact(doc, 'materials', primitives.flatMap(p => ref(p, 'material')));
  const slots = (doc.materials ?? []).flatMap(mat => [
    mat.normalTexture, mat.occlusionTexture, mat.emissiveTexture,
    mat.pbrMetallicRoughness?.baseColorTexture, mat.pbrMetallicRoughness?.metallicRoughnessTexture,
  ]);
  compact(doc, 'textures', slots.flatMap(info => ref(info, 'index')));
  const textures = doc.textures ?? [];
  compact(doc, 'samplers', textures.flatMap(t => ref(t, 'sampler')));
  compact(doc, 'images', textures.flatMap(t => [
    ...ref(t, 'source'), ...IMAGE_EXTENSIONS.flatMap(extension => ref(t.extensions?.[extension], 'source')),
  ]));

  compact(doc, 'accessors', [
    ...primitives.flatMap(p => [
      ...ref(p, 'indices'),
      ...[p.attributes, ...(p.targets ?? [])].flatMap(attrs => Object.keys(attrs).map(key => [attrs, key])),
    ]),
    ...(doc.skins ?? []).flatMap(s => ref(s, 'inverseBindMatrices')),
    ...(doc.animations ?? []).flatMap(a => a.samplers.flatMap(s => [...ref(s, 'input'), ...ref(s, 'output')])),
  ]);
  const indices = compact(doc, 'bufferViews', [
    ...(doc.accessors ?? []).flatMap(a => [
      ...ref(a, 'bufferView'), ...ref(a.sparse?.indices, 'bufferView'), ...ref(a.sparse?.values, 'bufferView'),
    ]),
    ...(doc.images ?? []).flatMap(i => ref(i, 'bufferView')),
  ]);
  return indices.map(index => data[index]);
}

function packedBin(doc, data, encoder) {
  const imageViews = new Set((doc.images ?? []).map(image => image.bufferView));
  const widths = doc.bufferViews.map(() => new Set());
  for (const a of doc.accessors ?? []) {
    if (a.bufferView !== undefined) widths[a.bufferView].add(COMPONENT_BYTES[a.componentType] * TYPE_WIDTH[a.type]);
    // Sparse views have their own element widths, so keep their bytes verbatim.
    if (a.sparse) {
      imageViews.add(a.sparse.indices.bufferView);
      imageViews.add(a.sparse.values.bufferView);
    }
  }
  const chunks = [];
  let size = 0;
  let decodedSize = 0;
  let compressedViews = 0;
  for (const [index, view] of doc.bufferViews.entries()) {
    const raw = data[index];
    const elementWidths = widths[index];
    const stride = view.byteStride ?? (elementWidths.size === 1 ? [...elementWidths][0] : 0);
    const mode = view.target === 34963 ? 'INDICES' : 'ATTRIBUTES';
    const encodableStride = mode === 'INDICES' ? stride === 2 || stride === 4
      : stride >= 4 && stride <= 256 && stride % 4 === 0;
    let payload = raw;
    if (encoder && !imageViews.has(index) && encodableStride && raw.length % stride === 0) {
      const count = raw.length / stride;
      const encoded = Buffer.from(encoder.encodeGltfBuffer(raw, count, stride, mode));
      // Allow for the extra per-view JSON and four-byte alignment.
      if (align(encoded.length) + 120 < raw.length) {
        const decoded = Buffer.alloc(raw.length);
        MeshoptDecoder.decodeGltfBuffer(decoded, count, stride, encoded, mode);
        if (!decoded.equals(raw)) throw new Error(`Meshopt round-trip changed buffer view ${index}`);
        view.extensions = { [MESHOPT]: { buffer: 0, byteOffset: size, byteLength: encoded.length, byteStride: stride, count, mode } };
        view.buffer = 1;
        view.byteOffset = decodedSize;
        decodedSize += align(raw.length);
        payload = encoded;
        compressedViews++;
      }
    }
    if (view.buffer === 0) view.byteOffset = size;
    chunks.push(payload, Buffer.alloc(align(payload.length) - payload.length));
    size += align(payload.length);
  }
  doc.buffers[0].byteLength = size;
  if (compressedViews) {
    doc.buffers.push({ byteLength: decodedSize, extensions: { [MESHOPT]: { fallback: true } } });
    (doc.extensionsUsed ??= []).push(MESHOPT);
    (doc.extensionsRequired ??= []).push(MESHOPT);
  }
  return { bin: Buffer.concat(chunks, size), compressedViews };
}

const [source, target, ...extra] = process.argv.slice(2);
if (!source || !target || extra.length > 1 || (extra.length && extra[0] !== '--keeper'))
  throw new Error('Usage: node tools/strip_glb.mjs <original.glb> <optimized.glb> [--keeper]');
const input = readFileSync(source);
const { doc, data } = readGlb(input);
// The HQ masters have a noisy 1K roughness mask. Keep the filtered 512 level
// and its entire mip chain, retaining full resolution for pores and diffuse.
for (const image of doc.images ?? []) {
  // The keeper also carries every fielding clip. Use the filtered pore map
  // on this actor to keep the full cloth atlas within the 6 MB target.
  const keeperNormal = extra[0] === '--keeper' && image.name === 'Batter_Skin_n';
  if (image.mimeType !== 'image/ktx2' || (!keeperNormal && image.name !== 'Batter_Skin_r')) continue;
  const tex = readKtx(data[image.bufferView]);
  if (tex.pixelWidth !== 1024 || tex.pixelHeight !== 1024 || tex.levels.length !== 11 || tex.globalData) continue;
  tex.levels.shift();
  tex.levelCount = tex.levels.length;
  tex.pixelWidth = tex.pixelHeight = 512;
  const bytes = Buffer.from(writeKtx(tex));
  const result = readKtx(bytes);
  if (result.levels.length !== 10 || result.levels.some((l, i) =>
    !Buffer.from(l.levelData).equals(tex.levels[i].levelData))) throw new Error('Skin mip chain changed');
  data[image.bufferView] = bytes;
  doc.bufferViews[image.bufferView].byteLength = bytes.length;
}
const originalAccessors = doc.accessors.length;
const originalViews = doc.bufferViews.length;
const metrics = resample(doc, data);
const liveData = stripUnused(doc, data);
let encoder;
try {
  ({ MeshoptEncoder: encoder } = await import('meshoptimizer/encoder'));
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  console.warn('Meshopt encoder unavailable. Repacking without compression.');
}
if (encoder) await Promise.all([encoder.ready, MeshoptDecoder.ready]);
const { bin, compressedViews } = packedBin(doc, liveData, encoder);
const output = writeGlb(doc, bin);
if (output.length > 12 * 1024 * 1024) throw new Error(`Output exceeds the 12 MiB character budget: ${target}`);
const result = output.length < input.length ? output : input;
writeFileSync(target, result, { flag: 'wx' });
console.log(JSON.stringify({
  source, target, before: input.length, after: result.length, ...metrics, compressedViews,
  accessors: [originalAccessors, doc.accessors.length], bufferViews: [originalViews, doc.bufferViews.length],
}));
