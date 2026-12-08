/**
 * Stage 6 pose benchmark (dev only, not shipped): measures the inference pipeline WITHOUT the game, using the same
 * worker engine and the same latest-frame rule as the game. Optional synthetic GPU load (?load=1) approximates
 * render contention. Results go to window.__bench for tools/posebench.mjs.
 */
import { createPoseEngine, urlEngineOptions } from '../../packages/pose-engine/index.ts';

const q = new URLSearchParams(location.search);
const secs = Number(q.get('secs') ?? 20), load = q.get('load') === '1';
const out = document.getElementById('out')!, video = document.getElementById('v') as HTMLVideoElement;
type Row = { capture: number; prepare: number; roundtrip: number; infer: number; done: number; age: number; person: boolean };
const rows: Row[] = [];
let framesSeen = 0, busy = false, latest: { t: number; media: number } | null = null, lastMedia = -1;

function gpuLoad(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2')!;
  const vs = `#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0,1);}`;
  const fs = `#version 300 es\nprecision highp float;out vec4 o;uniform float t;void main(){vec2 u=gl_FragCoord.xy/540.;float a=0.;for(int i=0;i<120;i++){a+=sin(u.x*float(i)+t)*cos(u.y*float(i)-t);}o=vec4(a*.01,.2,.3,1);}`;
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram()!; gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = gl.getUniformLocation(pr, 't');
  const draw = (t: number) => { gl.uniform1f(u, t / 1000); gl.drawArrays(gl.TRIANGLES, 0, 3); requestAnimationFrame(draw); };
  requestAnimationFrame(draw);
}

async function main() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } });
  video.srcObject = stream; await video.play();
  const settings = stream.getVideoTracks()[0].getSettings();
  const t0 = performance.now();
  const engine = await createPoseEngine(new AbortController().signal);
  const initMs = performance.now() - t0;
  if (load) gpuLoad(document.getElementById('load') as HTMLCanvasElement);
  const pump = async () => {
    if (busy || !latest || latest.media <= lastMedia) return;
    busy = true; const f = latest; lastMedia = f.media;
    try {
      const r = await engine.infer(video, f.t);
      const done = performance.now();
      rows.push({ capture: f.t, prepare: r.prepareMs ?? 0, roundtrip: r.roundtripMs ?? r.inferenceMs, infer: r.inferenceMs, done, age: done - f.t, person: r.frame.landmarks.length > 0 });
    } finally { busy = false; void pump(); }
  };
  const onFrame = (now: number, meta: VideoFrameCallbackMetadata) => {
    framesSeen++; const c = meta.captureTime; latest = { t: c !== undefined && c > 0 && c <= now ? c : now, media: meta.mediaTime };
    void pump(); video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
  const start = performance.now(), warm = 3000;
  await new Promise(r => setTimeout(r, (secs * 1000) + warm));
  const use = rows.filter(r => r.done - start > warm), dur = (performance.now() - start - warm) / 1000;
  const pct = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1) : null; };
  const gaps = use.slice(1).map((r, i) => r.done - use[i].done);
  const res = {
    config: { ...urlEngineOptions(), backend: engine.backend, delegateUsed: engine.delegate, load, camera: { w: settings.width, h: settings.height, fps: settings.frameRate } },
    initMs: Math.round(initMs), seconds: +dur.toFixed(1), cameraFps: +(framesSeen / ((performance.now() - start) / 1000)).toFixed(1),
    posesPerSec: +(use.length / dur).toFixed(1), personRate: +(use.filter(r => r.person).length / Math.max(1, use.length)).toFixed(2),
    inferMs: { p50: pct(use.map(r => r.infer), .5), p95: pct(use.map(r => r.infer), .95), p99: pct(use.map(r => r.infer), .99) },
    prepareMs: { p50: pct(use.map(r => r.prepare), .5), p95: pct(use.map(r => r.prepare), .95) },
    roundtripMs: { p50: pct(use.map(r => r.roundtrip), .5), p95: pct(use.map(r => r.roundtrip), .95) },
    sampleAgeMs: { p50: pct(use.map(r => r.age), .5), p95: pct(use.map(r => r.age), .95), max: pct(use.map(r => r.age), 1) },
    gapMs: { p50: pct(gaps, .5), p95: pct(gaps, .95), max: pct(gaps, 1), over300: +(gaps.filter(g => g > 300).length / Math.max(1, gaps.length)).toFixed(3) },
    heapMB: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory ? Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1048576) : null,
  };
  (window as unknown as { __bench: unknown }).__bench = res;
  out.textContent = JSON.stringify(res, null, 1);
}
main().catch(e => { out.textContent = 'ERROR ' + String(e); (window as unknown as { __bench: unknown }).__bench = { error: String(e) }; });
