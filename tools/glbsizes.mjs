// Realistic players plan step 1: every GLB under public/assets with its size, the character total and the overall total.
// Usage: node tools/glbsizes.mjs [--json]
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const dir = 'public/assets', mb = n => (n / 1024 / 1024).toFixed(2) + ' MB';
const CHARACTERS = new Set(['batter.glb', 'bowler.glb', 'fielder.glb', 'fielder_lod.glb', 'umpire.glb', 'crowd.glb', 'player.glb']);
const rows = readdirSync(dir).filter(f => f.endsWith('.glb')).map(f => ({ file: f, bytes: statSync(join(dir, f)).size, character: CHARACTERS.has(f) }));
rows.sort((a, b) => b.bytes - a.bytes);
const total = rows.reduce((s, r) => s + r.bytes, 0), chars = rows.filter(r => r.character).reduce((s, r) => s + r.bytes, 0);
if (process.argv.includes('--json')) console.log(JSON.stringify({ rows, total, characters: chars }));
else {
  for (const r of rows) console.log(`${r.file.padEnd(22)} ${mb(r.bytes).padStart(10)}${r.character ? '  (character)' : ''}${r.bytes > 12 * 1024 * 1024 && r.character ? '  OVER 12 MB' : ''}`);
  console.log(`${'characters'.padEnd(22)} ${mb(chars).padStart(10)}`);
  console.log(`${'total'.padEnd(22)} ${mb(total).padStart(10)}`);
}
