import { describe, expect, it } from 'vitest';
import { dataCodewords, dataPath, encodeQr, formatBits, functionLayout, maskFn, rsDivisor, rsRemainder } from '../packages/phone-link/qr';

/** A mini scanner: reads format bits, unmasks, follows the zig-zag, de-interleaves, checks Reed-Solomon, parses. */
function decode(m: boolean[][]): string {
  const size = m.length, ver = (size - 17) / 4;
  let fb = 0;
  for (let i = 0; i <= 5; i++) fb |= (m[i][8] ? 1 : 0) << i;
  fb |= (m[7][8] ? 1 : 0) << 6; fb |= (m[8][8] ? 1 : 0) << 7; fb |= (m[8][7] ? 1 : 0) << 8;
  for (let i = 9; i < 15; i++) fb |= (m[8][14 - i] ? 1 : 0) << i;
  let mask = -1; for (let k = 0; k < 8; k++) if (formatBits(k) === fb) mask = k;
  if (mask < 0) throw new Error('format bits invalid');
  let fb2 = 0; // second copy must agree
  for (let i = 0; i < 8; i++) fb2 |= (m[8][size - 1 - i] ? 1 : 0) << i;
  for (let i = 8; i < 15; i++) fb2 |= (m[size - 15 + i][8] ? 1 : 0) << i;
  if (fb2 !== fb) throw new Error('format copies differ');
  const { fn } = functionLayout(ver), f = maskFn(mask), bits = dataPath(fn).map(([x, y]) => m[y][x] !== f(x, y));
  const cw: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) cw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  const nb = [-1, 1, 1, 1, 2, 2, 4][ver], ecc = [-1, 10, 16, 26, 18, 24, 16][ver], total = dataCodewords(ver) + ecc * nb;
  const nShort = nb - (total % nb), shortLen = Math.floor(total / nb);
  const blocks: number[][] = Array.from({ length: nb }, () => []);
  let k = 0;
  for (let i = 0; i < shortLen + 1; i++) for (let j = 0; j < nb; j++) {
    if (i === shortLen - ecc && j < nShort) continue; // short blocks have no byte here (encoder placeholder)
    if (k < total) blocks[j].push(cw[k++]);
  }
  const div = rsDivisor(ecc), data: number[] = [];
  for (const b of blocks) {
    const d = b.slice(0, b.length - ecc), e = b.slice(b.length - ecc);
    expect(rsRemainder(d, div)).toEqual(e); // error correction consistent
    data.push(...d);
  }
  const all = data.flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(s => (b >>> s) & 1));
  const read = (o: number, n: number) => all.slice(o, o + n).reduce((a, b) => (a << 1) | b, 0);
  if (read(0, 4) !== 0b0100) throw new Error('not byte mode');
  const len = read(4, 8), bytes = Array.from({ length: len }, (_, i) => read(12 + i * 8, 8));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

describe('QR encoder (pairing link)', () => {
  it('matches the published capacity and format tables', () => {
    expect([1, 2, 3, 4, 5, 6].map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108]); // byte-mode level M data codewords
    expect(formatBits(0).toString(2)).toBe('101010000010010'); // level M, mask 0 (ISO 18004 table C.1)
  });
  it('round-trips through a scanner-style decode at every size used', () => {
    for (const text of ['A', 'https://192.168.29.200:45174/phone.html?room=1234', 'x'.repeat(100), 'https://localhost:45174/phone.html?room=9999']) {
      const m = encodeQr(text);
      expect(decode(m)).toBe(text);
    }
  });
  it('draws the finder patterns and timing lines', () => {
    const m = encodeQr('https://192.168.29.200:45174/phone.html?room=1234'), n = m.length;
    expect(n).toBe(33); // version 4
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) { expect(m[cy][cx]).toBe(true); expect(m[cy][cx + 2]).toBe(false); expect(m[cy][cx + 3]).toBe(true); }
    for (let i = 8; i < n - 8; i++) expect(m[6][i]).toBe(i % 2 === 0);
  });
  it('refuses text that does not fit', () => { expect(() => encodeQr('y'.repeat(200))).toThrow(); });
});
