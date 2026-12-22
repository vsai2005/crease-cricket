// Collects the licence texts of the libraries that are part of the player's download: node tools/licenses.mjs
// Run again after a library changes; tests/legal.test.ts compares the versions.
import { readdir, readFile, writeFile } from 'node:fs/promises';

export const SHIPPED = ['three', 'react', 'react-dom', 'scheduler', 'zustand', 'jolt-physics', 'postprocessing', 'n8ao', '@mediapipe/tasks-vision'];
const APACHE = 'Licensed under the Apache License, Version 2.0. The full text is at https://www.apache.org/licenses/LICENSE-2.0';

const parts = [];
for (const name of SHIPPED) {
  const folder = `node_modules/${name}/`, { version, license } = JSON.parse(await readFile(`${folder}package.json`, 'utf8'));
  const file = (await readdir(folder)).find(f => /^(licen[cs]e|copying)/i.test(f));
  const text = file ? (await readFile(folder + file, 'utf8')).trim() : license === 'Apache-2.0' ? APACHE : null;
  if (!text) throw new Error(`${name}: no licence text`);
  parts.push(`${name} ${version} (${license})\n${'='.repeat(60)}\n${text}\n`);
}
await writeFile('public/licenses.txt', `Libraries in the CREASE game and their licences\n\n${parts.join('\n\n')}`);
console.log(`${SHIPPED.length} licences written`);
