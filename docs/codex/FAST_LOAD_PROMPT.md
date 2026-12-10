# Codex task: fast first load (ground on screen in about 1 s, everything else streamed)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, current branch. AGENTS.md rules; no commits, no npm installs, no network.
8 GB laptop: run only the named tests. Plan + evidence: `docs/research/LOAD_UMPIRE_RESEARCH.md` Problem 1 (verify
each claim). Claude confirmed: SW precache with `cache: 'reload'` of every dist file (tools/build_pwa.mjs:13), SW
registered at module load (main.tsx:476); `umpire.glb` (stadium.ts:529) and `crowd.glb` (:561) load serially after
the 6-GLB Promise.all; crowd placement raycasts the stadium (:578); nothing is added to the scene until all GLBs load.

## Do (ranked)
1. PWA: register the SW only after the stadium is ready + idle; precache only the app shell + first-view assets;
   exclude MediaPipe wasm/js/task files, unused GLBs (quaternius_base, athlete if unused — check references), raw
   textures already embedded in GLBs, benchmark models; runtime cache-first for GLB/wasm on demand. Keep offline play
   working after the first full visit (document what is cached when).
2. Instant ground: the Stadium constructor shows a cheap procedural ground + pitch + sky immediately (no download);
   load in tiers: stadium.glb alone first (add to scene, remove placeholder) -> characters + equipment + umpire in
   parallel -> resolve `ready` -> crowd and other extras in the background. Progress callback for the lobby
   (percentage instead of a static "Preparing the stadium…").
3. Crowd: precompute the seat-row heights (no runtime raycast): generate a small JSON from the current stadium
   geometry with a node script (tools/) or in stadium.py, and use it at runtime. Keep the visual result the same.
4. Jolt: init lazily when a match starts (setup/begin), not on the lobby; keep the analytic fallback and determinism.
   Make sure the first ball does not stall (warm it while the player is in setup).
5. `renderer.compileAsync` for the stadium/characters before the first frame that shows them (avoid a hitch).
6. Fonts: check fonts.css — if .woff2 files are really TTF, say so and fix the format or the extension (no font
   download from the network; you may convert only if a tool already exists in node_modules, otherwise leave it and
   report). Remove the @import chain (link the font CSS from index.html or inline).
7. Vercel: add `vercel.json` with immutable caching for hashed assets (/assets/*, /basis/*, /wasm/*) and sane
   headers for index.html and sw.js (no-cache). Ensure .wasm is served with application/wasm.
8. Measurement: `tools/loadprobe.mjs` (Playwright, against `npm run mobile` preview on :45174 or a `vite preview`
   of dist, with Chrome network throttling "Fast 4G" and CPU throttling 4x): time to first ground frame, time to
   ready, bytes before ready; print JSON. Claude runs it before/after.

Invariants: gameplay unchanged; assets/visuals unchanged except the placeholder phase; the dev-only globals keep
working (`window.__arena`, `__snap`); `tests/assets.test.ts` passes.

Tests: `npx tsc --noEmit`, `npx vitest run tests/assets.test.ts` + tests you add (tier order / SW asset list).
Final report: changed files, expected numbers, how to run the probe, risks.
