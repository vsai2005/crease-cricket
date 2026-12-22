# Offline play and local storage

Run `npm run build` to compile the game and generate `dist/sw.js` and `dist/precache.json`. The build runs `node tools/build_pwa.mjs` after Vite. For a custom Vite output directory, pass that same path to `node tools/build_pwa.mjs <directory>`.

Run `npm run preview`, open the game on localhost, and wait for its service worker to activate before going offline. The first visit downloads the game, Motion Lab entry point, fonts and standard 3D assets. Before relying on offline camera controls, start camera mode online with the active service worker and wait until tracking is ready. This saves the tracking code, Lite model and WASM variant used by this browser. Repeat after a build update or browser storage eviction. Optional premium graphics also require first use online. `dist/precache.json` lists the actual build files and their SHA-256 digests. A change to the file set, file contents, or worker logic produces a new cache version.

The worker uses the currently active build for known assets and navigation to the game and Motion Lab. Unknown navigations fall back to the game when the network is unavailable. Only files included in the build are cached. The worker ignores cross-origin requests and leaves unrelated caches intact. The new worker activates as soon as its core install completes and removes older game caches. Browser storage may be cleared or evicted, in which case another online visit is needed.

## Updates

An update never reloads an open page. Until 2026-12-22 it did, and a match in progress was lost.

- Every file in `public/assets` has a version made from its content in its address (`tools/asset_versions.mjs`, `assetUrl.ts`).
  Files that did not change keep their address.
- Opening the game online always loads the newest page. It asks for its own file versions, so it never gets an older saved
  model. The new worker saves the new version in the background: unchanged files are copied from the older copy, files
  the game has just loaded come from the browser's cache, and only the rest is downloaded. Each file is checked against its
  hash. A download that was cut short continues at the next visit.
- The new worker waits. The page names its own script, and the worker takes over at once if it belongs to that version.
- A page that stays open looks for updates outside a match, at most every half hour. If there is one, the lobby shows
  "A new version is ready". Pressing it loads the new version.

Measured in Chrome with an empty profile at 844 × 390, before compression: first visit 42.9 MB (72.2 before), an update with new
code and one changed model 7.0 MB (at least 41.5 before).

## Local state

- `useSettingsStore` in `packages/ui` stores sound, graphics quality, large HUD text and automatic bowling in `localStorage` under `crease-settings`. Use `GraphicsQuality` for the `balanced` and `low` graphics settings. The existing labelled game controls can consume the hook directly.
- `createLocalTelemetry()` in `packages/telemetry` keeps the latest 120 rendered frame intervals, inference times and browser frame ages in memory. Call `recordFrame(ms)` with an actual frame interval and `recordInference` with the numeric `onDiagnostic` fields. `snapshot()` provides mean and 95th-percentile summaries, frame rate when available, and the current session's last reported rejected-frame count. The package sends no requests, saves no camera data, and does not measure real camera-to-display latency.
- Completed innings continue to use the game's IndexedDB database `crease`, object store `innings`, with the score, wickets and completion time. Results and settings are scoped to the browser profile and origin.

## Verification

Run `npm test -- tests/offline.test.ts`. The suite checks content-dependent version changes, precise cache scope, installation and deletion behavior, navigation fallback, settings hydration and bounded telemetry summaries.

For a production browser check, start the preview with a fresh browser profile. Wait until `navigator.serviceWorker.controller?.state` is `activated`, and compare the current cache's keys with `/precache.json`. Change an option in Settings, disable the browser's network, and reload the game. Confirm the stadium loads, the setting persists, a manual six-ball over completes, and its result exists in IndexedDB. Open `/apps/motion-lab/` while still offline to confirm that the secondary entry point loads. A synthetic or manual-input browser check does not close the human webcam acceptance gate.

On December 2, 2026, TypeScript and all five focused tests passed. Chrome activated a production build with 28 cached files, matching all entries in `precache.json`. It removed a test cache under the game's prefix and preserved an unrelated cache. With networking disabled, the game reloaded from the service worker, rendered the stadium, retained changes to sound, graphics and HUD size, and accepted keyboard input to start a manual over. The full offline over exceeded the browser test timeout, so that run did not independently verify a completed IndexedDB result. Chrome also loaded both `/apps/motion-lab/` and `/apps/motion-lab/index.html` offline at 390 CSS pixels wide, with no observed off-origin requests or page errors in the lab check.

### Camera assets on demand

The production browser audit in `tests/e2e/cameraUsage.spec.ts` checks three manual deliveries for zero media calls and zero pose resource requests. For the camera check, generate the avatar fixture using [the motion instructions](motion/refinement/README.md). With the production preview running on loopback, run `CRICKET_E2E_URL=http://127.0.0.1:45288 node tools/cameraPerformance.mjs --offline`. The test opens a simulated camera, verifies the cached model and WASM, disables networking in its browser context and reloads into free batting. It requires a live virtual body and bat after the reload.

Both checks passed on the December 20 build. The initial cache omitted ten tracking assets totalling 39,847,485 bytes before transfer compression. The browser later downloads the variants it uses. The manual test does not measure the cost of unrelated optional graphics.
