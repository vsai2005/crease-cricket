# Research + root-cause audit: slow first load, and umpire signalling before the ball (no code changes)

IMPORTANT: Do NOT run any terminal/shell commands (they are blocked). Use only file-reading and web search/fetch
tools. Do not edit files. Output the full report as your final answer in Markdown.

Project: browser cricket game (Vite 8, three.js 0.187, React 19, MediaPipe, Jolt WASM, KTX2/meshopt GLBs, a PWA
service worker built by tools/build_pwa.mjs). Will be hosted as a static site on Vercel.

## Problem 1 — slow first load
The player says: when the game opens it takes a long time before ANY ground/stadium is shown, even on the hosted
server. Read: index.html, vite.config.ts, vite.mobile.config.ts, apps/web/src/main.tsx (startup, Stadium creation,
`ready`, loading UI), apps/web/src/stadium.ts (constructor, GLTFLoader/KTX2Loader/MeshoptDecoder setup, which GLBs
load and whether they load in parallel or in sequence, what blocks `ready`, shader compile / `renderer.compile`,
PMREM generation, crowd raycasting placement), packages/cricket/index.ts + jolt.ts (WASM init on the critical path?),
packages/motion (does MediaPipe model / WASM load before the stadium?), tools/build_pwa.mjs, public/assets sizes
(docs/ASSET_MANIFEST.md, assets/manifest.json), docs/PERFORMANCE_REPORT.md.
Deliver: the critical path from navigation to first visible ground, step by step, with file:line, what each step
costs (download MB, decode/compile, CPU), and which run in series that could be parallel or deferred.
Then a fix plan ranked by gain: e.g. show a cheap ground/sky immediately and stream heavy assets after; parallel
loads; lazy-load Jolt, MediaPipe, crowd, pavilion/stadium detail, character LODs; preload hints
(`<link rel=modulepreload>`, preload for the first GLB), Vercel caching headers (immutable hashed assets; vercel.json
example), compression (Brotli for .wasm/.glb), KTX2 transcoder worker warmup, `renderer.compileAsync`, avoid
blocking `await` chains, progress UI. Cite sources (three.js docs, web.dev, Vercel docs). Give a measurable target
(time to first ground frame) and how to measure it locally (a Playwright probe with network throttling).

## Problem 2 — umpire shows signals before the ball is bowled
The player says: the umpire stands and shows hand signals even when the ball has not been bowled. Read
apps/web/src/stadium.ts (umpire clip selection: Ump_Stand / Watch / Out / Four / Six / Wide / NoBall, how it is
driven from the delivery result, `?umpclip=0`), poses.ts (poseUmpire), main.tsx (what result/phase is passed to the
stadium each frame), packages/cricket/index.ts (snapshot `lastResult`, phases 'ready', 'runup', 'delivery', 'result',
'between'), tools/cricket/anim_umpire.py (clip contents, e.g. does Ump_Stand itself contain arm raises?).
Deliver: the exact root cause(s) with file:line (e.g. lastResult from the previous ball persisting into the next
ball's 'ready'/'runup' phase; a signal clip looping instead of clamping; a default clip that is a signal; a phase
mapping error), the correct state machine (when each signal should start and end in real cricket: signals are
given after the ball is dead; the bowler's-end umpire watches during the run-up), and a regression test design that
fails on the current code.

## Deliverable
Two sections with root causes, ranked fixes, files to change, tests/probes to add, risks.
