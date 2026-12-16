import type { Stadium } from './stadium';

/**
 * `?perf=1` readout for checking a real phone: frame interval percentiles over the last ~4 s, physics time per frame,
 * draw calls and render resolution. Plain DOM, refreshed twice a second, so it costs nothing measurable.
 */
export class PerfOverlay {
  private readonly el: HTMLElement;
  private readonly frames = new Float32Array(240);
  private readonly phys = new Float32Array(240);
  private n = 0;
  private worst = 0;
  private lastPaint = 0;

  constructor(host: HTMLElement) {
    this.el = document.createElement('pre');
    this.el.className = 'perf-overlay';
    this.el.setAttribute('aria-hidden', 'true');
    Object.assign(this.el.style, {
      position: 'fixed', left: '4px', bottom: '4px', zIndex: '20000', margin: '0', padding: '4px 6px',
      font: '11px/1.3 ui-monospace, monospace', color: '#d8ffe4', background: '#000a', pointerEvents: 'none',
    });
    host.appendChild(this.el);
  }

  /** Call once per played frame with the wall interval since the last frame and the physics time it took (ms). */
  frame(intervalMs: number, physicsMs: number, stadium: Stadium) {
    if (intervalMs <= 0) return;
    const i = this.n++ % this.frames.length;
    this.frames[i] = intervalMs;
    this.phys[i] = physicsMs;
    this.worst = Math.max(this.worst, intervalMs);
    const now = performance.now();
    if (now - this.lastPaint < 500) return;
    this.lastPaint = now;
    const count = Math.min(this.n, this.frames.length);
    const sorted = Array.from(this.frames.subarray(0, count)).sort((a, b) => a - b);
    const pct = (p: number) => sorted[Math.min(count - 1, Math.floor(p * count))].toFixed(0);
    let physSum = 0;
    for (let k = 0; k < count; k++) physSum += this.phys[k];
    const canvas = stadium.renderer.domElement;
    this.el.textContent =
      `fps ${(1000 / (sorted.reduce((a, b) => a + b, 0) / count)).toFixed(0)}  frame p50 ${pct(.5)} p95 ${pct(.95)} p99 ${pct(.99)} worst ${this.worst.toFixed(0)} ms\n`
      + `physics ${(physSum / count).toFixed(1)} ms  calls ${stadium.renderer.info.render.calls}  `
      + `${canvas.width}x${canvas.height}${stadium.phonePerformance ? '  phone' : ''}`;
    this.worst = 0;
  }
}
