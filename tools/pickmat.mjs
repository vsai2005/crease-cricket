// Stage 8A: which stadium material is under given screen points of the broadcast view (dev server :45173).
// Usage: node tools/pickmat.mjs "x,y x,y ..."   (1280x720 viewport)
import { chromium } from '@playwright/test';
const pts = (process.argv[2] ?? '300,240').split(' ').map(s => s.split(',').map(Number));
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(2500);
const out = await p.evaluate(async (pts) => {
  const a = window.__arena, THREE = await import('/node_modules/.vite/deps/three.js');
  const r = a.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
  return pts.map(([x, y]) => {
    ray.setFromCamera(new THREE.Vector2((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1), a.camera);
    const h = ray.intersectObjects(a.scene.children, true)[0];
    if (!h) return [x, y, 'sky'];
    const m = Array.isArray(h.object.material) ? h.object.material[h.face.materialIndex ?? 0] : h.object.material;
    return [x, y, h.object.name, m?.name, h.point.toArray().map(v => +v.toFixed(1))];
  });
}, pts);
await p.screenshot({ path: 'test-results/shots/pickmat.png' });
console.log(out.map(o => JSON.stringify(o)).join('\n'));
await b.close();
