// Verify both GPU sharing and offline reload on a fresh production profile.
import assert from 'node:assert/strict';
import { graphicsChrome } from './graphicsChrome.mjs';

const browser = await graphicsChrome();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto((process.argv[2] ?? 'http://127.0.0.1:4173/') + '?gfx=balanced&probe=1');
  for (const state of ['online', 'offline']) {
    if (state === 'offline') {
      await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 90000 });
      await page.context().setOffline(true);
      await page.reload();
    }
    await page.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
    const measurements = await page.evaluate(async () => {
      const a = window.__arena;
      await a.ready;
      await a.extrasReady;
      const seen = new Map();
      const actors = [a.batter, a.bowler, a.fielders[0], a.fielders[1], a.umpires[0]];
      for (const actor of actors) actor.root.traverse(o => {
        if (!o.isSkinnedMesh || o.name !== 'CharacterMerged') return;
        for (const m of [o.material].flat()) for (const t of [m.map, m.normalMap]) {
          if (!t?.isCompressedTexture) continue;
          if (!seen.has(t.name)) seen.set(t.name, new Set());
          seen.get(t.name).add(t);
        }
      });
      const maps = {};
      for (const [name, textures] of seen) {
        const handles = new Set();
        for (const t of textures) {
          a.renderer.initTexture(t);
          handles.add(a.renderer.properties.get(t).__webglTexture);
        }
        maps[name] = { objects: textures.size, handles: handles.has(undefined) ? 0 : handles.size };
      }
      const requests = performance.getEntriesByType('resource').filter(r => r.name.includes('/assets/players/'));
      return { maps, requests: requests.length, cached: requests.filter(r => r.workerStart > 0).length };
    });
    console.log(JSON.stringify({state, ...measurements}));
    assert.equal(measurements.requests, 7);
    if (state === 'offline') assert.equal(measurements.cached, 7);
    assert.equal(Object.keys(measurements.maps).length, 7);
    for (const map of Object.values(measurements.maps)) assert.deepEqual(map, {objects: 1, handles: 1});
    assert.deepEqual(errors, []);
  }
} finally { await browser.close(); }
