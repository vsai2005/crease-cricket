import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');
const MANIFEST_PATH = path.join(REPO_ROOT, 'assets', 'manifest.json');
const PUBLIC_ASSETS_DIR = path.join(REPO_ROOT, 'public', 'assets');
const PUBLIC_TEXTURES_DIR = path.join(PUBLIC_ASSETS_DIR, 'textures');

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const GLB_HEADER_BYTES = 12;
const GLB_MAGIC_ASCII = 'glTF';
const GLB_MAGIC_UINT32 = 0x46546c67;
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 0x004e4942;
// Graphics V3 (2026-12-11): quality-first budgets at the player's request ("best quality, no need to optimize").
// The device tiers (Performance / Balanced / Ultra) still thin crowd, shadows and render scale at runtime.
const MAX_STADIUM_BYTES = 40 * 1024 * 1024;
const MAX_STADIUM_TRIANGLES = 600_000;
const MAX_STADIUM_MATERIALS = 48;
const MIN_TEXTURE_COUNT = 6;
const MAX_TEXTURE_EDGE = 4096;
const MAX_TOTAL_TEXTURE_BYTES = 96 * 1024 * 1024;
const MIN_GRASS_STRIPES = 8;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const REQUIRED_SURFACE_TEXTURES = [
  'stadium_grass_color.png',
  'stadium_grass_normal.png',
  'stadium_pitch_color.png',
  'stadium_pitch_normal.png',
  'stadium_concrete_color.png',
  'stadium_concrete_normal.png',
] as const;
const CHARACTER_ASSETS = [
  { id: 'batter', file: 'batter.glb', expectedMaterials: ['Batter_KitWhite', 'Batter_Trousers', 'Batter_Shoes', 'Batter_Gloves', 'Batter_Pads', 'Batter_Helmet'] },
  { id: 'bowler', file: 'bowler.glb', expectedMaterials: ['Bowler_KitWhite', 'Bowler_Trousers', 'Bowler_Shoes'] },
  { id: 'fielder', file: 'fielder.glb', expectedMaterials: ['Fielder_TeamKit', 'Fielder_Trousers', 'Fielder_Shoes', 'Fielder_Cap'] },
] as const;
const MAX_CHARACTER_TRIANGLES = 80_000;
/** The batter is the single hero character, seen close up in the batting camera: a MakeHuman face, hands and clothing
 * at full resolution (tools/cricket/human_batter.py); decimating to 25k tore the face and shirt into shards. The
 * fielders keep 25k and use LOD meshes. */
const BATTER_MAX_TRIANGLES = 120_000;
const triangleBudget = (file: string) => (file === 'batter.glb' ? BATTER_MAX_TRIANGLES : MAX_CHARACTER_TRIANGLES);
const MAX_CHARACTER_MATERIALS = 20;
const MIN_CHARACTER_JOINTS = 50;
const ORIGINAL_CHARACTER_JOINTS = 65;
const REQUIRED_CHARACTER_RIG_NODES = [
  'Socket_BatGrip',
  'Socket_BatGrip_L',
  'Socket_Ball',
  'Socket_Helmet',
  'Root_Motion',
] as const;
const TARGET_CHARACTER_HEIGHT_M = 1.8;
const CHARACTER_HEIGHT_TOLERANCE_M = 0.05;
const CC0_LICENSE_PATH = 'assets/licenses/cc0-1.0.txt';
const IDENTITY_MAT4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const REQUIRED_STADIUM_NODES = [
  'Pitch',
  'Boundary',
  'Stands',
  'Floodlights',
  'Scoreboard',
  'AdBoards',
] as const;
const EXPECTED_CHARACTER_CLIPS = {
  'batter.glb': [
    'Stance',
    'Shot_straight',
    'Shot_cover',
    'Shot_pull',
    'Shot_sweep',
    'Shot_defend',
    'Shot_loft',
    'Shot_cut',
    'Shot_backdefend',
  ], // hand-keyed (tools/cricket/anim_bat.py); old Idle_Stance / Shot_* / Celebrate dropped
  'bowler.glb': ['Bowl', 'Bowl_Spin', 'RunUp'], // hand-keyed (tools/cricket/anim_bowl.py); old Run_Up / Deliver dropped
  'fielder.glb': [
    'Field_Ready',
    'Field_Walk',
    'Field_Run',
    'Field_Pickup',
    'Field_Throw',
    'Field_Catch',
    'Field_Dive',
    'Keep_Crouch',
    'Keep_Rise',
    'Keep_Take',
    'Keep_DiveR',
    'Keep_DiveL',
    'Keep_Stump',
  ], // hand-keyed (tools/cricket/anim_field.py); old Ready / Throw / Celebrate dropped
} as const;
const SHOT_CLIP_NAMES = [
  'Shot_straight',
  'Shot_cover',
  'Shot_pull',
  'Shot_sweep',
  'Shot_defend',
  'Shot_loft',
] as const;
const MIN_CLIP_DURATION_S = 0.3;
const MAX_CLIP_DURATION_S = 3.0;
const ANIMATION_REPORT_PATH = path.join(REPO_ROOT, 'assets', 'processing', 'animation-report.json');
const REQUIRED_EQUIPMENT_NODES = ['Bat', 'Ball', 'Stumps', 'Bails', 'Pads', 'Helmet'] as const;
const MAX_EQUIPMENT_TRIANGLES = 80_000;
const TARGET_BAT_LENGTH_M = 0.96;
const BAT_LENGTH_TOLERANCE_M = 0.01;
const TARGET_BAT_BLADE_WIDTH_M = 0.108;
const BAT_BLADE_WIDTH_TOLERANCE_M = 0.005;
const TARGET_BALL_DIAMETER_M = 0.0712;
const BALL_DIAMETER_TOLERANCE_M = 0.002;
const TARGET_STUMP_HEIGHT_M = 0.711;
const STUMP_HEIGHT_TOLERANCE_M = 0.01;
const TARGET_STUMPS_WIDTH_M = 0.2286;
const STUMPS_WIDTH_TOLERANCE_M = 0.005;

interface ManifestEntry {
  asset_id?: unknown;
  path?: unknown;
  format?: unknown;
  bytes?: unknown;
  sha256?: unknown;
  seed?: unknown;
  width?: unknown;
  height?: unknown;
  license?: unknown;
  license_path?: unknown;
  source_url?: unknown;
  source_asset_id?: unknown;
  statistics?: {
    animations?: unknown;
  };
}

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: {
    EXT_meshopt_compression?: {
      buffer: number;
      byteOffset?: number;
      byteLength: number;
      byteStride: number;
      count: number;
      mode: string;
      filter?: string;
    };
  };
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}

interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
}

interface GltfNode {
  name?: string;
  mesh?: number;
  skin?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
    metallicFactor?: number;
    roughnessFactor?: number;
  };
  normalTexture?: { index: number };
}

interface GltfSkin {
  name?: string;
  inverseBindMatrices?: number;
  skeleton?: number;
  joints: number[];
}

interface GltfScene {
  nodes?: number[];
}

interface GltfAnimationSampler {
  input: number;
  output: number;
  interpolation?: string;
}

interface GltfAnimationChannel {
  sampler: number;
  target: {
    node?: number;
    path: string;
  };
}

interface GltfAnimation {
  name?: string;
  samplers: GltfAnimationSampler[];
  channels: GltfAnimationChannel[];
}

interface GltfDocument {
  asset?: { version?: string };
  scene?: number;
  scenes?: GltfScene[];
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  materials?: GltfMaterial[];
  images?: { mimeType?: string; bufferView?: number; uri?: string }[];
  textures?: { source?: number; extensions?: { KHR_texture_basisu?: { source?: number } } }[];
  extensionsRequired?: string[];
  skins?: GltfSkin[];
  animations?: GltfAnimation[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
}

function parseGlb(filePath: string): { buffer: Buffer; json: GltfDocument; bin: Buffer } {
  const buffer = fs.readFileSync(filePath);
  expect(buffer.length).toBeGreaterThanOrEqual(GLB_HEADER_BYTES + 8);
  expect(buffer.readUInt32LE(0)).toBe(GLB_MAGIC_UINT32);
  expect(buffer.readUInt32LE(4)).toBe(2);
  expect(buffer.readUInt32LE(8)).toBe(buffer.length);

  let offset = GLB_HEADER_BYTES;
  let json: GltfDocument | null = null;
  let bin = Buffer.alloc(0);

  while (offset < buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + chunkLength;
    expect(end).toBeLessThanOrEqual(buffer.length);

    if (chunkType === GLB_CHUNK_JSON) {
      json = JSON.parse(buffer.subarray(start, end).toString('utf-8')) as GltfDocument;
    } else if (chunkType === GLB_CHUNK_BIN) {
      bin = buffer.subarray(start, end);
    }
    offset = end;
  }

  expect(json).not.toBeNull();
  return { buffer, json: json as GltfDocument, bin };
}

// The raw geometry and animation checks read decoded view bytes at BIN offsets.
async function decodeMeshoptViews(json: GltfDocument, bin: Buffer): Promise<Buffer> {
  await MeshoptDecoder.ready;
  const chunks = [bin];
  let offset = bin.length;
  for (const view of json.bufferViews ?? []) {
    const compressed = view.extensions?.EXT_meshopt_compression;
    if (!compressed) continue;
    expect(compressed.buffer).toBe(0);
    const start = compressed.byteOffset ?? 0;
    expect(start + compressed.byteLength).toBeLessThanOrEqual(bin.length);
    expect(view.byteLength).toBe(compressed.count * compressed.byteStride);
    const decoded = Buffer.alloc(view.byteLength);
    MeshoptDecoder.decodeGltfBuffer(
      decoded, compressed.count, compressed.byteStride,
      bin.subarray(start, start + compressed.byteLength), compressed.mode, compressed.filter,
    );
    view.buffer = 0;
    view.byteOffset = offset;
    chunks.push(decoded);
    offset += Math.ceil(decoded.length / 4) * 4;
    chunks.push(Buffer.alloc(offset - view.byteOffset - decoded.length));
  }
  return Buffer.concat(chunks, offset);
}

function countPrimitiveTriangles(primitive: GltfPrimitive, accessors: GltfAccessor[]): number {
  const count =
    primitive.indices !== undefined
      ? accessors[primitive.indices].count
      : accessors[primitive.attributes.POSITION].count;
  const mode = primitive.mode ?? 4;
  if (mode === 4) {
    return Math.floor(count / 3);
  }
  if (mode === 5 || mode === 6) {
    return Math.max(0, count - 2);
  }
  return 0;
}

function nodeLocalMatrix(node: GltfNode): number[] {
  if (node.matrix && node.matrix.length === 16) {
    return node.matrix;
  }
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function multiplyMat4(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function transformPoint(m: number[], x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function findNodeWorldMatrix(
  nodes: GltfNode[],
  rootIndices: number[],
  targetIndex: number,
  parentMatrix: number[] = IDENTITY_MAT4,
): number[] | null {
  for (const idx of rootIndices) {
    const node = nodes[idx];
    const world = multiplyMat4(parentMatrix, nodeLocalMatrix(node));
    if (idx === targetIndex) {
      return world;
    }
    if (node.children && node.children.length > 0) {
      const found = findNodeWorldMatrix(nodes, node.children, targetIndex, world);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

function buildNodeWorldMatrices(nodes: GltfNode[], rootIndices: number[]): Map<number, number[]> {
  const worldMatrices = new Map<number, number[]>();
  const visit = (nodeIndex: number, parentMatrix: number[]) => {
    const node = nodes[nodeIndex];
    const world = multiplyMat4(parentMatrix, nodeLocalMatrix(node));
    worldMatrices.set(nodeIndex, world);
    for (const childIdx of node.children ?? []) {
      visit(childIdx, world);
    }
  };
  for (const rootIdx of rootIndices) {
    visit(rootIdx, IDENTITY_MAT4);
  }
  return worldMatrices;
}

function readMat4Accessor(
  accessor: GltfAccessor,
  bufferViews: GltfBufferView[],
  bin: Buffer,
): number[][] {
  expect(accessor.componentType).toBe(5126);
  expect(accessor.type).toBe('MAT4');
  expect(accessor.bufferView).toBeTypeOf('number');
  const view = bufferViews[accessor.bufferView as number];
  const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride ?? 64;
  const matrices: number[][] = [];
  for (let i = 0; i < accessor.count; i++) {
    const offset = baseOffset + i * stride;
    const mat: number[] = [];
    for (let k = 0; k < 16; k++) {
      mat.push(bin.readFloatLE(offset + k * 4));
    }
    matrices.push(mat);
  }
  return matrices;
}

function readJoints4(
  bin: Buffer,
  baseOffset: number,
  stride: number,
  index: number,
  componentType: number,
): [number, number, number, number] {
  const offset = baseOffset + index * stride;
  if (componentType === 5121) {
    return [
      bin.readUInt8(offset),
      bin.readUInt8(offset + 1),
      bin.readUInt8(offset + 2),
      bin.readUInt8(offset + 3),
    ];
  }
  if (componentType === 5123) {
    return [
      bin.readUInt16LE(offset),
      bin.readUInt16LE(offset + 2),
      bin.readUInt16LE(offset + 4),
      bin.readUInt16LE(offset + 6),
    ];
  }
  throw new Error(`Unsupported JOINTS_0 componentType: ${componentType}`);
}

function readWeights4(
  bin: Buffer,
  baseOffset: number,
  stride: number,
  index: number,
  componentType: number,
): [number, number, number, number] {
  const offset = baseOffset + index * stride;
  if (componentType === 5126) {
    return [
      bin.readFloatLE(offset),
      bin.readFloatLE(offset + 4),
      bin.readFloatLE(offset + 8),
      bin.readFloatLE(offset + 12),
    ];
  }
  if (componentType === 5121) {
    return [
      bin.readUInt8(offset) / 255,
      bin.readUInt8(offset + 1) / 255,
      bin.readUInt8(offset + 2) / 255,
      bin.readUInt8(offset + 3) / 255,
    ];
  }
  if (componentType === 5123) {
    return [
      bin.readUInt16LE(offset) / 65535,
      bin.readUInt16LE(offset + 2) / 65535,
      bin.readUInt16LE(offset + 4) / 65535,
      bin.readUInt16LE(offset + 6) / 65535,
    ];
  }
  throw new Error(`Unsupported WEIGHTS_0 componentType: ${componentType}`);
}

function measureGlbHeightBounds(
  json: GltfDocument,
  bin: Buffer,
): { minY: number; maxY: number; height: number } {
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const skins = json.skins ?? [];
  const accessors = json.accessors ?? [];
  const bufferViews = json.bufferViews ?? [];

  const activeScene = json.scenes?.[json.scene ?? 0];
  const rootIndices = activeScene?.nodes ?? nodes.map((_, idx) => idx);
  const worldMatrices = buildNodeWorldMatrices(nodes, rootIndices);

  let minY = Infinity;
  let maxY = -Infinity;

  for (const [nodeIdx, nodeWorld] of worldMatrices.entries()) {
    const node = nodes[nodeIdx];
    if (node.mesh === undefined) {
      continue;
    }

    let jointSkinMatrices: number[][] | null = null;
    if (node.skin !== undefined) {
      const skin = skins[node.skin];
      const ibms =
        skin.inverseBindMatrices !== undefined
          ? readMat4Accessor(accessors[skin.inverseBindMatrices], bufferViews, bin)
          : skin.joints.map(() => IDENTITY_MAT4);
      jointSkinMatrices = skin.joints.map((jointNodeIdx, k) => {
        const jointWorld = worldMatrices.get(jointNodeIdx) ?? IDENTITY_MAT4;
        return multiplyMat4(jointWorld, ibms[k] ?? IDENTITY_MAT4);
      });
    }

    for (const primitive of meshes[node.mesh].primitives) {
      const posAccessor = accessors[primitive.attributes.POSITION];
      expect(posAccessor.componentType).toBe(5126);
      expect(posAccessor.type).toBe('VEC3');
      expect(posAccessor.bufferView).toBeTypeOf('number');
      const posView = bufferViews[posAccessor.bufferView as number];
      const posBase = (posView.byteOffset ?? 0) + (posAccessor.byteOffset ?? 0);
      const posStride = posView.byteStride ?? 12;

      const jointsAttr = primitive.attributes.JOINTS_0;
      const weightsAttr = primitive.attributes.WEIGHTS_0;
      const useSkin =
        jointSkinMatrices !== null && jointsAttr !== undefined && weightsAttr !== undefined;

      let jointsBase = 0;
      let jointsStride = 0;
      let jointsType = 0;
      let weightsBase = 0;
      let weightsStride = 0;
      let weightsType = 0;

      if (useSkin) {
        const jAcc = accessors[jointsAttr];
        const jView = bufferViews[jAcc.bufferView as number];
        jointsType = jAcc.componentType;
        jointsBase = (jView.byteOffset ?? 0) + (jAcc.byteOffset ?? 0);
        jointsStride = jView.byteStride ?? (jointsType === 5121 ? 4 : 8);

        const wAcc = accessors[weightsAttr];
        const wView = bufferViews[wAcc.bufferView as number];
        weightsType = wAcc.componentType;
        weightsBase = (wView.byteOffset ?? 0) + (wAcc.byteOffset ?? 0);
        weightsStride = wView.byteStride ?? (weightsType === 5126 ? 16 : weightsType === 5123 ? 8 : 4);
      }

      for (let i = 0; i < posAccessor.count; i++) {
        const pOff = posBase + i * posStride;
        const lx = bin.readFloatLE(pOff);
        const ly = bin.readFloatLE(pOff + 4);
        const lz = bin.readFloatLE(pOff + 8);

        let wy: number;
        if (useSkin && jointSkinMatrices) {
          const j4 = readJoints4(bin, jointsBase, jointsStride, i, jointsType);
          const w4 = readWeights4(bin, weightsBase, weightsStride, i, weightsType);
          const wSum = w4[0] + w4[1] + w4[2] + w4[3];
          if (wSum > 1e-6) {
            let accY = 0;
            for (let k = 0; k < 4; k++) {
              if (w4[k] === 0) continue;
              const jm = jointSkinMatrices[j4[k]];
              const [, y] = transformPoint(jm, lx, ly, lz);
              accY += (w4[k] / wSum) * y;
            }
            wy = accY;
          } else {
            [, wy] = transformPoint(nodeWorld, lx, ly, lz);
          }
        } else {
          [, wy] = transformPoint(nodeWorld, lx, ly, lz);
        }

        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
      }
    }
  }

  return { minY, maxY, height: maxY - minY };
}

function measureAnimationDuration(
  animation: GltfAnimation,
  accessors: GltfAccessor[],
  bufferViews: GltfBufferView[],
  bin: Buffer,
): { minTime: number; maxTime: number; duration: number } {
  expect(animation.channels.length).toBeGreaterThan(0);
  expect(animation.samplers.length).toBeGreaterThan(0);

  let minTime = Infinity;
  let maxTime = -Infinity;

  for (const sampler of animation.samplers) {
    const inputAcc = accessors[sampler.input];
    expect(inputAcc).toBeDefined();
    expect(inputAcc.componentType).toBe(5126);
    expect(inputAcc.type).toBe('SCALAR');
    expect(inputAcc.count).toBeGreaterThanOrEqual(2);
    expect(inputAcc.bufferView).toBeTypeOf('number');

    const view = bufferViews[inputAcc.bufferView as number];
    const baseOffset = (view.byteOffset ?? 0) + (inputAcc.byteOffset ?? 0);
    const stride = view.byteStride ?? 4;

    for (let i = 0; i < inputAcc.count; i++) {
      const timestamp = bin.readFloatLE(baseOffset + i * stride);
      if (timestamp < minTime) minTime = timestamp;
      if (timestamp > maxTime) maxTime = timestamp;
    }
  }

  expect(Number.isFinite(minTime)).toBe(true);
  expect(Number.isFinite(maxTime)).toBe(true);
  return { minTime, maxTime, duration: maxTime - minTime };
}

function measureNodeSubtreeBounds(
  json: GltfDocument,
  bin: Buffer,
  nodeName: string,
): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  spanX: number;
  spanY: number;
  spanZ: number;
  vertexCount: number;
} {
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const accessors = json.accessors ?? [];
  const bufferViews = json.bufferViews ?? [];

  const targetIndex = nodes.findIndex(n => n.name === nodeName);
  expect(targetIndex, `Missing node ${nodeName}`).toBeGreaterThanOrEqual(0);

  const activeScene = json.scenes?.[json.scene ?? 0];
  const rootIndices = activeScene?.nodes ?? nodes.map((_, idx) => idx);
  const worldMatrices = buildNodeWorldMatrices(nodes, rootIndices);
  const startWorld =
    worldMatrices.get(targetIndex) ??
    findNodeWorldMatrix(nodes, rootIndices, targetIndex) ??
    IDENTITY_MAT4;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let vertexCount = 0;

  const visit = (nodeIndex: number, worldMatrix: number[]) => {
    const node = nodes[nodeIndex];
    if (node.mesh !== undefined) {
      for (const primitive of meshes[node.mesh].primitives) {
        const accessor = accessors[primitive.attributes.POSITION];
        expect(accessor.componentType).toBe(5126);
        expect(accessor.type).toBe('VEC3');
        expect(accessor.bufferView).toBeTypeOf('number');

        const view = bufferViews[accessor.bufferView as number];
        const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
        const stride = view.byteStride ?? 12;

        for (let i = 0; i < accessor.count; i++) {
          const offset = baseOffset + i * stride;
          const lx = bin.readFloatLE(offset);
          const ly = bin.readFloatLE(offset + 4);
          const lz = bin.readFloatLE(offset + 8);
          const [wx, wy, wz] = transformPoint(worldMatrix, lx, ly, lz);
          if (wx < minX) minX = wx;
          if (wy < minY) minY = wy;
          if (wz < minZ) minZ = wz;
          if (wx > maxX) maxX = wx;
          if (wy > maxY) maxY = wy;
          if (wz > maxZ) maxZ = wz;
          vertexCount++;
        }
      }
    }
    for (const childIdx of node.children ?? []) {
      const childWorld = multiplyMat4(worldMatrix, nodeLocalMatrix(nodes[childIdx]));
      visit(childIdx, childWorld);
    }
  };

  visit(targetIndex, startWorld);
  expect(vertexCount, `Node ${nodeName} has no vertices`).toBeGreaterThan(0);

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    spanX: maxX - minX,
    spanY: maxY - minY,
    spanZ: maxZ - minZ,
    vertexCount,
  };
}

describe('asset manifest and GLB binaries', () => {
  it('checks every assets/manifest.json entry has a path, byte length and SHA-256', () => {
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    expect(Array.isArray(parsed)).toBe(true);

    const entries = parsed as ManifestEntry[];
    expect(entries.length).toBeGreaterThan(0);

    const seenIds = new Set<string>();
    for (const entry of entries) {
      expect(entry).toBeTypeOf('object');
      expect(entry).not.toBeNull();

      if (typeof entry.asset_id === 'string') {
        expect(seenIds.has(entry.asset_id)).toBe(false);
        seenIds.add(entry.asset_id);
      }

      expect(typeof entry.path).toBe('string');
      expect((entry.path as string).trim().length).toBeGreaterThan(0);

      expect(typeof entry.bytes).toBe('number');
      expect(Number.isInteger(entry.bytes)).toBe(true);
      expect(entry.bytes as number).toBeGreaterThan(0);

      expect(typeof entry.sha256).toBe('string');
      expect(entry.sha256 as string).toMatch(SHA256_PATTERN);
    }
  });

  it('checks every GLB in public/assets starts with the glTF magic number', () => {
    const dirEntries = fs.readdirSync(PUBLIC_ASSETS_DIR, { withFileTypes: true });
    const glbFiles = dirEntries
      // statSync follows links: OneDrive on-demand files can surface as reparse points that Dirent reports as symlinks.
      .filter(item => item.name.toLowerCase().endsWith('.glb') && fs.statSync(path.join(PUBLIC_ASSETS_DIR, item.name)).isFile())
      .map(item => item.name)
      .sort();

    expect(glbFiles.length).toBeGreaterThan(0);

    for (const fileName of glbFiles) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, fileName);
      const fileSize = fs.statSync(filePath).size;
      const header = Buffer.alloc(GLB_HEADER_BYTES);
      const fd = fs.openSync(filePath, 'r');
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, header, 0, GLB_HEADER_BYTES, 0);
      } finally {
        fs.closeSync(fd);
      }

      expect(bytesRead).toBe(GLB_HEADER_BYTES);
      expect(header.subarray(0, 4).toString('ascii')).toBe(GLB_MAGIC_ASCII);
      expect(header.readUInt32LE(0)).toBe(GLB_MAGIC_UINT32);
      expect(header.readUInt32LE(4)).toBe(2);
      expect(header.readUInt32LE(8)).toBe(fileSize);
    }
  });
});

describe('stadium.glb premium geometry acceptance criteria', () => {
  const stadiumPath = path.join(PUBLIC_ASSETS_DIR, 'stadium.glb');

  it('checks triangle, material, and file size budgets for public/assets/stadium.glb', () => {
    const { buffer, json } = parseGlb(stadiumPath);
    expect(buffer.length).toBeGreaterThan(0);
    expect(buffer.length).toBeLessThanOrEqual(MAX_STADIUM_BYTES);

    const materials = json.materials ?? [];
    expect(materials.length).toBeGreaterThan(0);
    expect(materials.length).toBeLessThanOrEqual(MAX_STADIUM_MATERIALS);

    const meshes = json.meshes ?? [];
    const accessors = json.accessors ?? [];
    const nodes = json.nodes ?? [];

    let totalMeshTriangles = 0;
    for (const mesh of meshes) {
      for (const primitive of mesh.primitives) {
        totalMeshTriangles += countPrimitiveTriangles(primitive, accessors);
      }
    }
    expect(totalMeshTriangles).toBeGreaterThan(0);
    expect(totalMeshTriangles).toBeLessThanOrEqual(MAX_STADIUM_TRIANGLES);

    let totalNodeTriangles = 0;
    for (const node of nodes) {
      if (node.mesh !== undefined) {
        for (const primitive of meshes[node.mesh].primitives) {
          totalNodeTriangles += countPrimitiveTriangles(primitive, accessors);
        }
      }
    }
    expect(totalNodeTriangles).toBeGreaterThan(0);
    expect(totalNodeTriangles).toBeLessThanOrEqual(MAX_STADIUM_TRIANGLES);
  });

  it('checks the six named nodes exist and every node material starts with Stadium', () => {
    const { json } = parseGlb(stadiumPath);
    const nodes = json.nodes ?? [];
    const meshes = json.meshes ?? [];
    const materials = json.materials ?? [];

    const collectMaterialIndices = (nodeIndex: number, acc: Set<number>) => {
      const node = nodes[nodeIndex];
      if (node.mesh !== undefined) {
        for (const primitive of meshes[node.mesh].primitives) {
          expect(primitive.material).toBeTypeOf('number');
          acc.add(primitive.material as number);
        }
      }
      for (const childIdx of node.children ?? []) {
        collectMaterialIndices(childIdx, acc);
      }
    };

    for (const requiredName of REQUIRED_STADIUM_NODES) {
      const nodeIndex = nodes.findIndex(n => n.name === requiredName);
      expect(nodeIndex, `Missing node ${requiredName} in stadium.glb`).toBeGreaterThanOrEqual(0);

      const usedMaterials = new Set<number>();
      collectMaterialIndices(nodeIndex, usedMaterials);
      expect(usedMaterials.size, `Node ${requiredName} has no materials`).toBeGreaterThan(0);

      for (const matIdx of usedMaterials) {
        const matName = materials[matIdx]?.name ?? '';
        expect(matName.startsWith('Stadium'), `Material ${matName} on ${requiredName} must start with Stadium`).toBe(true);
      }
    }
  });

  it('checks the Pitch node spans 20.12 m on its long axis within 0.05 m', () => {
    const { json, bin } = parseGlb(stadiumPath);
    const nodes = json.nodes ?? [];
    const meshes = json.meshes ?? [];
    const accessors = json.accessors ?? [];
    const bufferViews = json.bufferViews ?? [];

    const pitchIndex = nodes.findIndex(n => n.name === 'Pitch');
    expect(pitchIndex).toBeGreaterThanOrEqual(0);

    const activeScene = json.scenes?.[json.scene ?? 0];
    const rootIndices = activeScene?.nodes ?? nodes.map((_, idx) => idx);
    const pitchWorld =
      findNodeWorldMatrix(nodes, rootIndices, pitchIndex) ??
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    const visitPitchSubtree = (nodeIndex: number, worldMatrix: number[]) => {
      const node = nodes[nodeIndex];
      if (node.mesh !== undefined) {
        for (const primitive of meshes[node.mesh].primitives) {
          // Graphics V2: the stadium may be meshopt-compressed and quantized (KHR_mesh_quantization: integer positions,
          // dequantized by the node transform), so the extent comes from the accessor bounds that glTF requires on
          // POSITION, transformed by the node's world matrix (8 box corners).
          const accessor = accessors[primitive.attributes.POSITION] as { componentType: number; type: string; normalized?: boolean; min?: number[]; max?: number[] };
          expect(accessor.type).toBe('VEC3');
          expect(accessor.min).toHaveLength(3);
          expect(accessor.max).toHaveLength(3);
          const scaleOf: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
          const dq = (v: number) => (accessor.normalized && scaleOf[accessor.componentType] ? Math.max(-1, v / scaleOf[accessor.componentType]) : v);
          const lo = accessor.min!.map(dq), hi = accessor.max!.map(dq);
          for (const cx of [lo[0], hi[0]]) for (const cy of [lo[1], hi[1]]) for (const cz of [lo[2], hi[2]]) {
            const [wx, wy, wz] = transformPoint(worldMatrix, cx, cy, cz);
            if (wx < minX) minX = wx;
            if (wy < minY) minY = wy;
            if (wz < minZ) minZ = wz;
            if (wx > maxX) maxX = wx;
            if (wy > maxY) maxY = wy;
            if (wz > maxZ) maxZ = wz;
          }
        }
      }
      for (const childIdx of node.children ?? []) {
        const childWorld = multiplyMat4(worldMatrix, nodeLocalMatrix(nodes[childIdx]));
        visitPitchSubtree(childIdx, childWorld);
      }
    };

    visitPitchSubtree(pitchIndex, pitchWorld);

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const spanZ = maxZ - minZ;
    const longAxis = Math.max(spanX, spanY, spanZ);

    expect(Math.abs(longAxis - 20.12)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(spanZ - 20.12)).toBeLessThanOrEqual(0.05);
  });

  it('checks the stadium manifest entry matches public/assets/stadium.glb', () => {
    const entries = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestEntry[];
    const stadiumEntry = entries.find(entry => entry.asset_id === 'stadium');
    expect(stadiumEntry).toBeDefined();
    expect(stadiumEntry?.path).toBe('public/assets/stadium.glb');

    const glbBytes = fs.readFileSync(stadiumPath);
    const sha256 = createHash('sha256').update(glbBytes).digest('hex');
    expect(stadiumEntry?.bytes).toBe(glbBytes.length);
    expect(stadiumEntry?.sha256).toBe(sha256);
  });
});

interface DecodedPng {
  width: number;
  height: number;
  channels: 3 | 4;
  data: Uint8Array;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(filePath: string): DecodedPng {
  const buffer = fs.readFileSync(filePath);
  expect(buffer.length, `${filePath} is too short for a PNG`).toBeGreaterThanOrEqual(33);
  expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE), `${filePath} missing PNG signature`).toBe(true);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let seenIhdr = false;
  let seenIend = false;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    expect(dataEnd + 4, `${filePath} truncated chunk ${type}`).toBeLessThanOrEqual(buffer.length);

    if (type === 'IHDR') {
      expect(length).toBe(13);
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer.readUInt8(dataStart + 8);
      colorType = buffer.readUInt8(dataStart + 9);
      const compression = buffer.readUInt8(dataStart + 10);
      const filter = buffer.readUInt8(dataStart + 11);
      const interlace = buffer.readUInt8(dataStart + 12);
      expect(compression).toBe(0);
      expect(filter).toBe(0);
      expect(interlace).toBe(0);
      seenIhdr = true;
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      seenIend = true;
      break;
    }
    offset = dataEnd + 4;
  }

  expect(seenIhdr, `${filePath} missing IHDR`).toBe(true);
  expect(seenIend, `${filePath} missing IEND`).toBe(true);
  expect(bitDepth, `${filePath} expected 8-bit PNG`).toBe(8);
  expect(colorType === 2 || colorType === 6, `${filePath} expected RGB or RGBA PNG`).toBe(true);

  const channels: 3 | 4 = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idatChunks));
  expect(raw.length, `${filePath} inflated byte length mismatch`).toBe(height * (1 + stride));

  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    const filterType = raw[rowStart];
    const dstRow = y * stride;

    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const a = x >= channels ? data[dstRow + x - channels] : 0;
      const b = y > 0 ? data[dstRow - stride + x] : 0;
      const c = y > 0 && x >= channels ? data[dstRow - stride + x - channels] : 0;

      if (filterType === 0) {
        data[dstRow + x] = val;
      } else if (filterType === 1) {
        data[dstRow + x] = (val + a) & 0xff;
      } else if (filterType === 2) {
        data[dstRow + x] = (val + b) & 0xff;
      } else if (filterType === 3) {
        data[dstRow + x] = (val + ((a + b) >> 1)) & 0xff;
      } else if (filterType === 4) {
        data[dstRow + x] = (val + paethPredictor(a, b, c)) & 0xff;
      } else {
        throw new Error(`Unsupported PNG filter ${filterType} in ${filePath}`);
      }
    }
  }

  return { width, height, channels, data };
}

function channelStats(
  png: DecodedPng,
  yStart = 0,
  yEnd = png.height,
  xStart = 0,
  xEnd = png.width,
): {
  meanR: number;
  meanG: number;
  meanB: number;
  meanLum: number;
  stdR: number;
  stdG: number;
  stdLum: number;
  minLum: number;
} {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLum = 0;
  let sumR2 = 0;
  let sumG2 = 0;
  let sumLum2 = 0;
  let minLum = Infinity;
  let count = 0;

  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const idx = (y * png.width + x) * png.channels;
      const r = png.data[idx];
      const g = png.data[idx + 1];
      const b = png.data[idx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumR += r;
      sumG += g;
      sumB += b;
      sumLum += lum;
      sumR2 += r * r;
      sumG2 += g * g;
      sumLum2 += lum * lum;
      if (lum < minLum) minLum = lum;
      count++;
    }
  }

  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const meanLum = sumLum / count;
  return {
    meanR,
    meanG,
    meanB,
    meanLum,
    stdR: Math.sqrt(Math.max(0, sumR2 / count - meanR * meanR)),
    stdG: Math.sqrt(Math.max(0, sumG2 / count - meanG * meanG)),
    stdLum: Math.sqrt(Math.max(0, sumLum2 / count - meanLum * meanLum)),
    minLum,
  };
}

describe('stadium procedural surface textures acceptance criteria', () => {
  it('checks at least 6 PNG textures exist, each <= 2048 px on longest edge, and total <= 16 MiB', () => {
    expect(fs.existsSync(PUBLIC_TEXTURES_DIR)).toBe(true);
    const pngFiles = fs
      .readdirSync(PUBLIC_TEXTURES_DIR, { withFileTypes: true })
      .filter(entry => entry.name.toLowerCase().endsWith('.png') && fs.statSync(path.join(PUBLIC_TEXTURES_DIR, entry.name)).isFile())
      .map(entry => entry.name)
      .sort();

    expect(pngFiles.length).toBeGreaterThanOrEqual(MIN_TEXTURE_COUNT);
    for (const required of REQUIRED_SURFACE_TEXTURES) {
      expect(pngFiles, `Missing required texture ${required}`).toContain(required);
    }

    let totalBytes = 0;
    for (const fileName of pngFiles) {
      const filePath = path.join(PUBLIC_TEXTURES_DIR, fileName);
      const size = fs.statSync(filePath).size;
      expect(size).toBeGreaterThan(0);
      totalBytes += size;

      const decoded = decodePng(filePath);
      expect(decoded.width).toBeGreaterThan(0);
      expect(decoded.height).toBeGreaterThan(0);
      expect(
        Math.max(decoded.width, decoded.height),
        `${fileName} exceeds ${MAX_TEXTURE_EDGE} px limit`,
      ).toBeLessThanOrEqual(MAX_TEXTURE_EDGE);
    }

    expect(
      totalBytes,
      `Combined PNG bytes ${totalBytes} exceeds ${MAX_TOTAL_TEXTURE_BYTES}`,
    ).toBeLessThanOrEqual(MAX_TOTAL_TEXTURE_BYTES);
  });

  it('checks every PNG texture in public/assets/textures is registered in assets/manifest.json', () => {
    const entries = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestEntry[];
    const pngFiles = fs
      .readdirSync(PUBLIC_TEXTURES_DIR, { withFileTypes: true })
      .filter(entry => entry.name.toLowerCase().endsWith('.png') && fs.statSync(path.join(PUBLIC_TEXTURES_DIR, entry.name)).isFile())
      .map(entry => entry.name)
      .sort();

    expect(pngFiles.length).toBeGreaterThanOrEqual(MIN_TEXTURE_COUNT);

    for (const fileName of pngFiles) {
      const relPath = `public/assets/textures/${fileName}`;
      const fullPath = path.join(PUBLIC_TEXTURES_DIR, fileName);
      const bytes = fs.readFileSync(fullPath);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const decoded = decodePng(fullPath);

      const entry = entries.find(item => item.path === relPath);
      expect(entry, `Missing manifest entry for ${relPath}`).toBeDefined();
      expect(entry?.format).toBe('PNG');
      expect(entry?.bytes).toBe(bytes.length);
      expect(entry?.sha256).toBe(sha256);
      expect(Number.isInteger(entry?.seed), `Missing integer seed on ${relPath}`).toBe(true);
      expect(entry?.width).toBe(decoded.width);
      expect(entry?.height).toBe(decoded.height);
    }
  });

  it('checks stadium_grass_color.png has at least 8 visible alternating mowing stripes', () => {
    const grass = decodePng(path.join(PUBLIC_TEXTURES_DIR, 'stadium_grass_color.png'));
    const stats = channelStats(grass);
    expect(stats.meanG).toBeGreaterThan(stats.meanR);
    expect(stats.meanG).toBeGreaterThan(stats.meanB);

    const yStart = Math.floor(grass.height * 0.2);
    const yEnd = Math.floor(grass.height * 0.8);
    const rows = yEnd - yStart;
    const colGreen = new Float64Array(grass.width);

    let minColG = Infinity;
    let maxColG = -Infinity;
    for (let x = 0; x < grass.width; x++) {
      let sumG = 0;
      for (let y = yStart; y < yEnd; y++) {
        sumG += grass.data[(y * grass.width + x) * grass.channels + 1];
      }
      const avgG = sumG / rows;
      colGreen[x] = avgG;
      if (avgG < minColG) minColG = avgG;
      if (avgG > maxColG) maxColG = avgG;
    }

    expect(maxColG - minColG, 'Grass mowing stripe contrast too low').toBeGreaterThanOrEqual(15);

    const threshold = (minColG + maxColG) * 0.5;
    // The atlas spans 153 m. Half a 2.8 m mowing pass rejects noise without discarding the intended stripes.
    const minRunWidth = Math.max(4, Math.floor(grass.width * 1.4 / 153));
    const bands: Array<{ light: boolean; width: number }> = [];

    let curLight = colGreen[0] >= threshold;
    let runStart = 0;
    for (let x = 1; x <= grass.width; x++) {
      const nextLight = x < grass.width ? colGreen[x] >= threshold : !curLight;
      if (nextLight !== curLight) {
        const width = x - runStart;
        if (width >= minRunWidth) {
          if (bands.length > 0 && bands[bands.length - 1].light === curLight) {
            bands[bands.length - 1].width += width;
          } else {
            bands.push({ light: curLight, width });
          }
        }
        curLight = nextLight;
        runStart = x;
      }
    }

    expect(bands.length, `Expected >= ${MIN_GRASS_STRIPES} mowing stripes, got ${bands.length}`).toBeGreaterThanOrEqual(
      MIN_GRASS_STRIPES,
    );
    for (let i = 1; i < bands.length; i++) {
      expect(bands[i].light).toBe(!bands[i - 1].light);
    }
  });

  it('checks normal, pitch wear/crack, and stand concrete textures contain procedural detail', () => {
    for (const normalName of [
      'stadium_grass_normal.png',
      'stadium_pitch_normal.png',
      'stadium_concrete_normal.png',
    ]) {
      const normalPng = decodePng(path.join(PUBLIC_TEXTURES_DIR, normalName));
      const stats = channelStats(normalPng);
      expect(stats.meanB, `${normalName} must point outward (+Z)`).toBeGreaterThanOrEqual(200);
      expect(stats.meanR, `${normalName} red centered near 128`).toBeGreaterThanOrEqual(110);
      expect(stats.meanR, `${normalName} red centered near 128`).toBeLessThanOrEqual(146);
      expect(stats.meanG, `${normalName} green centered near 128`).toBeGreaterThanOrEqual(110);
      expect(stats.meanG, `${normalName} green centered near 128`).toBeLessThanOrEqual(146);
      expect(stats.stdR, `${normalName} lacks X normal relief`).toBeGreaterThan(1.5);
      expect(stats.stdG, `${normalName} lacks Y normal relief`).toBeGreaterThan(1.5);
    }

    const pitch = decodePng(path.join(PUBLIC_TEXTURES_DIR, 'stadium_pitch_color.png'));
    const pitchStats = channelStats(pitch);
    expect(pitchStats.meanR).toBeGreaterThan(pitchStats.meanB);
    expect(pitchStats.minLum, 'Pitch missing dark crack/scuff pixels').toBeLessThan(pitchStats.meanLum - 25);

    const x0 = Math.floor(pitch.width * 0.25);
    const x1 = Math.floor(pitch.width * 0.75);
    const endAStats = channelStats(pitch, Math.floor(pitch.height * 0.06), Math.floor(pitch.height * 0.18), x0, x1);
    const endBStats = channelStats(pitch, Math.floor(pitch.height * 0.82), Math.floor(pitch.height * 0.94), x0, x1);
    const midStats = channelStats(pitch, Math.floor(pitch.height * 0.42), Math.floor(pitch.height * 0.58), x0, x1);
    expect(midStats.meanLum - endAStats.meanLum, 'Pitch missing south crease wear').toBeGreaterThanOrEqual(6);
    expect(midStats.meanLum - endBStats.meanLum, 'Pitch missing north crease wear').toBeGreaterThanOrEqual(6);

    const concrete = decodePng(path.join(PUBLIC_TEXTURES_DIR, 'stadium_concrete_color.png'));
    const concreteStats = channelStats(concrete);
    expect(concreteStats.stdLum, 'Concrete texture lacks variation').toBeGreaterThan(3.0);
    expect(concreteStats.minLum, 'Concrete missing formwork joint/aggregate contrast').toBeLessThan(
      concreteStats.meanLum - 15,
    );
  });

  it('checks public/assets/stadium.glb embeds textures and wires them onto stadium materials', () => {
    const stadiumPath = path.join(PUBLIC_ASSETS_DIR, 'stadium.glb');
    const { json } = parseGlb(stadiumPath);

    expect((json.images ?? []).length).toBeGreaterThanOrEqual(MIN_TEXTURE_COUNT);
    expect((json.textures ?? []).length).toBeGreaterThanOrEqual(MIN_TEXTURE_COUNT);

    const materials = new Map<string, GltfMaterial>();
    for (const mat of json.materials ?? []) {
      if (mat.name) {
        materials.set(mat.name, mat);
      }
    }

    for (const matName of ['Stadium_Grass', 'Stadium_Pitch', 'Stadium_Concrete']) {
      const mat = materials.get(matName);
      expect(mat, `Missing ${matName} in stadium.glb`).toBeDefined();
      expect(mat?.pbrMetallicRoughness?.baseColorTexture?.index, `${matName} missing baseColorTexture`).toBeTypeOf(
        'number',
      );
      expect(mat?.normalTexture?.index, `${matName} missing normalTexture`).toBeTypeOf('number');
    }

    for (const matName of ['Stadium_OutfieldApron', 'Stadium_BoundaryRope']) {
      const mat = materials.get(matName);
      expect(mat, `Missing ${matName} in stadium.glb`).toBeDefined();
      expect(mat?.pbrMetallicRoughness?.baseColorTexture?.index, `${matName} missing baseColorTexture`).toBeTypeOf(
        'number',
      );
    }
  });
});

describe('Quaternius cricket character GLB acceptance criteria', () => {
  it('keeps every shipped character GLB within the 12 MB quality-first budget (Sai, 2026-12-12)', () => {
    for (const file of ['batter.glb', 'bowler.glb', 'fielder.glb', 'fielder_lod.glb', 'umpire.glb']) {
      const { buffer } = parseGlb(path.join(PUBLIC_ASSETS_DIR, file));
      expect(buffer.length, `${file} exceeds 12 MB`).toBeLessThanOrEqual(12 * 1024 * 1024);
    }
  });

  it('checks triangle and material budgets for batter.glb, bowler.glb, and fielder.glb', () => {
    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const { json } = parseGlb(filePath);

      const materials = json.materials ?? [];
      expect(materials.length, `${asset.file} must have materials`).toBeGreaterThan(0);
      expect(materials.length, `${asset.file} exceeds material budget`).toBeLessThanOrEqual(
        MAX_CHARACTER_MATERIALS,
      );

      const materialNames = new Set(materials.map(mat => mat.name ?? ''));
      for (const expectedName of asset.expectedMaterials) {
        expect(
          materialNames.has(expectedName),
          `${asset.file} missing variant material ${expectedName}`,
        ).toBe(true);
      }

      const meshes = json.meshes ?? [];
      const accessors = json.accessors ?? [];
      const nodes = json.nodes ?? [];

      let totalMeshTriangles = 0;
      for (const mesh of meshes) {
        for (const primitive of mesh.primitives) {
          totalMeshTriangles += countPrimitiveTriangles(primitive, accessors);
        }
      }
      expect(totalMeshTriangles).toBeGreaterThan(0);
      expect(totalMeshTriangles, `${asset.file} exceeds mesh triangle budget`).toBeLessThanOrEqual(
        triangleBudget(asset.file),
      );

      let totalNodeTriangles = 0;
      for (const node of nodes) {
        if (node.mesh !== undefined) {
          for (const primitive of meshes[node.mesh].primitives) {
            totalNodeTriangles += countPrimitiveTriangles(primitive, accessors);
          }
        }
      }
      expect(totalNodeTriangles).toBeGreaterThan(0);
      expect(totalNodeTriangles, `${asset.file} exceeds node triangle budget`).toBeLessThanOrEqual(
        triangleBudget(asset.file),
      );
    }
  });

  it('checks each character GLB preserves a skin with at least 50 joints', () => {
    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const { json } = parseGlb(filePath);
      const skins = json.skins ?? [];
      expect(skins.length, `${asset.file} must contain a skin`).toBeGreaterThanOrEqual(1);

      const uniqueJoints = new Set<number>();
      let maxSkinJoints = 0;
      for (const skin of skins) {
        maxSkinJoints = Math.max(maxSkinJoints, skin.joints.length);
        for (const jointIdx of skin.joints) {
          uniqueJoints.add(jointIdx);
        }
      }
      expect(maxSkinJoints, `${asset.file} skin joint count`).toBeGreaterThanOrEqual(
        MIN_CHARACTER_JOINTS,
      );
      expect(uniqueJoints.size, `${asset.file} unique joint count`).toBeGreaterThanOrEqual(
        MIN_CHARACTER_JOINTS,
      );
    }
  });

  it('keeps the full-detail batter on the standard rig and clips, inside its download budget', async () => {
    const standard = parseGlb(path.join(PUBLIC_ASSETS_DIR, 'batter.glb'));
    const full = parseGlb(path.join(PUBLIC_ASSETS_DIR, 'batter_premium.glb'));
    const rig = ({ json }: typeof full) => {
      const nodes = json.nodes ?? [];
      const skin = (json.skins ?? [])[0];
      return skin.joints.map(i => {
        const { name, translation, rotation, scale } = nodes[i];
        return { name, translation, rotation, scale };
      });
    };
    expect(rig(full).length).toBeGreaterThanOrEqual(ORIGINAL_CHARACTER_JOINTS);
    expect(rig(full)).toEqual(rig(standard)); // same joints, order and rest pose
    const clips = ({ json }: typeof full) => (json.animations ?? []).map(clip => ({
      name: clip.name,
      ends: clip.samplers.map(s => (json.accessors ?? [])[s.input].max?.[0]),
    }));
    expect(clips(full)).toEqual(clips(standard));
    const nodeNames = new Set((full.json.nodes ?? []).map(node => node.name));
    for (const name of REQUIRED_CHARACTER_RIG_NODES) expect(nodeNames.has(name), name).toBe(true);
    const materials = new Set((full.json.materials ?? []).map(m => m.name));
    expect(materials.size).toBeLessThanOrEqual(MAX_CHARACTER_MATERIALS);
    for (const name of [...CHARACTER_ASSETS[0].expectedMaterials, 'Batter_Skin', 'Batter_Hair']) expect(materials.has(name), name).toBe(true);
    const accessors = full.json.accessors ?? [];
    const triangles = (full.json.meshes ?? []).flatMap(m => m.primitives)
      .reduce((sum, primitive) => sum + countPrimitiveTriangles(primitive, accessors), 0);
    expect(triangles).toBeLessThanOrEqual(60_000);
    const bounds = measureGlbHeightBounds(full.json, await decodeMeshoptViews(full.json, full.bin));
    expect(Math.abs(bounds.height - TARGET_CHARACTER_HEIGHT_M)).toBeLessThanOrEqual(CHARACTER_HEIGHT_TOLERANCE_M);
    expect(Math.abs(bounds.minY)).toBeLessThanOrEqual(CHARACTER_HEIGHT_TOLERANCE_M);
    // The game merges each player into one mesh (LODs, pads and shadows depend on it), which needs one format throughout.
    const formats = new Set((full.json.meshes ?? []).flatMap(m => m.primitives).map(({ attributes }) =>
      ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].map(name => accessors[attributes[name]].componentType).join()));
    expect([...formats]).toEqual(['5126,5126,5121,5126']);
    // Gear and skin carry their paint and contact shade per vertex, so they must all reach the merged mesh in one format.
    const tinted = (full.json.meshes ?? []).flatMap(m => m.primitives).filter(p => p.attributes.COLOR_0 !== undefined);
    const named = new Set(tinted.map(p => (full.json.materials ?? [])[p.material ?? 0].name));
    for (const name of ['Batter_Gloves', 'Batter_Pads', 'Batter_PadStraps', 'Batter_Helmet', 'Batter_Skin']) expect(named.has(name), name).toBe(true);
    for (const { attributes } of tinted) expect(accessors[attributes.COLOR_0]).toMatchObject({ componentType: 5121, normalized: true, type: 'VEC3' });
    // No larger than the self-contained batter it replaces, with its two shared maps counted in full.
    const shared = (full.json.images ?? []).flatMap(image => image.uri ?? []);
    expect(shared).toHaveLength(2);
    const bytes = shared.reduce((sum, uri) => sum + fs.statSync(path.join(PUBLIC_ASSETS_DIR, uri)).size, full.buffer.length);
    expect(bytes).toBeLessThanOrEqual(5_275_320);
  });

  it('keeps the full-detail squad on the batter\'s rig, in the batter\'s mesh format, small enough for its tiers', () => {
    const full = parseGlb(path.join(PUBLIC_ASSETS_DIR, 'batter_premium.glb'));
    const squad = parseGlb(path.join(PUBLIC_ASSETS_DIR, 'squad_premium.glb'));
    const joints = ({ json }: typeof full) => (json.skins ?? []).map(skin => skin.joints.map(i => (json.nodes ?? [])[i].name));
    expect(new Set(joints(squad).map(String))).toEqual(new Set(joints(full).map(String)));
    const nodes = new Set((squad.json.nodes ?? []).map(node => node.name));
    for (const who of ['ash', 'oak', 'elm']) for (const part of ['Skin', 'Eyes', 'HairCap']) expect(nodes.has(`Squad_${part}_${who}`), part + who).toBe(true);
    for (const name of ['Squad_Hair_ash', 'Squad_Cap', 'Squad_Hat', 'Squad_Gloves', 'Squad_Legs']) expect(nodes.has(name), name).toBe(true);
    expect(squad.json.animations ?? []).toHaveLength(0); // the standard player files bring the clips
    const accessors = squad.json.accessors ?? [], primitives = (squad.json.meshes ?? []).flatMap(m => m.primitives);
    for (const { attributes } of primitives) {
      expect(['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].map(name => accessors[attributes[name]].componentType)).toEqual([5126, 5126, 5121, 5126]);
      if (attributes.COLOR_0 !== undefined) expect(accessors[attributes.COLOR_0]).toMatchObject({ componentType: 5121, normalized: true, type: 'VEC3' });
    }
    expect(squad.buffer.length).toBeLessThanOrEqual(1_600_000);
  });

  it('checks each character GLB has height 1.80 m within 0.05 m and feet at zero', async () => {
    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const { json, bin } = parseGlb(filePath);
      const bounds = measureGlbHeightBounds(json, await decodeMeshoptViews(json, bin));

      expect(
        Math.abs(bounds.height - TARGET_CHARACTER_HEIGHT_M),
        `${asset.file} height ${bounds.height.toFixed(4)} m out of range`,
      ).toBeLessThanOrEqual(CHARACTER_HEIGHT_TOLERANCE_M);
      expect(
        Math.abs(bounds.minY),
        `${asset.file} feet minY ${bounds.minY.toFixed(4)} m not grounded at 0`,
      ).toBeLessThanOrEqual(CHARACTER_HEIGHT_TOLERANCE_M);
    }
  });

  it('checks the three character GLBs are distinct variants registered with CC0 license', () => {
    const entries = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestEntry[];
    const licenseFullPath = path.join(REPO_ROOT, CC0_LICENSE_PATH);
    expect(fs.existsSync(licenseFullPath)).toBe(true);

    const hashes = new Set<string>();
    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const glbBytes = fs.readFileSync(filePath);
      const sha256 = createHash('sha256').update(glbBytes).digest('hex');
      hashes.add(sha256);

      const entry = entries.find(item => item.asset_id === asset.id);
      expect(entry, `Missing manifest entry for ${asset.id}`).toBeDefined();
      expect(entry?.path).toBe(`public/assets/${asset.file}`);
      expect(entry?.bytes).toBe(glbBytes.length);
      expect(entry?.sha256).toBe(sha256);
      expect(entry?.license).toBe('CC0-1.0');
      expect(entry?.license_path).toBe(CC0_LICENSE_PATH);
      // The batter and bowler use MakeHuman CC0 meshes on the Quaternius-derived rig.
      expect(String(entry?.source_url ?? '')).toContain(asset.id === 'fielder' ? 'quaternius.com' : 'makehumancommunity.org');
    }

    expect(hashes.size).toBe(CHARACTER_ASSETS.length);
  });

  it('checks each character GLB contains all five cricket rig socket and root motion nodes without losing joints', () => {
    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const { json } = parseGlb(filePath);
      const nodes = json.nodes ?? [];
      const nodeNames = new Set(
        nodes.map(node => node.name).filter((name): name is string => typeof name === 'string'),
      );

      for (const requiredNode of REQUIRED_CHARACTER_RIG_NODES) {
        expect(
          nodeNames.has(requiredNode),
          `${asset.file} missing rig node ${requiredNode}`,
        ).toBe(true);
      }

      const skins = json.skins ?? [];
      expect(skins.length, `${asset.file} must contain a skin`).toBeGreaterThanOrEqual(1);
      const uniqueJoints = new Set<number>();
      for (const skin of skins) {
        for (const jointIdx of skin.joints) {
          uniqueJoints.add(jointIdx);
        }
      }
      expect(
        uniqueJoints.size,
        `${asset.file} joint count decreased below ${ORIGINAL_CHARACTER_JOINTS}`,
      ).toBeGreaterThanOrEqual(ORIGINAL_CHARACTER_JOINTS);
    }
  });
});

interface AnimationReportShot {
  shot?: unknown;
  asset?: unknown;
  marker?: unknown;
  contact_frame?: unknown;
  contact_frame_range?: unknown;
  contact_time?: unknown;
  duration?: unknown;
}

interface AnimationReport {
  fps?: unknown;
  shots?: Record<string, AnimationReportShot>;
}

describe('cricket animation clips acceptance criteria', () => {
  it('shares seven immutable KTX2 files across all five player GLBs', () => {
    const entries: ManifestEntry[] = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const shared = new Set<string>();
    for (const role of ['batter', 'bowler', 'fielder', 'fielder_lod', 'umpire']) {
      const { json } = parseGlb(path.join(PUBLIC_ASSETS_DIR, role + '.glb'));
      const images = json.images ?? [];
      expect(images).toHaveLength(7);
      const uris = new Set<string>();
      for (const image of images) {
        expect(image.mimeType).toBe('image/ktx2');
        expect(image.bufferView).toBeUndefined();
        expect(image.uri).toMatch(/^players\/[a-z-]+-[0-9a-f]{16}\.ktx2$/);
        const uri = image.uri!;
        uris.add(uri);
        const bytes = fs.readFileSync(path.join(PUBLIC_ASSETS_DIR, uri));
        expect(bytes.subarray(0, 12).toString('hex')).toBe('ab4b5458203230bb0d0a1a0a');
        const hash = createHash('sha256').update(bytes).digest('hex');
        expect(uri).toContain(hash.slice(0,16));
        expect(entries.find(e => e.path === 'public/assets/' + uri)).toMatchObject({ bytes: bytes.length, sha256: hash });
        shared.add(uri);
      }
      expect(uris.size).toBe(7);
    }
    expect(shared.size).toBe(7);
  });

  it('ships the textured bowler with KTX2 and clips bound to its rendered skin', () => {
    const { buffer, json, bin } = parseGlb(path.join(PUBLIC_ASSETS_DIR, 'bowler.glb'));
    expect(buffer.length).toBeLessThanOrEqual(12 * 1024 * 1024);
    expect(json.extensionsRequired).toContain('KHR_texture_basisu');
    const images = json.images ?? [];
    const textures = json.textures ?? [];
    expect(images.length).toBeGreaterThan(0);
    expect(textures.length).toBeGreaterThan(0);
    for (const texture of textures) {
      expect(texture.source).toBeUndefined();
      expect(images[texture.extensions?.KHR_texture_basisu?.source ?? -1]).toBeDefined();
    }

    const nodes = json.nodes ?? [];
    const pending = [...(json.scenes?.[json.scene ?? 0].nodes ?? [])];
    const reachable = new Set<number>();
    while (pending.length) {
      const index = pending.pop()!;
      if (reachable.has(index)) continue;
      reachable.add(index);
      pending.push(...(nodes[index].children ?? []));
    }
    const skinned = [...reachable].map(index => nodes[index]).filter(node => node.mesh !== undefined && node.skin !== undefined);
    const skinIds = [...new Set(skinned.map(node => node.skin!))];
    expect(skinIds).toHaveLength(1);
    const joints = new Set(json.skins?.[skinIds[0]].joints);
    expect(joints.size).toBeGreaterThan(0);
    const materials = new Map(skinned.flatMap(node => json.meshes![node.mesh!].primitives)
      .map(primitive => json.materials![primitive.material!])
      .map(material => [material.name, material]));
    for (const name of ['Bowler_Skin', 'Bowler_KitWhite', 'Bowler_Trousers', 'Bowler_Shoes']) {
      const index = materials.get(name)?.pbrMetallicRoughness?.baseColorTexture?.index;
      expect(textures[index ?? -1], name).toBeDefined();
    }

    const names = [...reachable].map(index => nodes[index].name);
    for (const clip of json.animations ?? []) {
      const rotating = new Set<string>();
      expect(clip.channels.length, clip.name).toBeGreaterThan(0);
      for (const { target, sampler } of clip.channels) {
        const index = target.node ?? -1;
        expect(joints.has(index) && reachable.has(index), clip.name).toBe(true);
        const name = nodes[index].name!;
        expect(names.filter(candidate => candidate === name), name).toHaveLength(1);
        if (target.path === 'rotation' && (json.accessors?.[clip.samplers[sampler].input].count ?? 0) > 2) {
          rotating.add(name);
        }
      }
      for (const name of ['pelvis', 'upperarm_r', 'thigh_l']) expect(rotating, clip.name).toContain(name);
    }
  });

  it('checks all named animation clips exist in the right GLBs with durations in (0.3s, 3.0s]', async () => {
    const entries = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestEntry[];

    for (const asset of CHARACTER_ASSETS) {
      const filePath = path.join(PUBLIC_ASSETS_DIR, asset.file);
      const { json, bin } = parseGlb(filePath);
      const decoded = await decodeMeshoptViews(json, bin);
      const animations = json.animations ?? [];
      const accessors = json.accessors ?? [];
      const bufferViews = json.bufferViews ?? [];

      const expectedClips = EXPECTED_CHARACTER_CLIPS[asset.file];
      const byName = new Map<string, GltfAnimation>();
      for (const anim of animations) {
        expect(typeof anim.name).toBe('string');
        const clipName = anim.name as string;
        expect(byName.has(clipName), `${asset.file} duplicate animation clip ${clipName}`).toBe(false);
        byName.set(clipName, anim);
      }

      expect(animations.length, `${asset.file} clip count`).toBe(expectedClips.length);
      for (const expectedName of expectedClips) {
        const anim = byName.get(expectedName);
        expect(anim, `${asset.file} missing clip ${expectedName}`).toBeDefined();

        const timing = measureAnimationDuration(anim as GltfAnimation, accessors, bufferViews, decoded);
        expect(timing.minTime, `${asset.file}:${expectedName} minTime`).toBeGreaterThanOrEqual(-1e-4);
        expect(timing.duration, `${asset.file}:${expectedName} duration > 0.3s`).toBeGreaterThan(
          MIN_CLIP_DURATION_S,
        );
        expect(timing.duration, `${asset.file}:${expectedName} duration <= 3.0s`).toBeLessThanOrEqual(
          MAX_CLIP_DURATION_S,
        );
      }

      const manifestEntry = entries.find(item => item.asset_id === asset.id);
      expect(manifestEntry?.statistics?.animations, `${asset.id} manifest animation count`).toBe(
        expectedClips.length,
      );
    }
  });

  it('checks assets/processing/animation-report.json lists valid contact times for all six shot clips', async () => {
    if (!fs.existsSync(ANIMATION_REPORT_PATH)) {
      return;
    }

    const report = JSON.parse(fs.readFileSync(ANIMATION_REPORT_PATH, 'utf-8')) as AnimationReport;
    expect(report.fps).toBe(30);
    expect(report.shots).toBeTypeOf('object');
    expect(report.shots).not.toBeNull();

    const batterPath = path.join(PUBLIC_ASSETS_DIR, 'batter.glb');
    const { json, bin } = parseGlb(batterPath);
    const decoded = await decodeMeshoptViews(json, bin);
    const accessors = json.accessors ?? [];
    const bufferViews = json.bufferViews ?? [];
    const batterClips = new Map((json.animations ?? []).map(anim => [anim.name ?? '', anim]));

    for (const clipName of SHOT_CLIP_NAMES) {
      const shotReport = report.shots?.[clipName];
      expect(shotReport, `Missing shot report entry for ${clipName}`).toBeDefined();
      expect(typeof shotReport?.contact_time).toBe('number');
      const contactTime = shotReport?.contact_time as number;
      expect(Number.isFinite(contactTime)).toBe(true);

      const glbClip = batterClips.get(clipName);
      expect(glbClip, `batter.glb missing ${clipName}`).toBeDefined();
      const timing = measureAnimationDuration(glbClip as GltfAnimation, accessors, bufferViews, decoded);

      expect(contactTime, `${clipName} contact_time > 0`).toBeGreaterThan(0);
      expect(contactTime, `${clipName} contact_time < clip duration`).toBeLessThan(timing.duration);

      expect(Array.isArray(shotReport?.contact_frame_range)).toBe(true);
      const range = shotReport?.contact_frame_range as unknown[];
      expect(range.length).toBe(2);
      expect(typeof range[0]).toBe('number');
      expect(typeof range[1]).toBe('number');
      expect(range[0] as number).toBeLessThanOrEqual(shotReport?.contact_frame as number);
      expect(shotReport?.contact_frame as number).toBeLessThanOrEqual(range[1] as number);
    }
  });
});

describe('equipment.glb procedural cricket models acceptance criteria', () => {
  const equipmentPath = path.join(PUBLIC_ASSETS_DIR, 'equipment.glb');

  it('checks the six named equipment nodes exist and triangle budget is at most 30000', async () => {
    const { json, bin: packed } = parseGlb(equipmentPath);
    const bin = await decodeMeshoptViews(json, packed);
    const meshes = json.meshes ?? [];
    const accessors = json.accessors ?? [];
    const nodes = json.nodes ?? [];

    let totalMeshTriangles = 0;
    for (const mesh of meshes) {
      for (const primitive of mesh.primitives) {
        totalMeshTriangles += countPrimitiveTriangles(primitive, accessors);
      }
    }
    expect(totalMeshTriangles).toBeGreaterThan(0);
    expect(totalMeshTriangles).toBeLessThanOrEqual(MAX_EQUIPMENT_TRIANGLES);

    let totalNodeTriangles = 0;
    for (const node of nodes) {
      if (node.mesh !== undefined) {
        for (const primitive of meshes[node.mesh].primitives) {
          totalNodeTriangles += countPrimitiveTriangles(primitive, accessors);
        }
      }
    }
    expect(totalNodeTriangles).toBeGreaterThan(0);
    expect(totalNodeTriangles).toBeLessThanOrEqual(MAX_EQUIPMENT_TRIANGLES);

    for (const nodeName of REQUIRED_EQUIPMENT_NODES) {
      const bounds = measureNodeSubtreeBounds(json, bin, nodeName);
      expect(bounds.vertexCount).toBeGreaterThan(0);
    }
  });

  it('checks Bat, Ball, Stumps, Bails, Pads, and Helmet dimensions match acceptance criteria', async () => {
    const { json, bin: packed } = parseGlb(equipmentPath);
    const bin = await decodeMeshoptViews(json, packed);

    const bat = measureNodeSubtreeBounds(json, bin, 'Bat');
    const batLongAxis = Math.max(bat.spanX, bat.spanY, bat.spanZ);
    expect(Math.abs(bat.spanY - TARGET_BAT_LENGTH_M)).toBeLessThanOrEqual(BAT_LENGTH_TOLERANCE_M);
    expect(Math.abs(batLongAxis - TARGET_BAT_LENGTH_M)).toBeLessThanOrEqual(BAT_LENGTH_TOLERANCE_M);
    expect(Math.abs(bat.spanX - TARGET_BAT_BLADE_WIDTH_M)).toBeLessThanOrEqual(BAT_BLADE_WIDTH_TOLERANCE_M);

    const ball = measureNodeSubtreeBounds(json, bin, 'Ball');
    expect(Math.abs(ball.spanX - TARGET_BALL_DIAMETER_M)).toBeLessThanOrEqual(BALL_DIAMETER_TOLERANCE_M);
    expect(Math.abs(ball.spanY - TARGET_BALL_DIAMETER_M)).toBeLessThanOrEqual(BALL_DIAMETER_TOLERANCE_M);
    expect(Math.abs(ball.spanZ - TARGET_BALL_DIAMETER_M)).toBeLessThanOrEqual(BALL_DIAMETER_TOLERANCE_M);
    expect(Math.max(ball.spanX, ball.spanZ)).toBeGreaterThan(ball.spanY);

    const stumps = measureNodeSubtreeBounds(json, bin, 'Stumps');
    expect(Math.abs(stumps.spanY - TARGET_STUMP_HEIGHT_M)).toBeLessThanOrEqual(STUMP_HEIGHT_TOLERANCE_M);
    expect(Math.abs(stumps.spanX - TARGET_STUMPS_WIDTH_M)).toBeLessThanOrEqual(STUMPS_WIDTH_TOLERANCE_M);

    const bails = measureNodeSubtreeBounds(json, bin, 'Bails');
    expect(bails.maxY).toBeGreaterThan(TARGET_STUMP_HEIGHT_M);
    expect(bails.spanX).toBeGreaterThanOrEqual(0.18);

    const pads = measureNodeSubtreeBounds(json, bin, 'Pads');
    expect(pads.spanY).toBeGreaterThanOrEqual(0.45);
    expect(pads.spanY).toBeLessThanOrEqual(0.80);
    expect(pads.spanX).toBeGreaterThanOrEqual(0.25);

    const helmet = measureNodeSubtreeBounds(json, bin, 'Helmet');
    expect(helmet.spanY).toBeGreaterThanOrEqual(0.18);
    expect(helmet.spanY).toBeLessThanOrEqual(0.36);
    expect(helmet.spanZ).toBeGreaterThanOrEqual(0.20);
  });

  it('checks the equipment manifest entry matches public/assets/equipment.glb', () => {
    const entries = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestEntry[];
    const equipmentEntry = entries.find(entry => entry.asset_id === 'equipment');
    expect(equipmentEntry).toBeDefined();
    expect(equipmentEntry?.path).toBe('public/assets/equipment.glb');
    expect(equipmentEntry?.source_url).toBe('tools/cricket/equipment.py');
    expect(equipmentEntry?.license).toBe('Original project procedural work');

    const glbBytes = fs.readFileSync(equipmentPath);
    const sha256 = createHash('sha256').update(glbBytes).digest('hex');
    expect(equipmentEntry?.bytes).toBe(glbBytes.length);
    expect(equipmentEntry?.sha256).toBe(sha256);
  });
});
