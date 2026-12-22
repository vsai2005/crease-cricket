import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script without types
import { dropLevels, readGlb, slim } from '../tools/slim_stadium.mjs';

const asset = (name: string) => readFileSync(new URL(`../public/assets/${name}`, import.meta.url));
const names = (bytes: Buffer) => (readGlb(bytes).gltf.nodes as { name: string }[]).map(n => n.name);

describe('the stadium for phones', () => {
  it('is cut from the current stadium: everything but the single seats, which are a file of their own', () => {
    const made = slim(asset('stadium.glb')) as Record<string, Buffer>;
    for (const [name, bytes] of Object.entries(made)) expect(bytes.equals(asset(name)), `${name}: run node tools/slim_stadium.mjs`).toBe(true);
    expect([...names(made['stadium_phone.glb']), ...names(made['stadium_seats.glb'])].sort()).toEqual(names(asset('stadium.glb')).sort());
    expect(names(made['stadium_seats.glb'])).toEqual(['Seats']);
    expect(made['stadium_phone.glb'].length).toBeLessThan(5_000_000);
  });

  it('keeps every map; only the light map loses its largest level', () => {
    const pictures = (bytes: Buffer) => { const { gltf, bin } = readGlb(bytes); return new Map((gltf.images as { name: string; bufferView: number }[]).map(im => { const v = gltf.bufferViews[im.bufferView]; return [im.name, bin.subarray(v.byteOffset, v.byteOffset + v.byteLength) as Buffer]; })); };
    const before = pictures(asset('stadium.glb')), after = pictures(asset('stadium_phone.glb'));
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, bytes] of after) if (name !== 'StadiumLight') expect(bytes.equals(before.get(name)!), name).toBe(true);
    const big = before.get('StadiumLight')!, half = after.get('StadiumLight')!;
    expect([big.readUInt32LE(20), half.readUInt32LE(20), big.readUInt32LE(40) - half.readUInt32LE(40)]).toEqual([4096, 2048, 1]);
    // The second level of the big map is the first of the small one, byte for byte.
    const level = (ktx: Buffer, i: number) => { const at = Number(ktx.readBigUInt64LE(80 + i * 24)); return ktx.subarray(at, at + Number(ktx.readBigUInt64LE(88 + i * 24))); };
    expect(level(half, 0).equals(level(big, 1))).toBe(true);
    expect(() => dropLevels(half, 99)).toThrow('Only 12 levels');
  });
});
