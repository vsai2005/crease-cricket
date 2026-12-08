import { describe, expect, it } from 'vitest';
import { CricketGame, STEP } from '../packages/cricket';

/**
 * Simulation cost on the host running the tests (not the target phone). Logs median / p95 per fixed step and per
 * render-frame update so docs/PERFORMANCE_REPORT.md can quote measured numbers. The assertion is the preliminary
 * 4 ms p95 budget per simulation step.
 */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

describe('simulation performance (host measurement)', () => {
  it('fixed-step update stays inside the 4 ms p95 budget', () => {
    const frameTimes: number[] = [];
    let steps = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const game = new CricketGame({ seed, difficulty: 'club', batControl: 'live' });
      for (let ball = 0; ball < 6; ball++) {
        game.start();
        let guard = 0;
        while (game.getSnapshot().phase !== 'ready' && game.getSnapshot().phase !== 'complete' && guard++ < 4000) {
          const t0 = performance.now();
          game.update(1 / 60);
          const snap = game.getSnapshot();
          // A still bat at the crease: exercises the live sweep every frame.
          game.batSample({ x: 0.3, y: 0.95, z: 9.1 }, { x: 0.25, y: 0.12, z: 8.9 }, 0.1, true);
          frameTimes.push(performance.now() - t0);
          steps += 2;
          void snap;
        }
      }
    }
    const median = percentile(frameTimes, 0.5), p95 = percentile(frameTimes, 0.95), max = Math.max(...frameTimes);
    console.log(`[simPerf] frames=${frameTimes.length} steps~${steps} STEP=${STEP.toFixed(5)} median=${median.toFixed(4)}ms p95=${p95.toFixed(4)}ms max=${max.toFixed(3)}ms`);
    expect(p95).toBeLessThan(4);
  }, 60000);
});
