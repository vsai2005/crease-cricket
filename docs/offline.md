# Offline play and local storage

Run `npm run build` to compile the game and generate `dist/sw.js` and `dist/precache.json`. The build runs `node tools/build_pwa.mjs` after Vite. For a custom Vite output directory, pass that same path to `node tools/build_pwa.mjs <directory>`.

Run `npm run preview`, open the game on localhost, and wait for its service worker to activate before going offline. The first visit downloads the local game, Motion Lab, models, WASM, fonts and 3D assets. `dist/precache.json` lists the actual build files and their SHA-256 digests. A change to the file set, file contents, or worker logic produces a new cache version.

The worker uses the currently active build for known assets and navigation to the game and Motion Lab. Unknown navigations fall back to the game when the network is unavailable. Only files included in the build are cached. The worker ignores cross-origin requests and leaves unrelated caches intact. An update waits for existing game tabs to close before deleting the previous build's cache. Browser storage may be cleared or evicted, in which case another online visit is needed.

## Local state

- `useSettingsStore` in `packages/ui` stores sound, graphics quality, large HUD text and automatic bowling in `localStorage` under `crease-settings`. Use `GraphicsQuality` for the `balanced` and `low` graphics settings. The existing labelled game controls can consume the hook directly.
- `createLocalTelemetry()` in `packages/telemetry` keeps the latest 120 rendered frame intervals, inference times and browser frame ages in memory. Call `recordFrame(ms)` with an actual frame interval and `recordInference` with the numeric `onDiagnostic` fields. `snapshot()` provides mean and 95th-percentile summaries, frame rate when available, and the current session's last reported rejected-frame count. The package sends no requests, saves no camera data, and does not measure real camera-to-display latency.
- Completed innings continue to use the game's IndexedDB database `crease`, object store `innings`, with the score, wickets and completion time. Results and settings are scoped to the browser profile and origin.

## Verification

Run `npm test -- tests/offline.test.ts`. The suite checks content-dependent version changes, precise cache scope, installation and deletion behavior, navigation fallback, settings hydration and bounded telemetry summaries.

For a production browser check, start the preview with a fresh browser profile. Wait until `navigator.serviceWorker.controller?.state` is `activated`, and compare the current cache's keys with `/precache.json`. Change an option in Settings, disable the browser's network, and reload the game. Confirm the stadium loads, the setting persists, a manual six-ball over completes, and its result exists in IndexedDB. Open `/apps/motion-lab/` while still offline to confirm that the secondary entry point loads. A synthetic or manual-input browser check does not close the human webcam acceptance gate.

On December 2, 2026, TypeScript and all five focused tests passed. Chrome activated a production build with 28 cached files, matching all entries in `precache.json`. It removed a test cache under the game's prefix and preserved an unrelated cache. With networking disabled, the game reloaded from the service worker, rendered the stadium, retained changes to sound, graphics and HUD size, and accepted keyboard input to start a manual over. The full offline over exceeded the browser test timeout, so that run did not independently verify a completed IndexedDB result. Chrome also loaded both `/apps/motion-lab/` and `/apps/motion-lab/index.html` offline at 390 CSS pixels wide, with no observed off-origin requests or page errors in the lab check.
