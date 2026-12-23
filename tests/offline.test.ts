import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalTelemetry } from '../packages/telemetry/index.ts';
import { loadedFiles } from '../apps/web/src/appUpdate.ts';

interface PrecacheManifest {
  version: string;
  cacheName: string;
  optional: Array<{ url: string }>;
  assets: Array<{ url: string; bytes: number; sha256: string }>;
}

// @ts-expect-error The Vite postprocessor is a standalone Node script without TypeScript declarations.
import { buildPwa as buildPwaScript } from '../tools/build_pwa.mjs';
const buildPwa: (directory: string) => Promise<PrecacheManifest> = buildPwaScript;

const fixtures: string[] = [];

async function buildFixture(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), 'crease-offline-test-'));
  fixtures.push(directory);
  for (const [path, bytes] of Object.entries(files)) {
    const parts = path.split('/');
    await mkdir(join(directory, ...parts.slice(0, -1)), { recursive: true });
    await writeFile(join(directory, ...parts), bytes);
  }
  return directory;
}

const ORIGIN = 'https://cricket.example';

/** An in-memory CacheStorage with the few methods the worker uses. */
class FakeCaches {
  full = false;
  private readonly stores = new Map<string, Map<string, Response>>();
  saved(name: string) { return [...this.stores.get(name)?.keys() ?? []]; }
  async keys() { return [...this.stores.keys()]; }
  async delete(name: string) { return this.stores.delete(name); }
  async match(key: string) {
    for (const store of this.stores.values()) if (store.has(key)) return store.get(key)!.clone();
    return undefined;
  }
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    const store = this.stores.get(name)!;
    return {
      match: async (key: string) => store.get(key)?.clone(),
      put: async (key: string, response: Response) => {
        if (this.full) throw new DOMException('full', 'QuotaExceededError');
        store.set(key, response);
      },
    };
  }
}

/** Serves a build directory and checks integrity, as a browser does. */
class FakeSite {
  offline = false;
  /** What the browser's own cache still holds, by path. Only a request with cache 'reload' gets past it. */
  stale: Record<string, string> = {};
  readonly missing = new Set<string>();
  /** Files that arrive late, by path (ms). */
  slow: Record<string, number> = {};
  readonly requests: Array<{ url: string; cache: string; integrity: string; redirect: string }> = [];
  constructor(private readonly directory: string) {}
  readonly fetch = async (request: { url: string; cache?: string; integrity?: string; redirect?: string }) => {
    const { url, cache = '', integrity = '', redirect = '' } = request, path = new URL(url).pathname;
    this.requests.push({ url, cache, integrity, redirect });
    if (this.offline) throw new TypeError('offline');
    if (this.missing.has(path)) return new Response('missing', { status: 404 });
    if (this.slow[path]) await new Promise(done => setTimeout(done, this.slow[path]));
    const body = cache === 'default' && this.stale[path] !== undefined ? this.stale[path]
      : await readFile(join(this.directory, ...decodeURIComponent(path).split('/')), 'utf8');
    if (integrity && integrity !== `sha256-${createHash('sha256').update(body).digest('base64')}`) throw new TypeError(`${path}: integrity`);
    return new Response(body);
  };
}

/** Runs the built sw.js and sends it events. */
async function startWorker(directory: string, caches: FakeCaches, site: FakeSite) {
  type Handler = (event: object) => void;
  const listeners = new Map<string, Handler>(), claim = vi.fn(async () => undefined), skipWaiting = vi.fn(async () => undefined);
  class LocalRequest extends Request {
    constructor(path: string, options: RequestInit) { super(new URL(path, ORIGIN), options); }
  }
  runInNewContext(await readFile(join(directory, 'sw.js'), 'utf8'), {
    caches, fetch: site.fetch, URL, Request: LocalRequest, Response, TypeError,
    self: { location: { origin: ORIGIN }, clients: { claim }, skipWaiting, addEventListener: listeners.set.bind(listeners) },
  });
  return {
    claim, skipWaiting,
    async run(name: 'install' | 'activate') {
      let job: Promise<void> | undefined;
      listeners.get(name)!({ waitUntil: (operation: Promise<void>) => { job = operation; } });
      expect(job).toBeDefined();
      await job;
    },
    /** The text of the worker's answer, or undefined when it leaves the request to the browser. */
    async text(path: string, mode = 'navigate', method = 'GET') {
      let job: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: { url: new URL(path, ORIGIN).href, mode, method, headers: new Headers() },
        respondWith: (response: Promise<Response>) => { job = response; },
      });
      return (await job)?.text();
    },
    async keep(...files: unknown[]) {
      let job: Promise<void> | undefined;
      listeners.get('message')!({ data: { type: 'crease:keep', files }, ports: [], waitUntil: (operation: Promise<void>) => { job = operation; } });
      await job;
    },
    ask: (script: string | undefined) => new Promise<unknown>(resolve => {
      listeners.get('message')!({ data: { type: 'crease:take-over', script }, ports: [{ postMessage: resolve }], waitUntil: () => undefined });
    }),
  };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(fixtures.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('versioned precache', () => {
  it('hashes actual Vite output and ordered URLs, excluding the generated worker and list', async () => {
    const directory = await buildFixture({
      'index.html': 'Cricket', 'apps/motion-lab/index.html': 'Pose', 'assets/fielder.glb': 'mesh1',
      'assets/worker-A.js': 'worker', 'models/lite.task': 'model', 'wasm/landmarker.wasm': 'wasm',
      'fonts/Local Family.woff2': 'woff2',
    });
    const first = await buildPwa(directory);
    expect(first.assets.map(({ url }) => url)).toEqual([
      '/apps/motion-lab/index.html', '/assets/fielder.glb', '/assets/worker-A.js', '/fonts/Local%20Family.woff2',
      '/index.html', '/models/lite.task', '/wasm/landmarker.wasm',
    ]);
    expect(JSON.parse(await readFile(join(directory, 'precache.json'), 'utf8'))).toEqual(first);
    expect(await buildPwa(directory)).toEqual(first);
    await writeFile(join(directory, 'assets', 'stadium.glb'), 'mesh2');
    const changed = await buildPwa(directory);
    expect(changed.version).not.toBe(first.version);
    expect(changed.assets.map(({ url, bytes }) => ({ url, bytes }))).toEqual(first.assets.map(({ url, bytes }) => ({ url, bytes })));
    expect(await readFile(join(directory, 'sw.js'), 'utf8')).toContain(changed.cacheName);
  });

  it('leaves out the Azure config file, which visitors cannot download', async () => {
    const directory = await buildFixture({ 'index.html': 'Cricket', 'staticwebapp.config.json': '{}' });
    const { assets, optional } = await buildPwa(directory);
    expect([...assets, ...optional].map(({ url }) => url)).toEqual(['/index.html']);
  });

  it('rejects output without the game entry point', async () => {
    const directory = await buildFixture({ 'assets/chunk.js': 'chunk' });
    await expect(buildPwa(directory)).rejects.toThrow(/Run Vite first/);
  });

  it('installs only local assets, cleans old game caches and serves game and lab offline', async () => {
    const files = {
      'index.html': 'Game', 'apps/motion-lab/index.html': 'Lab', 'assets/v.js': 'Chunk',
      'assets/fielder.glb': 'Packed', 'assets/free-A.js': 'Controls',
      'models/pose_landmarker_lite.task': 'Lite', 'wasm/vision_wasm_internal.wasm': 'Vision',
    };
    const directory = await buildFixture({ ...files, 'assets/textures/stadium_grass_color.png': 'Source only' });
    const { cacheName, optional } = await buildPwa(directory);
    const caches = new FakeCaches();
    await caches.open('crease-precache-old');
    await caches.open('unrelated-cache');
    const site = new FakeSite(directory), worker = await startWorker(directory, caches, site);
    await worker.run('install');
    await worker.run('activate');
    const deferred = ['/assets/free-A.js', '/models/pose_landmarker_lite.task', '/wasm/vision_wasm_internal.wasm'];
    expect(optional.map(a => a.url)).toEqual(deferred);
    expect(site.requests.map(({ url }) => new URL(url).pathname).sort())
      .toEqual(Object.keys(files).map(f => '/' + f).filter(f => !deferred.includes(f)).sort());
    expect(site.requests.every(({ redirect, integrity }) => redirect === 'error' && integrity.startsWith('sha256-'))).toBe(true);
    expect(await caches.keys()).toEqual(['unrelated-cache', cacheName]);
    expect(worker.claim).toHaveBeenCalledOnce();

    // Camera files come from an earlier online session.
    for (const path of deferred) await worker.text(path, 'cors');
    site.requests.length = 0;
    site.offline = true;
    expect(await worker.text('/')).toBe('Game');
    expect(await worker.text('/apps/motion-lab')).toBe('Lab');
    expect(await worker.text('/apps/motion-lab/')).toBe('Lab');
    // Pages try the network first (a new deploy shows on the next load) and fall back to the saved page offline.
    expect(site.requests).toHaveLength(3);
    expect(await worker.text('/assets/v.js?build=1', 'cors')).toBe('Chunk');
    expect(await worker.text('/assets/fielder.glb', 'cors')).toBe('Packed');
    expect(await worker.text('/assets/free-A.js', 'cors')).toBe('Controls');
    expect(await worker.text('/models/pose_landmarker_lite.task', 'cors')).toBe('Lite');
    expect(await worker.text('/wasm/vision_wasm_internal.wasm', 'cors')).toBe('Vision');
    expect(site.requests).toHaveLength(3); // saved files need no network
    expect(await worker.text('/match/replay')).toBe('Game');
    expect(await worker.text('/', 'cors', 'POST')).toBeUndefined();
    expect(await worker.text('https://other.example/foreign.js')).toBeUndefined();
    expect(site.requests).toHaveLength(4);
  });

  it('downloads only the changed files of an update and keeps the optional ones', async () => {
    const directory = await buildFixture({
      'index.html': 'Game 1', 'assets/game-AAAAAAAA.js': 'Code 1', 'assets/fielder.glb': 'Stadium', 'assets/batter.glb': 'Batter 1',
      'assets/batter_premium.glb': 'Premium', 'assets/squad_premium.glb': 'Squad 1',
    });
    await buildPwa(directory);
    const caches = new FakeCaches(), site = new FakeSite(directory), first = await startWorker(directory, caches, site);
    await first.run('install');
    await first.run('activate');
    for (const path of ['/assets/batter_premium.glb', '/assets/squad_premium.glb']) await first.text(path, 'cors');

    await rm(join(directory, 'assets', 'game-AAAAAAAA.js'));
    for (const [path, text] of [['index.html', 'Game 2'], ['assets/game-BBBBBBBB.js', 'Code 2'], ['assets/batter.glb', 'Batter 2'],
      ['assets/squad_premium.glb', 'Squad 2']]) await writeFile(join(directory, path!), text!);
    const next = await buildPwa(directory), versionOf = (url: string) => next.assets.find(a => a.url === url)!.sha256.slice(0, 12);
    site.requests.length = 0;
    const second = await startWorker(directory, caches, site);
    await second.run('install');
    // Asked for with the game's own addresses, so what the game has just loaded comes from the browser's cache.
    expect(site.requests.map(({ url }) => url.slice(ORIGIN.length)).sort())
      .toEqual([`/assets/batter.glb?v=${versionOf('/assets/batter.glb')}`, '/assets/game-BBBBBBBB.js', '/index.html']);
    await second.run('activate');
    site.offline = true;
    expect(await second.text('/assets/fielder.glb', 'cors')).toBe('Stadium');
    expect(await second.text('/assets/batter.glb', 'cors')).toBe('Batter 2');
    expect(await second.text('/assets/batter_premium.glb', 'cors')).toBe('Premium');
    await expect(second.text('/assets/squad_premium.glb', 'cors')).rejects.toThrow('offline'); // changed: not the old one
  });

  it('gives a newer page its own files instead of the saved older ones', async () => {
    const directory = await buildFixture({ 'index.html': 'Game', 'assets/fielder.glb': 'Stadium' });
    const { assets } = await buildPwa(directory), version = assets.find(a => a.url === '/assets/fielder.glb')!.sha256.slice(0, 12);
    const worker = await startWorker(directory, new FakeCaches(), new FakeSite(directory));
    await worker.run('install');
    expect(await worker.text(`/assets/fielder.glb?v=${version}`, 'cors')).toBe('Stadium');
    expect(await worker.text('/assets/fielder.glb?v=another', 'cors')).toBeUndefined(); // left to the browser
  });

  it('refuses a stale file and an incomplete install, then continues where it stopped', async () => {
    const directory = await buildFixture({ 'index.html': 'Game', 'assets/fielder.glb': 'Stadium' });
    await buildPwa(directory);
    const caches = new FakeCaches(), site = new FakeSite(directory);
    site.stale = { '/index.html': 'Older page' }; // the browser's own copy
    site.missing.add('/assets/fielder.glb');
    await expect((await startWorker(directory, caches, site)).run('install')).rejects.toThrow('/assets/fielder.glb: 404');
    expect(site.requests.filter(r => r.url === ORIGIN + '/index.html').map(r => r.cache)).toEqual(['default', 'reload']);
    site.missing.clear();
    site.requests.length = 0;
    const again = await startWorker(directory, caches, site);
    await again.run('install');
    expect(site.requests).toHaveLength(1); // only the file that was missing
    site.offline = true;
    expect(await again.text('/')).toBe('Game');
  });

  // It used to give up at the first failure, and what was still on its way was thrown away and downloaded again.
  it('saves the files that arrive after another one has failed', async () => {
    const directory = await buildFixture({ 'index.html': 'Game', 'assets/fielder.glb': 'Stadium' });
    await buildPwa(directory);
    const caches = new FakeCaches(), site = new FakeSite(directory);
    site.slow = { '/index.html': 60 };
    site.missing.add('/assets/fielder.glb');
    await expect((await startWorker(directory, caches, site)).run('install')).rejects.toThrow('/assets/fielder.glb: 404');
    site.missing.clear();
    site.requests.length = 0;
    await (await startWorker(directory, caches, site)).run('install');
    expect(site.requests.map(r => new URL(r.url).pathname)).toEqual(['/assets/fielder.glb']);
  });

  // It used to take over at once, and the page then reloaded itself in the middle of a match.
  it('waits after an update until a page of its own version, or the player, asks it to take over', async () => {
    const directory = await buildFixture({ 'index.html': 'Game', 'assets/game-BBBBBBBB.js': 'Code 2' });
    await buildPwa(directory);
    const worker = await startWorker(directory, new FakeCaches(), new FakeSite(directory));
    await worker.run('install');
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    expect(await worker.ask('/assets/game-AAAAAAAA.js')).toBe(false); // an older page keeps the worker it has
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    expect(await worker.ask('/assets/game-BBBBBBBB.js')).toBe(true);
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(await worker.ask(undefined)).toBe(true); // the player pressed Update
    expect(worker.skipWaiting).toHaveBeenCalledTimes(2);
  });
});

it.each(['assets/stadium.glb','assets/stadium_phone.glb','assets/stadium_seats.glb','assets/batter_premium.glb','assets/squad_premium.glb','assets/textures/turf_scan.ktx2','assets/textures/crowd_people.ktx2',
  'assets/stadium_seats_light.bin','assets/free-abc.js','assets/mediapipe-x.js','assets/pose.worker-A.js',
  'models/pose_landmarker_lite.task','wasm/vision_wasm_internal.wasm','wasm/vision_wasm_module_internal.js',
  'wasm/vision_wasm_nosimd_internal.wasm'])('saves %s only after a successful request', async (path) => {
  const directory = await buildFixture({ 'index.html': 'Game', 'assets/batter.glb': 'Standard', [path]: 'Full' });
  const first = await buildPwa(directory);
  expect(first.assets.map(({ url }) => url)).toEqual(['/assets/batter.glb', '/index.html']);
  const caches = new FakeCaches(), site = new FakeSite(directory), worker = await startWorker(directory, caches, site);
  const ask = () => worker.text('/' + path, 'cors');
  site.offline = true;
  await expect(ask()).rejects.toThrow('offline');
  site.offline = false;
  site.missing.add('/' + path);
  expect(await ask()).toBe('missing');
  expect(caches.saved(first.cacheName)).toEqual([]);
  site.missing.clear();
  caches.full = true;
  expect(await ask()).toBe('Full');
  caches.full = false;
  for (let i = 0; i < 2; i++) expect(await ask()).toBe('Full');
  expect(site.requests).toHaveLength(4); // two failures, one unsaved download, one saved; the last is from the cache
  await writeFile(join(directory, path), 'Newer');
  expect((await buildPwa(directory)).version).not.toBe(first.version);
});

describe('local settings and telemetry', () => {
  it('persists settings and rejects unsupported hydrated values', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (name: string) => values.get(name) ?? null,
      setItem: (name: string, value: string) => values.set(name, value),
    });
    const { useSettingsStore } = await import('../packages/ui/index.ts');
    const { setSound, setLarge, setQuality, setAutoBowl } = useSettingsStore.getState();
    setSound(false);
    setLarge(true);
    setQuality('low');
    setAutoBowl(false);
    expect(JSON.parse(values.get('crease-settings')!).state).toEqual({ sound: false, large: true, quality: 'low', batterySaver: false, autoBowl: false, commentary: true, autoRun: true });
    values.set('crease-settings', JSON.stringify({ state: { sound: true, quality: 'broken', setLarge: null }, version: 0 }));
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState()).toMatchObject({ sound: true, large: true, quality: 'low', setLarge });
  });

  it('bounds its timing samples and derives frame rate from elapsed milliseconds', () => {
    const telemetry = createLocalTelemetry();
    expect(telemetry.snapshot().fps).toBeNull();
    telemetry.recordFrame(1000);
    for (let index = 0; index < 120; index++) telemetry.recordFrame(20);
    telemetry.recordFrame(0);
    telemetry.recordFrame(Infinity);
    telemetry.recordInference({ inferenceMs: 50, frameAgeMs: 70, droppedFrames: 5 });
    telemetry.recordInference({ inferenceMs: -1, frameAgeMs: NaN, droppedFrames: -1 });
    expect(telemetry.snapshot()).toEqual({
      fps: 50, frame: { samples: 120, averageMs: 20, p95Ms: 20 },
      inference: { samples: 1, averageMs: 50, p95Ms: 50 },
      frameAge: { samples: 1, averageMs: 70, p95Ms: 70 }, droppedFrames: 5,
    });
  });
});

it('saves what a first visit used, once there is a worker, and nothing else', async () => {
  const directory = await buildFixture({ 'index.html': 'Game', 'assets/batter.glb': 'Standard', 'assets/stadium_phone.glb': 'Small', 'assets/stadium.glb': 'Large' });
  await buildPwa(directory);
  const caches = new FakeCaches(), site = new FakeSite(directory), worker = await startWorker(directory, caches, site);
  await worker.run('install');
  await worker.keep('/assets/stadium_phone.glb', '/assets/batter.glb', '/privacy.html', 'nonsense', 7);
  expect(site.requests.filter(r => r.url.includes('stadium')).map(r => [new URL(r.url).pathname, r.cache])).toEqual([['/assets/stadium_phone.glb', 'default']]);
  await worker.keep('/assets/stadium_phone.glb'); // already there
  expect(site.requests.filter(r => r.url.includes('stadium'))).toHaveLength(1);
  site.offline = true;
  expect(await worker.text('/assets/stadium_phone.glb', 'cors')).toBe('Small');
  await expect(worker.text('/assets/stadium.glb', 'cors')).rejects.toThrow('offline');
  expect(loadedFiles([{ name: `${ORIGIN}/assets/a.glb?v=1` }, { name: `${ORIGIN}/assets/a.glb?v=1` }, { name: 'https://elsewhere.test/x.js' }], ORIGIN)).toEqual(['/assets/a.glb']);
});
