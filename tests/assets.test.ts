import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');
const MANIFEST_PATH = path.join(REPO_ROOT, 'assets', 'manifest.json');
const PUBLIC_ASSETS_DIR = path.join(REPO_ROOT, 'public', 'assets');

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const GLB_HEADER_BYTES = 12;
const GLB_MAGIC_ASCII = 'glTF';
const GLB_MAGIC_UINT32 = 0x46546c67;
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 0x004e4942;
const MAX_STADIUM_BYTES = 12 * 1024 * 1024;
const MAX_STADIUM_TRIANGLES = 120_000;
const MAX_STADIUM_MATERIALS = 24;
const REQUIRED_STADIUM_NODES = [
  'Pitch',
  'Boundary',
  'Stands',
  'Floodlights',
  'Scoreboard',
  'AdBoards',
] as const;

interface ManifestEntry {
  asset_id?: unknown;
  path?: unknown;
  bytes?: unknown;
  sha256?: unknown;
}

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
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
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

interface GltfMaterial {
  name?: string;
}

interface GltfScene {
  nodes?: number[];
}

interface GltfDocument {
  asset?: { version?: string };
  scene?: number;
  scenes?: GltfScene[];
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  materials?: GltfMaterial[];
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
  parentMatrix: number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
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
      .filter(item => item.isFile() && item.name.toLowerCase().endsWith('.glb'))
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
          const posAccessorIdx = primitive.attributes.POSITION;
          const accessor = accessors[posAccessorIdx];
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
