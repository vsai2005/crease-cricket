import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalTelemetry } from '../packages/telemetry/index.ts';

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

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(fixtures.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('versioned precache', () => {
  it('hashes actual Vite output and ordered URLs, excluding the generated worker and list', async () => {
    const directory = await buildFixture({
      'index.html': 'Cricket', 'apps/motion-lab/index.html': 'Pose', 'assets/stadium.glb': 'mesh1',
      'assets/worker-A.js': 'worker', 'models/lite.task': 'model', 'wasm/landmarker.wasm': 'wasm',
      'fonts/Local Family.woff2': 'woff2',
    });
    const first = await buildPwa(directory);
    expect(first.assets.map(({ url }) => url)).toEqual([
      '/apps/motion-lab/index.html', '/assets/stadium.glb', '/assets/worker-A.js', '/fonts/Local%20Family.woff2',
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
    const prefix = 'https://cricket.example';
    const files = {
      'index.html': 'Game', 'apps/motion-lab/index.html': 'Lab', 'assets/v.js': 'Chunk',
      'assets/stadium.glb': 'Packed', 'assets/free-A.js': 'Controls',
      'models/pose_landmarker_lite.task': 'Lite', 'wasm/vision_wasm_internal.wasm': 'Vision',
    };
    const directory = await buildFixture({ ...files, 'assets/textures/stadium_grass_color.png': 'Source only' });
    const { cacheName, optional } = await buildPwa(directory);
    const responses = Object.fromEntries(Object.entries(files).map(([path, data]) => ['/' + path, data]));
    const cache = {
      addAll: vi.fn(async (_requests: Request[]) => undefined),
      match: vi.fn(async (key: string) => responses[key] ? new Response(responses[key]) : undefined),
    };
    const caches = {
      open: vi.fn(async () => cache), keys: async () => ['crease-precache-old', cacheName, 'unrelated-cache'],
      delete: vi.fn(async (_name: string) => true),
    };
    const claim = vi.fn(async () => undefined);
    const skipWaiting = vi.fn(async () => undefined);
    const fetch = vi.fn(async () => { throw new TypeError('offline'); });
    interface WorkerEvent {
      request?: { url: string; mode: string; method: string; headers: Headers };
      waitUntil?(operation: Promise<void>): void;
      respondWith?(operation: Promise<Response>): void;
    }
    const listeners = new Map<string, (event: WorkerEvent) => void>();
    class LocalRequest extends Request {
      constructor(path: string, options: RequestInit) { super(new URL(path, prefix), options); }
    }
    runInNewContext(await readFile(join(directory, 'sw.js'), 'utf8'), {
      caches, fetch, URL, Request: LocalRequest, Response,
      self: { location: { origin: prefix }, clients: { claim }, skipWaiting, addEventListener: listeners.set.bind(listeners) },
    });
    for (const name of ['install', 'activate']) {
      let operation: Promise<void> | undefined;
      listeners.get(name)!({ waitUntil: (job) => { operation = job; } });
      expect(operation).toBeDefined();
      await operation;
    }
    const [requests] = cache.addAll.mock.calls[0];
    // The cache fixture includes camera files from a prior online session.
    const deferred=['/assets/free-A.js','/models/pose_landmarker_lite.task','/wasm/vision_wasm_internal.wasm'];
    expect(optional.map(a=>a.url)).toEqual(deferred);
    expect(requests.map(({ url }) => url)).toEqual(Object.keys(responses).filter(p=>!deferred.includes(p)).sort().map((path) => prefix + path));
    expect(requests.every(({ cache, redirect }) => cache === 'reload' && redirect === 'error')).toBe(true);
    expect(caches.delete.mock.calls).toEqual([['crease-precache-old']]);
    expect(claim).toHaveBeenCalledOnce();
    expect(skipWaiting).toHaveBeenCalledOnce(); // a new deploy takes over without waiting for every tab to close

    const request = async (url: string, mode = 'navigate', method = 'GET') => {
      let operation: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: { url, mode, method, headers: new Headers() },
        respondWith: (response) => { operation = response; },
      });
      return (await operation)?.text();
    };
    expect(await request(`${prefix}/`)).toBe('Game');
    expect(await request(`${prefix}/apps/motion-lab`)).toBe('Lab');
    expect(await request(`${prefix}/apps/motion-lab/`)).toBe('Lab');
    // Pages try the network first (a new deploy shows on the next load) and fall back to the saved page offline.
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(await request(`${prefix}/assets/v.js?build=1`, 'cors')).toBe('Chunk');
    expect(await request(`${prefix}/assets/stadium.glb?v=new-build`, 'cors')).toBe('Packed');
    expect(await request(`${prefix}/assets/free-A.js`, 'cors')).toBe('Controls');
    expect(await request(`${prefix}/models/pose_landmarker_lite.task`, 'cors')).toBe('Lite');
    expect(await request(`${prefix}/wasm/vision_wasm_internal.wasm`, 'cors')).toBe('Vision');
    expect(fetch).toHaveBeenCalledTimes(3); // hashed files stay cache-first
    expect(await request(`${prefix}/match/replay`)).toBe('Game');
    expect(await request(`${prefix}/`, 'cors', 'POST')).toBeUndefined();
    expect(await request('https://other.example/foreign.js')).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});

it.each(['assets/batter_premium.glb','assets/squad_premium.glb','assets/textures/turf_scan.ktx2','assets/textures/crowd_people.ktx2',
  'assets/stadium_seats_light.bin','assets/free-abc.js','assets/mediapipe-x.js','assets/pose.worker-A.js',
  'models/pose_landmarker_lite.task','wasm/vision_wasm_internal.wasm','wasm/vision_wasm_module_internal.js',
  'wasm/vision_wasm_nosimd_internal.wasm'])('saves %s only after a successful request', async (path) => {
  const directory = await buildFixture({ 'index.html': 'Game', 'assets/batter.glb': 'Standard', [path]: 'Full' });
  const first = await buildPwa(directory);
  expect(first.assets.map(({ url }) => url)).toEqual(['/assets/batter.glb', '/index.html']);
  const stored = new Map<string, Response>();
  const cache = {
    addAll: vi.fn(async (_requests: Request[]) => undefined),
    match: async (key: string) => stored.get(key)?.clone(),
    put: vi.fn(async (key: string, response: Response) => void stored.set(key, response)),
  };
  const fetch = vi.fn(async (): Promise<Response> => new Response('Full'));
  type Handler = (event: { request: object; respondWith(job: Promise<Response>): void }) => void;
  const listeners = new Map<string, Handler>();
  const prefix = 'https://cricket.example';
  runInNewContext(await readFile(join(directory, 'sw.js'), 'utf8'), {
    caches: { open: async () => cache }, fetch, URL, Request, Response,
    self: { location: { origin: prefix }, addEventListener: listeners.set.bind(listeners) },
  });
  const ask = () => {
    let job: Promise<Response> | undefined;
    listeners.get('fetch')!({
      request: { url: prefix + '/' + path + '?v=1', mode: 'cors', method: 'GET', headers: new Headers() },
      respondWith: (response) => { job = response; },
    });
    return job!;
  };
  fetch.mockRejectedValueOnce(new TypeError('offline'));
  await expect(ask()).rejects.toThrow('offline');
  fetch.mockResolvedValueOnce(new Response('missing', { status: 404 }));
  expect((await ask()).status).toBe(404);
  expect(stored.size).toBe(0);
  cache.put.mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  for (let i = 0; i < 3; i++) expect(await (await ask()).text()).toBe('Full');
  expect(fetch).toHaveBeenCalledTimes(4); // two failures, one unsaved download, one saved; the last is from the cache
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
