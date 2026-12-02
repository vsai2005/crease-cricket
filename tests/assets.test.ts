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

interface ManifestEntry {
  asset_id?: unknown;
  path?: unknown;
  bytes?: unknown;
  sha256?: unknown;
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
