import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('licences and privacy', () => {
  it('ships the licence text of every library the game imports, in its current version', () => {
    const shipped = read('public/licenses.txt'), { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
    // Only the asset viewer, a developer page, uses these two.
    for (const name of Object.keys(dependencies).filter(n => !n.startsWith('@react-three/'))) {
      const { version } = JSON.parse(read(`node_modules/${name}/package.json`)) as { version: string };
      expect(shipped, `run node tools/licenses.mjs (${name})`).toContain(`${name} ${version} (`);
    }
  });

  it('names every outside source of the asset list on the credits page', () => {
    const credits = read('public/credits.html');
    for (const a of JSON.parse(read('assets/manifest.json')) as { source?: string; path: string }[]) {
      const host = a.source?.match(/^https?:\/\/([^/]+)/)?.[1];
      if (!host || !a.path.startsWith('public/')) continue;
      const known = { 'quaternius.com': 'Quaternius', 'static.makehumancommunity.org': 'MakeHuman', 'dl.polyhaven.org': 'Poly Haven', 'ambientcg.com': 'ambientCG', 'fonts.googleapis.com': 'Barlow Condensed', 'storage.googleapis.com': 'MediaPipe', 'registry.npmjs.org': 'MediaPipe' }[host];
      expect(known, `${a.path}: add ${host} to the credits`).toBeDefined();
      expect(credits).toContain(known);
    }
  });

  it('shows no email address and says where to write', () => {
    for (const page of ['public/privacy.html', 'public/credits.html', 'LICENSE']) expect(read(page)).not.toMatch(/[\w.+-]+@[\w-]+\.\w/);
    expect(read('public/privacy.html')).toContain('https://github.com/vsai2005/crease-cricket/issues');
  });
});
