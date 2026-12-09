I'll start by reading the build configs, entry HTML, and core web app files (`index.html`, `vite.config.ts`, `vite.mobile.config.ts`, `package.json`, `apps/web/src/main.tsx`, and `apps/web/src/stadium.ts`) to trace the startup critical path and umpire state flow.
I've traced the initial startup path in `main.tsx` and `stadium.ts`—`Stadium.load()` awaits a `Promise.all` of 6 GLBs followed by sequential awaits for `umpire.glb` and `crowd.glb`, plus synchronous crowd raycasting and PMREM generation. Next, I'll inspect `packages/cricket/index.ts`, `packages/cricket/jolt.ts`, `packages/motion/free.ts`, `apps/web/src/poses.ts`, and `tools/cricket/anim_umpire.py` to check physics/MediaPipe init timing and the umpire animation clips.
I've checked `packages/cricket/index.ts`, `jolt.ts`, `packages/motion/free.ts`, `pose-engine/index.ts`, `poses.ts`, and `tools/cricket/anim_umpire.py`. Next, I'll check `replay.ts` and `AssetViewer.tsx` to make sure no other code paths affect umpire playback or startup loading, and I'll look up official Three.js/Vercel/web.dev documentation for the optimization plan.
# Root-Cause Audit & Fix Plan: Slow First Load & Premature Umpire Signalling

> **Scope:** Read-only research audit (no files modified, no shell commands executed). All file paths and line numbers reflect the current workspace state.

---

## Problem 1 — Slow First Load (Long Delay Before Any Ground/Stadium Is Shown)

### 1.1 Critical Path: Navigation to First Visible Ground

Below is the exact sequence from `GET /` to the first frame where **any ground or stadium geometry** is rendered on screen, and then to `loaded = true` (when the `"Quick match"` button unlocks).

| Step | Location | What Happens | Cost (Download / Decode / CPU) | Execution & Deferrability |
|---|---|---|---|---|
| **1. HTML + Entry JS/CSS** | [index.html](file:///C:/Users/vsair/OneDrive/Desktop/game/index.html#L1), [vite.config.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/vite.config.ts#L14) | Browser fetches `index.html`, then the monolithic Vite `game` bundle (no `manualChunks`, `chunkSizeWarningLimit: 1000`). No `<link rel="preload">` or `<link rel="modulepreload">` hints exist for critical chunks, `stadium.glb`, or `/basis/basis_transcoder.wasm`. | ~1–1.5 MB JS/CSS parse+eval (Three.js + React 19 + cricket engine + motion/gestures/phone-link/HUD all statically imported in [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L1-L46); only `AssetViewer` at [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L27) is `React.lazy`). | **Serial** (blocks React mount). Camera/motion/phone-link/HUD panels can be lazy-loaded. |
| **2. CSS Font Waterfall** | [style.css](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/style.css#L1), [fonts.css](file:///C:/Users/vsair/OneDrive/Desktop/game/public/fonts/fonts.css#L1-L35) | `@import url('/fonts/fonts.css')` chains a second CSS request, then fetches 5 font files (`public/fonts/font_0..4.woff2`) that are actually uncompressed TrueType binaries (`format('truetype')`). | **1.15 MB** (`86.6 + 87.1 + 324.8 + 325.3 + 326.0 KB` per [manifest.json](file:///C:/Users/vsair/OneDrive/Desktop/game/assets/manifest.json#L308-L391)). | **Parallel** with JS, competes for early bandwidth. |
| **3. PWA Service Worker Precache Bomb (Production Only)** | [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L476), [build_pwa.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/build_pwa.mjs#L10-L15), [build_pwa.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/build_pwa.mjs#L55-L73) | Immediately at module evaluation time in `PROD`, `navigator.serviceWorker.register('/sw.js')` installs a SW that runs `cache.addAll(...)` with **`cache: 'reload'`** (bypassing HTTP cache) on **every file in `dist/`** except `pose_landmarker_(full\|heavy).task`. | **~60+ MB** fired concurrently with first load: **33.75 MB** of 3 MediaPipe WASM variants (`vision_wasm_internal.wasm` 11.15 MB, `vision_wasm_module_internal.wasm` 11.15 MB, `vision_wasm_nosimd_internal.wasm` 10.48 MB + JS wrappers), **5.78 MB** `pose_landmarker_lite.task`, **6.02 MB** unused `quaternius_base.glb`, **4.28 MB** raw PNGs in `public/assets/textures/` already embedded in `stadium.glb`, **0.11 MB** `athlete.glb`, plus all runtime GLBs (~11–14 MB) and fonts. | **Competes directly** with `Stadium.load()` on the same HTTP/2 connection! Must be deferred and pruned. |
| **4. Eager Jolt WASM Init** | [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L239-L242), [cricket/index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/index.ts#L2276-L2279), [jolt.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/jolt.ts#L9-L15), [jolt.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/jolt.ts#L93-L193) | On mount, `createCricketGame()` immediately calls `initJolt()`, downloading + compiling `jolt-physics/wasm-compat` and building `JoltWorld` (96 rope capsules + 60 board boxes + wickets + `OptimizeBroadPhase()`). | ~1.5–2.5 MB WASM download + WASM compile + main-thread physics world construction, even though the player is still on the Lobby screen. | **Parallel** with `Stadium.load()`, stealing bandwidth and main-thread CPU. **Deferrable** until `begin()` / setup. *(Note: MediaPipe itself is NOT eagerly invoked by JS—[free.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/motion/free.ts#L148) and [pose-engine/index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/pose-engine/index.ts#L122) only load it when the user clicks "Enable camera"—but the SW in Step 3 downloads all 39.5 MB of MediaPipe anyway!)* |
| **5. Synchronous `new Stadium()` + PMREM** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L388-L429), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L645-L657) | Creates `WebGLRenderer`, `BallVisibility` render target, sky dome, lights, and **synchronously runs `PMREMGenerator.fromScene(envScene, 0.02)`** (cubemap render + prefilter shader compile). **Adds NO ground/pitch mesh**—only sky + 3.6 cm ball. | ~50–150 ms GPU/main-thread stall before `load()` even starts; screen shows only dark-shaded sky (`.world-shade` in [style.css](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/style.css#L2)). | **Serial** before any GLB fetch. A cheap procedural ground/pitch disc can be added here in < 1 ms so the player sees a ground immediately. |
| **6. `Promise.all` 6-GLB Barrier** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L432-L433) | Initializes `KTX2Loader` (which fetches `/basis/basis_transcoder.js` + `.wasm` and spawns workers lazily on first KTX2 image), then **`await Promise.all`** on 6 GLBs: `stadium.glb` (**2.83 MB**), `batter.glb` (**2.96 MB**), `bowler.glb` (**1.9–4.25 MB**), `fielder.glb` (**1.9–2.55 MB**), `fielder_lod.glb` (**1.37 MB**), `equipment.glb` (**0.31 MB**). | **~10.5–14.3 MB** combined download + meshopt decode + KTX2 Basis transcode of **36 embedded textures**. **Nothing is added to `this.scene` until ALL 6 finish.** | **Blocked by slowest of 6 GLBs.** `stadium.glb` (2.83 MB) is trapped behind 5 character/equipment GLBs (~8–11.5 MB). |
| **7. Stadium Dequantize, Merge & Character Setup** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L434-L525), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L1202-L1212) | `floatGeometry()` dequantizes all 56,076 stadium triangles in JS loops, `mergeGeometries()` batches them, `addSurfaceDetail()` attaches custom `onBeforeCompile` shaders, `mergeSkinned()` merges 4 character rigs, `SkeletonUtils.clone()` spawns 12 actors, `calibrateBowler()` runs. **First visible ground finally enters `this.scene` at line 441**, but `load()` does not yield before running Steps 8–9 on the same microtask chain unless an `await` yields. | ~80–250 ms main-thread CPU (dequantize + merge + skeleton clones). | **Serial** after Step 6. Stadium enters scene at line 441; character/equipment work (lines 472–551) can run after first stadium paint. |
| **8. Sequential GLB Waterfall #1: `umpire.glb`** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L528-L538) | `await loader.loadAsync('/assets/umpire.glb')` starts **only after** Step 6 & 7 finish. Clones 2 umpires (also skips `mergeSkinned()`). Blocks `this.ready`. | ~1.5–2.5 MB download + KTX2 transcode + 1 full network RTT waterfall. | **Serial** after Step 6! Should be parallel or streamed after first ground frame. |
| **9. Sequential GLB Waterfall #2: `crowd.glb`** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L560-L564) | `await loader.loadAsync('/assets/crowd.glb')` starts **only after** `umpire.glb` finishes. Blocks `this.ready`. | ~0.1–0.5 MB download + another serial network RTT. | **Serial** after Step 8! Should be deferred until after first ground frame. |
| **10. Synchronous Crowd Raycasting (27M Ray-Tri Tests)** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L565-L588) | Runs `SECTIONS (48) × ROWS (10) = 480` unaccelerated `Raycaster.intersectObjects([stadium.scene], true)` calls against the **56,076-triangle** `stadium.scene` (`480 × 56,076 ≈ 26.9M` ray-triangle tests on the main thread!), then computes 5,760 instance matrices. Blocks `this.ready`. | **Hundreds of ms to >1 s** main-thread CPU freeze on 8 GB laptop / mobile. | **Serial**, completely deterministic for static `stadium.glb`—should be precomputed at build time. |
| **11. First-Frame Synchronous Shader Compile** | [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L772-L806), [surfaceDetail.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/surfaceDetail.ts#L17-L59) | `renderer.compile()` / `renderer.compileAsync()` is never called. First `renderer.render()` after meshes enter `scene` synchronously compiles ~25+ PBR + shadow + custom `onBeforeCompile` shaders (grass, pitch, apron, cloth, instanced crowd) and uploads textures. | ~200–800 ms main-thread/GPU stall on Intel UHD / mobile WebGL. | **Serial** on first render frame. Can be moved off critical path with `renderer.compileAsync()`. |
| **12. Hosting / Caching Gaps** | No `vercel.json` in repo | Without `vercel.json` cache headers, static files default to `max-age=0, must-revalidate` (revalidation RTTs on repeat visits). Binary `.glb` files are not dynamically Brotli-compressed by Vercel's static CDN. | Full revalidation latency on repeat visits; larger transfers for uncompressed `.wasm`/fonts. | Deployment config fix. |

---

### 1.2 Fix Plan Ranked by Expected Gain

| Rank | Fix | Expected Gain | Details & References |
|---|---|---|---|
| **1** | **Stop the PWA Service Worker from precaching 60+ MB on first load** | **Huge (eliminates ~50 MB of competing traffic on first visit)** | In [build_pwa.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/build_pwa.mjs#L55-L73): (a) exclude unused/dev assets (`quaternius_base.glb`, `athlete.glb`, `assets/textures/*.png`, `pose_landmarker_*.task`, and all 3 `public/wasm/vision_wasm_*.wasm` + `.js`—runtime-cache MediaPipe on demand when camera mode is actually opened); (b) precache only the app shell + `stadium.glb` (or use runtime cache-first for GLBs); (c) register `/sw.js` in [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L476) **only after `window` `load` + `arena.current.ready`** (or `requestIdleCallback`), never competing with initial GLB fetch. |
| **2** | **Show an instant procedural ground + pitch in `Stadium` constructor, then stream `stadium.glb` first, then characters/crowd** | **Huge (Time-to-First-Ground: ~8–20 s → < 1.0 s on Fast 3G/4G)** | In [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L388-L429): immediately add a lightweight procedural turf oval + 20.12 m pitch strip + crease markings (< 200 triangles, 0 downloads) so frame 1 already renders a recognizable cricket ground. Split `load()` into **Tier 1 (`stadium.glb` alone)** → add to scene & swap out placeholder → **Tier 2 (`batter`, `bowler`, `fielder`, `fielder_lod`, `equipment`, `umpire` in parallel)** → resolve `ready` (or allow Lobby interaction immediately) → **Tier 3 (`crowd.glb` + instanced crowd)** streamed in background. Add a progress callback (`0..100%`) driving the Lobby button/bar instead of a static `"Preparing the stadium…"`. |
| **3** | **Eliminate the `umpire.glb` & `crowd.glb` serial waterfalls + precompute crowd seat heights** | **High (saves 2 serial RTTs + 27M ray-triangle CPU tests)** | Load `umpire.glb` in parallel with characters (and run `mergeSkinned()` on it). Precompute the 48×10 = 480 stand row heights in Blender ([tools/cricket/stadium.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/stadium.py)) into a tiny static JSON/array (~2 KB) instead of raycasting `stadium.scene` at runtime in [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L568-L585), and immediately dispose `stadium.scene` after merging. |
| **4** | **Defer Jolt WASM & lazy-load camera/motion/HUD chunks** | **Medium–High (saves ~2 MB WASM + ~200–400 KB JS on initial parse)** | Remove eager `createCricketGame()` from the mount `useEffect` in [main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L239-L242)—construct Jolt on demand when entering `setup`/`play` (`begin()`), or during idle after `stadium.glb` is painted. Lazy-load `FreeMotionController`, `CameraOverlay`, `PositionGuide`, `MotionDiag`, `PhoneBatLink`, `BowlPanel`, and `WagonWheel` via dynamic `import()` / `React.lazy`. Add `build.rollupOptions.output.manualChunks` in [vite.config.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/vite.config.ts#L14) to split `three` and `react` into cacheable vendor chunks. |
| **5** | **Preload hints + KTX2 worker warmup + `renderer.compileAsync()`** | **Medium (eliminates fetch discovery delay & first-frame shader hitch)** | In [index.html](file:///C:/Users/vsair/OneDrive/Desktop/game/index.html#L1): add `<link rel="preload" href="/assets/stadium.glb" as="fetch" crossorigin fetchpriority="high">` and `<link rel="preload" href="/basis/basis_transcoder.wasm" as="fetch" crossorigin>`, and inline `@font-face` rules (removing the `@import` waterfall in [style.css](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/style.css#L1)) while converting the 1.15 MB TTF fonts to real WOFF2 (~150 KB). Instantiate `KTX2Loader` once early (before `stadium.glb` finishes) so the Basis transcoder worker warms up during download. Call `await this.renderer.compileAsync(group, this.camera)` ([Three.js WebGLRenderer.compileAsync docs](https://threejs.org/docs/#api/en/renderers/WebGLRenderer.compileAsync)) before revealing each streamed tier, and defer `PMREMGenerator.fromScene()` to `requestAnimationFrame` after the first ground frame. |
| **6** | **Add `vercel.json` caching headers & MIME/compression hygiene** | **Medium on first load; Huge on repeat visits** | Add `vercel.json` with `Cache-Control: public, max-age=31536000, immutable` for Vite-hashed assets (and content-hashed/versioned GLBs if fingerprinted, or `public, max-age=86400, stale-while-revalidate=604800` for unhashed `/assets/*.glb`, `/basis/*`, `/fonts/*`), and `Cache-Control: public, max-age=0, must-revalidate` for `index.html` and `sw.js`. Vercel automatically applies Brotli (`br`) to JS/CSS/HTML/JSON/SVG ([Vercel Compression Docs](https://vercel.com/docs/edge-network/compression)); for `.glb` (not dynamically Brotli-compressed by Vercel static CDN), ensure **every** GLB (`batter.glb`, `bowler.glb`, `fielder.glb`, `fielder_lod.glb`, `umpire.glb`, `crowd.glb`, `equipment.glb`) has both `meshopt` + `KTX2` applied (currently `manifest.json` notes only `stadium.glb` has meshopt; characters are KTX2-only). |

#### Example `vercel.json`
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "headers": [
    {
      "source": "/assets/(.*\\.(?:js|css))",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/(fonts|basis)/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/assets/(.*\\.glb)",
      "headers": [
        { "key": "Content-Type", "value": "model/gltf-binary" },
        { "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" }
      ]
    },
    {
      "source": "/(wasm|basis)/(.*\\.wasm)",
      "headers": [
        { "key": "Content-Type", "value": "application/wasm" },
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/(index\\.html|sw\\.js|manifest\\.webmanifest)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=0, must-revalidate" }
      ]
    }
  ]
}
```

#### Authoritative References
- **Three.js:** `WebGLRenderer.compileAsync()` and `KTX2Loader` single-instance worker reuse (`https://threejs.org/docs/#api/en/renderers/WebGLRenderer.compileAsync`, `https://threejs.org/docs/#examples/en/loaders/KTX2Loader`).
- **web.dev:** Preload critical assets, `modulepreload`, and `fetchpriority="high"` (`https://web.dev/articles/preload-critical-assets`, `https://web.dev/articles/fetch-priority`).
- **Vercel Docs:** Custom `Cache-Control` headers (`immutable` for fingerprinted assets, `max-age=0, must-revalidate` for HTML/SW) and Edge Network Brotli compression (`https://vercel.com/docs/projects/project-configuration#headers`, `https://vercel.com/docs/edge-network/compression`).

---

### 1.3 Measurable Target & Local Playwright Probe

- **Targets (Fast 4G throttle: 10 Mbps down, 1.5 Mbps up, 40 ms RTT, cold cache):**
  - **Time to First Ground Frame (placeholder turf/pitch painted):** **≤ 1.2 s** from `navigationStart`.
  - **Time to Full Stadium (`stadium.glb` rendered):** **≤ 3.5 s** from `navigationStart`.
  - **Time to Playable (`ready` / `"Quick match"` enabled):** **≤ 6.5 s** from `navigationStart`.
  - **Total bytes transferred before First Stadium Frame:** **≤ 5.0 MB** (down from ~60+ MB with the current SW precache).
- **Playwright Probe (`tools/load_probe.mjs`, serialized on 8 GB laptop):**
  1. Serve `dist/` via `vite preview` (or `npm run preview`).
  2. Open a fresh incognito browser context with `cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: 10 * 1024 * 1024 / 8, uploadThroughput: 1.5 * 1024 * 1024 / 8, latency: 40 })` and `Network.setCacheDisabled({ cacheDisabled: true })`.
  3. Record `performance.mark` timestamps emitted by `Stadium` (`ground-placeholder-painted`, `stadium-glb-painted`, `characters-ready`, `crowd-ready`) and track all `response` bytes via `page.on('response', ...)` before `stadium-glb-painted`.
  4. Assert: (a) `ground-placeholder-painted <= 1200 ms`, (b) `stadium-glb-painted <= 3500 ms`, (c) zero requests to `/wasm/vision_wasm_*`, `/models/pose_landmarker_*`, `quaternius_base.glb`, or `/assets/textures/*.png` during initial load.

---

### 1.4 Files to Change & Risks (Problem 1)

- **Files to change:** [index.html](file:///C:/Users/vsair/OneDrive/Desktop/game/index.html), [vite.config.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/vite.config.ts), [apps/web/src/main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx), [apps/web/src/stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), [apps/web/src/style.css](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/style.css), [tools/build_pwa.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/build_pwa.mjs), `vercel.json` (new), `tools/load_probe.mjs` (new), optionally [tools/cricket/stadium.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/stadium.py) (precomputed crowd row heights).
- **Risks:**
  - Removing MediaPipe WASM/model from the SW precache means **offline camera play** requires having enabled camera mode at least once while online (acceptable trade-off; document it and runtime-cache on first camera use).
  - Unhashed `/assets/*.glb` with long `max-age` could serve stale models after an asset update—use `max-age=86400, stale-while-revalidate=604800` or content-hash GLB URLs via a manifest.
  - `renderer.compileAsync()` falls back to synchronous compilation on drivers without `KHR_parallel_shader_compile`, so staggering tier additions across frames (`requestAnimationFrame`) is still needed.

---

## Problem 2 — Umpire Shows Hand Signals Before the Ball Is Bowled

### 2.1 Root-Cause Analysis (with `file:line`)

Tracing `packages/cricket/index.ts` → `apps/web/src/main.tsx` → `apps/web/src/stadium.ts` → `apps/web/src/poses.ts` and `tools/cricket/anim_umpire.py` reveals **four concrete state-machine / animation bugs** plus **one asset-validation blind spot**:

1. **Signal holds frozen for up to 6.0 s while the camera is back in batting stance waiting for the next ball (`packages/cricket/index.ts:2243-2268`, `apps/web/src/stadium.ts:342-357`, `apps/web/src/stadium.ts:1038-1051`, `apps/web/src/cameraDirector.ts:106-109, 206-209`):**
   - After a delivery ends, `finishDelivery()` ([cricket/index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/index.ts#L2207-L2209)) sets `phase = 'result'`, `stage = 'result'`.
   - `stepResult()` ([cricket/index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/index.ts#L2260-L2267)) stays in `phase = 'result'` until `resultClock >= RESULT_DELAY` (1.1 s) **and** every fielder is within 1.5 m of their home position (or up to **`RESULT_MAX = 6` seconds** at [cricket/index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/index.ts#L252)).
   - Meanwhile, `CameraDirector` ([cameraDirector.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/cameraDirector.ts#L206-L209)) smoothly returns to the batting camera facing the bowler's-end umpire, and the batter is already back in `Stance` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L967)).
   - In `stadium.ts`, `umpireSignalClip()` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L342-L357)) returns `'Ump_Out' | 'Ump_Six' | 'Ump_Four' | 'Ump_Wide' | 'Ump_NoBall'` for the **entire `s.phase === 'result'` window** with **no duration cap**, and `poseUmpClipAt()` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L334)) clamps `t = Math.min(dur, time)` instead of transitioning back to `'Ump_Stand'` after the signal completes. As a result, the umpire stands frozen with arm(s) raised for up to 6 seconds while the player is lined up waiting for the next delivery.

2. **Signal fires while `paused` or during `in-play` without phase guards (`apps/web/src/stadium.ts:352-355`, `packages/cricket/index.ts:802-806, 840-841`):**
   - `umpireSignalClip()` checks `if (s.stage === 'in-play' && s.calls?.length)` without checking `s.phase !== 'paused'` (when paused, `phase` becomes `'paused'` but `stage` remains `'in-play'`).
   - Conversely, `watching` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L1037)) checks `s.phase === 'bowling' && (s.stage === 'runup' || s.stage === 'delivery')`: the moment the ball passes the bat or is hit (`stage = 'in-play'`, `phase = 'flight'`), `watching` drops to `0` and the umpire snaps to `Ump_Stand` while the ball is still live; and if paused during `bowling`, he snaps upright mid-delivery.

3. **`draw(..., lobby)` does not guard umpire posing (`apps/web/src/stadium.ts:772-784, 1036-1052`):**
   - `Stadium.draw(s, dt, lobby)` never forwards `lobby` to `poseAll()`. If the UI transitions to `setup` / `camera` / `lobby` while `s` still carries a `result` phase or `calls` (e.g., any screen transition that doesn't call `engine.reset()`), the umpire will signal on a non-play screen. Also `this.umpState` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L311)) is never reset when a new innings starts or when entering/exiting a replay ([main.tsx](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/main.tsx#L332)).

4. **`bindUmpClips()` omits `LoopOnce` / `clampWhenFinished` (`apps/web/src/stadium.ts:312-322`):**
   - Unlike `batActions` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L496-L497)) and `bowlActions` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L510-L511)), `bindUmpClips()` leaves every action at default `THREE.LoopRepeat` and `clampWhenFinished = false`. It currently relies solely on `act.paused = true` and manual clamping in `poseUmpClipAt()`.

5. **Asset-level check & limitation (`tools/cricket/anim_umpire.py` vs `public/assets/umpire.glb`):**
   - In [anim_umpire.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_umpire.py#L46-L78) and [anim_umpire.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_umpire.py#L588-L597), `Ump_Stand` is authored with hands clasped calmly at waist height (`hly = 0.90..0.92`, `hlx = 0.038..0.055`, `hlz = 0.21`), and [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L318-L329) (`poseUmpire`) likewise clasps hands at waist height (`y = 0.98`). Neither raises the arms.
   - **Important limitation:** Because shell commands are blocked and `public/assets/umpire.glb` is binary, we cannot directly inspect the baked tracks inside `public/assets/umpire.glb`. Crucially, **`umpire.glb` is missing from both [assets/manifest.json](file:///C:/Users/vsair/OneDrive/Desktop/game/assets/manifest.json) and `EXPECTED_CHARACTER_CLIPS` in [tests/assets.test.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/tests/assets.test.ts#L69-L95)**, and [anim_umpire.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_umpire.py#L715-L720) pushes all 7 actions onto unmuted NLA tracks before exporting. Before closing the bug, run a quick GLB inspection (or `?umpclip=0` A/B check) to confirm `Ump_Stand` in the shipped `umpire.glb` has wrist Y < shoulder Y on every frame.

---

### 2.2 Correct Cricket Umpire State Machine

Under the MCC Laws of Cricket:
- **Between balls (`lobby`, `ready`/`between`, `complete`):** Both umpires stand composed in **`Ump_Stand`** (hands clasped/relaxed at waist). **Never signal**, even if `lastResult` from the previous ball is populated.
- **Run-up & Delivery (`phase === 'bowling'`, `stage === 'runup' | 'delivery'`):**
  - Bowler's-end umpire transitions to **`Ump_Watch`** (leaning in, hands on knees/thighs, watching front foot and pitch).
  - **Exception (Law 21.13 — Front-foot No-Ball):** Only *after* release (`stage === 'delivery'`, `s.calls.includes('no-ball')`), the bowler's-end umpire may immediately extend one arm horizontally (**`Ump_NoBall`**) once, then return to watching/standing.
- **Ball in play (`phase === 'flight'`, `stage === 'in-play'`):**
  - Bowler's-end umpire stays attentive (**`Ump_Watch`** or upright tracking) while the ball is live—unless a **Wide** (Law 22.1) or **No-Ball** was called on this delivery, in which case that call's signal plays **once** (`dur + 0.5 s` hold) and returns to `Ump_Stand`.
  - **Never** signal `Out`, `Four`, or `Six` before the ball is dead / decision confirmed.
- **Dead ball / Result (`phase === 'result'`, `stage === 'result'`):**
  - On entry to `result` for a **new** delivery (`history.length` incremented, or `result` entered from `flight`/`bowling`), select the authoritative signal (`Ump_Out` > `Ump_Six` > `Ump_Four` > `Ump_Wide` > `Ump_NoBall` > `null`, avoiding re-signalling a `Wide`/`NoBall` already completed during `in-play` unless required by scorers).
  - Play the signal clip **once** (`0 → dur`), hold its final pose for a bounded **~0.6 s** (total ≤ `dur + 0.6 s`, e.g. ~1.8–2.0 s), and then **automatically transition back to `Ump_Stand`**—so by the time fielders finish walking back and the camera returns to the batter, the umpire's arms are down.
- **Paused (`phase === 'paused'`):** Freeze the umpire's current clip and clock (`dt = 0`); do not switch clips.

```mermaid
stateDiagram-v2
    [*] --> Ump_Stand
    Ump_Stand --> Ump_Watch: play & phase=bowling (runup/delivery)
    Ump_Watch --> Ump_NoBall: stage=delivery/in-play & calls has no-ball (once)
    Ump_Watch --> Ump_Wide: stage=in-play & calls has wide (once)
    Ump_Watch --> Ump_Out: phase=result & wicket
    Ump_Watch --> Ump_Four: phase=result & outcome=four
    Ump_Watch --> Ump_Six: phase=result & outcome=six
    Ump_Watch --> Ump_Stand: phase=ready/complete or lobby
    Ump_NoBall --> Ump_Stand: clock >= dur + 0.6s or phase=ready
    Ump_Wide --> Ump_Stand: clock >= dur + 0.6s or phase=ready
    Ump_Out --> Ump_Stand: clock >= dur + 0.6s or phase=ready
    Ump_Four --> Ump_Stand: clock >= dur + 0.6s or phase=ready
    Ump_Six --> Ump_Stand: clock >= dur + 0.6s or phase=ready
```

---

### 2.3 Ranked Fixes, Files to Change, Regression Tests & Risks (Problem 2)

#### Ranked Fixes
1. **Extract a pure `resolveUmpireClip(s, opts, state)` state machine** (e.g., in `apps/web/src/umpireState.ts` or exported from [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts)):
   - Guard: if `lobby` or `s.phase === 'ready'` or `s.phase === 'complete'`, always return `'Ump_Stand'` (ignoring `s.lastResult` and `s.calls`).
   - Guard: if `s.phase === 'paused'`, freeze `state.clip` and `state.clock` (do not advance or change).
   - Bound every signal clip to `dur + SIGNAL_HOLD_S` (e.g., `0.6 s`), after which it transitions back to `'Ump_Stand'` and marks the current delivery's signal as completed (`signalledBall = s.history.length`) so it cannot re-trigger while `phase === 'result'` waits up to 6 s for fielders.
   - Keep `Ump_Watch` active through `stage === 'runup' | 'delivery'` (and `in-play` when no call is active), and allow immediate `Ump_NoBall` on `stage === 'delivery'` if `calls.includes('no-ball')`.
   - Reset `umpState` whenever `lobby` toggles or replay starts/stops.
2. **Harden `bindUmpClips()` ([stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L312-L322)):** Set `act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true;` for all non-`Ump_Stand` clips, matching `batActions`/`bowlActions`.
3. **Add `umpire.glb` to [assets/manifest.json](file:///C:/Users/vsair/OneDrive/Desktop/game/assets/manifest.json) and [tests/assets.test.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/tests/assets.test.ts):** Verify all 7 `Ump_*` clips exist, and assert `Ump_Stand` wrist bone positions stay below shoulder height across all keyframes (and mute NLA tracks or avoid leaving unmuted NLA strips in [anim_umpire.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_umpire.py#L715-L720) if any bleed is found).

#### Regression Test Design (Fails on Current Code)
Add a Vitest unit test (`tests/umpireState.test.ts`) exercising the umpire clip selector across a full delivery lifecycle:
1. **Pre-ball / Lobby / Ready:** With `phase: 'ready', stage: 'between'`, even when `lastResult: { outcome: 'six', runs: 6, wicket: false, ... }` persists from the previous ball → assert clip is `'Ump_Stand'`.
2. **Extended `result` phase (FAILS on current code):** Enter `phase: 'result', stage: 'result', lastResult: { outcome: 'four', ... }`, advance `dt` for `3.0 s` (longer than `Ump_Four` 1.4 s + 0.6 s hold, while `stepResult()` is still waiting up to `RESULT_MAX = 6 s` for fielders) → **current code still returns `'Ump_Four'` frozen at `t = 1.4 s`**; fixed code returns `'Ump_Stand'`.
3. **Paused mid-delivery with `calls` (FAILS on current code):** Enter `phase: 'paused', stage: 'in-play', calls: ['wide']` → **current code returns `'Ump_Wide'` while paused**; fixed code freezes the pre-pause clip/clock.
4. **Lobby with non-reset snapshot (FAILS on current code):** Call with `lobby: true, phase: 'result', lastResult: { wicket: true, outcome: 'bowled' }` → **current code returns `'Ump_Out'`**; fixed code returns `'Ump_Stand'`.
5. **Asset clip sanity (`tests/assets.test.ts`):** Parse `public/assets/umpire.glb` and verify all 7 `Ump_*` clips exist with durations in `[0.5, 2.5] s`.

#### Files to Change & Risks (Problem 2)
- **Files to change:** [apps/web/src/stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), `apps/web/src/umpireState.ts` (new, pure helper for unit testing), `tests/umpireState.test.ts` (new), [tests/assets.test.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/tests/assets.test.ts), [assets/manifest.json](file:///C:/Users/vsair/OneDrive/Desktop/game/assets/manifest.json), and (only if GLB inspection reveals baked arm-raise contamination in `Ump_Stand`) [tools/cricket/anim_umpire.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_umpire.py).
- **Risks:**
  - If a boundary replay (`ReplayPlayer`) plays while the live engine is in `result`, make sure `signalledBall` is keyed cleanly (or bypassed/isolated during `this.replaying`) so the replay doesn't suppress the live signal or leave a stale signal active when the replay ends.
  - Ensure `?debug` (`this.debug?.ump` and `this.debug?.outcome`) overrides remain intact for visual inspection tools.
