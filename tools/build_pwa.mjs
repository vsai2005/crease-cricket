import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CACHE_PREFIX = 'crease-precache-';
// Also skips Azure's config file. Azure answers requests for it with 404, and one missing file stops the whole offline
// copy from installing.
const OUTPUTS = new Set(['sw.js', 'precache.json', 'staticwebapp.config.json']);

const workerHandlers = `
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...ASSETS].map((path) => new Request(path, { cache: 'reload', redirect: 'error' })));
    // Take over as soon as the new version is cached: phones rarely close the tab, so waiting meant the old game forever.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function serve(request, asset, navigation) {
  const cache = await caches.open(CACHE_NAME);
  // Pages are network-first (the saved copy only offline), so a new deploy shows on the next load; hashed files and
  // models stay cache-first.
  if (asset && !navigation) {
    const cached = await cache.match(asset);
    if (cached) return cached;
  }
  try {
    return await fetch(request);
  } catch (error) {
    if (!navigation) throw error;
    return (asset ? await cache.match(asset) : undefined) ?? await cache.match('/index.html') ?? Response.error();
  }
}

async function serveOptional(request, asset) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(asset);
  if (cached) return cached;
  const response = await fetch(request);
  // A full disk must not cost the player the file that has just arrived.
  if (response.ok) await cache.put(asset, response.clone()).catch(() => undefined);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (OPTIONAL.has(url.pathname)) return event.respondWith(serveOptional(request, url.pathname));
  const navigation = request.mode === 'navigate';
  const index = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname + '/index.html';
  const asset = ASSETS.has(url.pathname) ? url.pathname : navigation && ASSETS.has(index) ? index : null;
  if (asset || navigation) event.respondWith(serve(request, asset, navigation));
});
`;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Skip benchmark-only pose models and the stadium source PNGs. Runtime maps are packed in stadium.glb.
const NOT_PRECACHED = /^(?:models\/pose_landmarker_(?:full|heavy)\.task|assets\/textures\/stadium_[a-z_]+\.png)$/;

// Downloaded only when used, then kept for offline play: the graphics settings' own files, and camera tracking. A manual
// match should not compete with unused pose models or three WASM variants.
const OPTIONAL_ASSET = /^(?:assets\/(?:(?:batter|squad)_premium\.glb|textures\/(?:turf_scan|crowd_people)\.ktx2|stadium_seats_light\.bin|(?:mediapipe|pose\.worker|free)-[^/]+\.js)|models\/pose_landmarker_lite\.task|wasm\/vision_wasm_[^/]+\.(?:js|wasm))$/;

async function readAssets(root, parent = []) {
  const folder = join(root, ...parent);
  const entries = await readdir(folder, { withFileTypes: true });
  const assets = [];
  for (const entry of entries) {
    if (parent.length === 0 && OUTPUTS.has(entry.name)) continue;
    const parts = [...parent, entry.name];
    if (entry.isDirectory()) {
      assets.push(...await readAssets(root, parts));
    } else if (entry.isFile()) {
      if (NOT_PRECACHED.test(parts.join('/'))) continue;
      const bytes = await readFile(join(root, ...parts));
      assets.push({ url: '/' + parts.map(encodeURIComponent).join('/'), bytes: bytes.length, sha256: sha256(bytes) });
    }
  }
  return assets;
}

export async function buildPwa(outputDirectory = 'dist') {
  const directory = resolve(outputDirectory);
  const found = await readAssets(directory);
  const isOptional = ({ url }) => OPTIONAL_ASSET.test(url.slice(1));
  const assets = found.filter((asset) => !isOptional(asset)), optional = found.filter(isOptional);
  optional.sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
  assets.sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
  if (!assets.some(({ url }) => url === '/index.html')) throw new Error(`No built index.html found in ${directory}. Run Vite first.`);

  const version = sha256(JSON.stringify({ cachePrefix: CACHE_PREFIX, workerHandlers, assets, optional }));
  const cacheName = `${CACHE_PREFIX}${version}`;
  const precache = { version, cacheName, assets, optional };
  const worker = `// Generated from the Vite output.\nconst CACHE_PREFIX = ${JSON.stringify(CACHE_PREFIX)};\n`
    + `const CACHE_NAME = ${JSON.stringify(cacheName)};\nconst ASSETS = new Set(${JSON.stringify(assets.map(({ url }) => url))});\n`
    + `const OPTIONAL = new Set(${JSON.stringify(optional.map(({ url }) => url))});\n`
    + workerHandlers;
  await writeFile(join(directory, 'precache.json'), `${JSON.stringify(precache, null, 2)}\n`);
  await writeFile(join(directory, 'sw.js'), worker);
  return precache;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { cacheName, assets } = await buildPwa(process.argv[2]);
  console.log(`Prepared ${assets.length} offline assets in ${cacheName}.`);
}
