import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, versionOf } from './asset_versions.mjs';

const CACHE_PREFIX = 'crease-precache-';
// Also skips Azure's config file. Azure answers requests for it with 404, and one missing file stops the whole offline
// copy from installing.
const OUTPUTS = new Set(['sw.js', 'precache.json', 'staticwebapp.config.json']);

const workerHandlers = `
// ASSETS and OPTIONAL: address -> [version, integrity]. Saved files are filed under address + version.
const has = (list, path) => Object.prototype.hasOwnProperty.call(list, path);
const key = (path) => path + '?v=' + (ASSETS[path] ?? OPTIONAL[path])[0];
// Files whose name already carries a hash. The game asks for them without a version.
const HASHED_NAME = /-[\\w-]{8}\\.(?:js|css|wasm)$|^\\/assets\\/players\\//;

// Asks with the address the game uses, so a file it has just loaded comes from the browser's own copy. The integrity check
// refuses a stale copy, or a file from another version while the site is being updated.
async function download(path) {
  const url = path.startsWith('/assets/') && !HASHED_NAME.test(path) ? key(path) : path;
  const get = async (cache) => {
    const response = await fetch(new Request(url, { cache, integrity: (ASSETS[path] ?? OPTIONAL[path])[1], redirect: 'error' }));
    if (!response.ok) throw new TypeError(path + ': ' + response.status);
    return response;
  };
  try { return await get('default'); } catch { return get('reload'); }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const save = async (path) => {
      const name = key(path);
      if (await cache.match(name)) return; // from an install that was cut short
      // Unchanged files are copied from the version saved before. Optional ones are only kept, never downloaded here.
      const file = await caches.match(name) ?? (has(ASSETS, path) ? await download(path) : undefined);
      if (file) await cache.put(name, file);
    };
    // One file that fails must not throw away the others still on their way: they are saved, and the next try needs only the rest.
    const failed = (await Promise.allSettled([...Object.keys(ASSETS), ...Object.keys(OPTIONAL)].map(save))).find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  })());
});

// An open page keeps the worker it started with, so an update cannot disturb a match. A page asks the new worker to take over
// when it already runs that version itself (it names its own script), or when the player asked for the update (no script).
self.addEventListener('message', (event) => {
  // On a first visit the page loads before there is a worker. It names the optional files it uses, so that they are saved
  // too and the game also starts offline the next time.
  if (event.data?.type === 'crease:keep') {
    const files = Array.isArray(event.data.files) ? event.data.files.filter((path) => typeof path === 'string' && has(OPTIONAL, path)) : [];
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.all(files.map(async (path) => {
      if (!await cache.match(key(path))) await cache.put(key(path), await download(path)).catch(() => undefined);
    }))).catch(() => undefined));
    return;
  }
  if (event.data?.type !== 'crease:take-over') return;
  const accepted = !event.data.script || has(ASSETS, event.data.script);
  event.ports[0]?.postMessage(accepted);
  if (accepted) event.waitUntil(self.skipWaiting());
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
    const cached = await cache.match(key(asset));
    if (cached) return cached;
  }
  try {
    return await fetch(request);
  } catch (error) {
    if (!navigation) throw error;
    return (asset ? await cache.match(key(asset)) : undefined) ?? await cache.match(key('/index.html')) ?? Response.error();
  }
}

async function serveOptional(request, asset) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(key(asset));
  if (cached) return cached;
  const response = await fetch(request);
  // A full disk must not cost the player the file that has just arrived.
  if (response.ok) await cache.put(key(asset), response.clone()).catch(() => undefined);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // A page from a newer version asks for its own files. The saved ones are the wrong version, so the network answers.
  const list = has(ASSETS, url.pathname) ? ASSETS : has(OPTIONAL, url.pathname) ? OPTIONAL : null;
  const version = url.searchParams.get('v');
  if (list && version && version !== list[url.pathname][0]) return;

  if (list === OPTIONAL) return event.respondWith(serveOptional(request, url.pathname));
  const navigation = request.mode === 'navigate';
  const index = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname + '/index.html';
  const asset = list ? url.pathname : navigation && has(ASSETS, index) ? index : null;
  if (asset || navigation) event.respondWith(serve(request, asset, navigation));
});
`;

// Skip benchmark-only pose models and the stadium source PNGs. Runtime maps are packed in stadium.glb.
const NOT_PRECACHED = /^(?:models\/pose_landmarker_(?:full|heavy)\.task|assets\/textures\/stadium_[a-z_]+\.png)$/;

// Downloaded only when used, then kept for offline play: the graphics settings' own files (a phone never needs the
// computer's stadium of 15 MB), and camera tracking. A manual
// match should not compete with unused pose models or three WASM variants.
const OPTIONAL_ASSET = /^(?:assets\/(?:(?:batter|squad)_premium\.glb|stadium(?:_phone|_seats)?\.glb|textures\/(?:turf_scan|crowd_people)\.ktx2|env\/stadium_dusk\.hdr|stadium_seats_light\.bin|(?:mediapipe|pose\.worker|free)-[^/]+\.js)|models\/pose_landmarker_lite\.task|wasm\/vision_wasm_[^/]+\.(?:js|wasm))$/;

// Sources of packed maps and models of the asset viewer: in public/ for the tools, of no use to players.
const NOT_SHIPPED = /^(?:textures\/stadium_[a-z_]+\.png|quaternius_base\.glb|athlete\.glb)$/;

export async function dropSources(directory) {
  const folder = join(directory, 'assets');
  const names = (await readdir(folder, { recursive: true })).map((name) => name.replaceAll('\\', '/')).filter((name) => NOT_SHIPPED.test(name));
  await Promise.all(names.map((name) => rm(join(folder, name))));
  return names.length;
}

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
      assets.push({
        url: '/' + parts.map(encodeURIComponent).join('/'), bytes: bytes.length, sha256: sha256(bytes),
        integrity: `sha256-${sha256(bytes, 'base64')}`,
      });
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
  const list = (files) => JSON.stringify(Object.fromEntries(files.map(({ url, sha256: sha, integrity }) => [url, [versionOf(sha), integrity]])));
  const worker = `// Generated from the Vite output.\nconst CACHE_PREFIX = ${JSON.stringify(CACHE_PREFIX)};\n`
    + `const CACHE_NAME = ${JSON.stringify(cacheName)};\nconst ASSETS = ${list(assets)};\nconst OPTIONAL = ${list(optional)};\n`
    + workerHandlers;
  await writeFile(join(directory, 'precache.json'), `${JSON.stringify(precache, null, 2)}\n`);
  await writeFile(join(directory, 'sw.js'), worker);
  return precache;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await dropSources(resolve(process.argv[2] ?? 'dist'));
  const { cacheName, assets } = await buildPwa(process.argv[2]);
  console.log(`Prepared ${assets.length} offline assets in ${cacheName}.`);
}
