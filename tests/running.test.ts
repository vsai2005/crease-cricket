import { describe, expect, it } from 'vitest';
import { CricketGame, type Shot } from '../packages/cricket';

/** Running between the wickets from the ball's real position, the fielders' interception and the batters' speed. */
const SHOTS: Shot[] = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'];
function play(seed: number, autoRun: boolean, call?: (g: CricketGame) => void) {
  const g = new CricketGame({ seed, difficulty: 'club', target: 500, overs: 20, wickets: 50, autoRun });
  g.start();
  const c = g.getSnapshot().contactTime;
  while (g.getSnapshot().time < c - 0.005 - (seed % 5) * 0.025) g.update(1 / 120);
  g.swing(SHOTS[seed % 6], 0.8);
  for (let i = 0; i < 6000 && g.getSnapshot().phase !== 'result'; i++) { g.update(1 / 120); call?.(g); }
  return g.getSnapshot();
}

describe('running between the wickets', () => {
  it('Manual Running takes no runs unless called; a call starts one', () => {
    let manualRuns = 0, called = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = play(seed, false);
      manualRuns += s.lastResult!.runsCompleted ?? 0;
      const c = play(seed, false, g => { const st = g.getSnapshot(); if (st.phase === 'flight' && (st.runners ?? []).every(r => r.state !== 'running')) g.callRun('run'); });
      if ((c.runners ?? []).some(r => r.state === 'out') || (c.lastResult!.runsCompleted ?? 0) > 0) called++;
    }
    expect(manualRuns).toBe(0);
    expect(called).toBeGreaterThan(5);
  }, 60000);
  it('Auto Running takes singles and twos from the play itself, and run-outs stay possible but rare', () => {
    const hist: Record<number, number> = {}; let runOuts = 0, n = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const s = play(seed, true); n++;
      const r = s.lastResult!;
      if (r.dismissal === 'run-out') runOuts++;
      if (!r.dismissal && r.outcome === 'runs') hist[r.runsCompleted ?? 0] = (hist[r.runsCompleted ?? 0] ?? 0) + 1;
    }
    expect(hist[1] ?? 0).toBeGreaterThan(5);
    expect(hist[2] ?? 0).toBeGreaterThan(2);
    expect(runOuts / n).toBeLessThan(0.05);
  }, 60000);
});

describe('relay throws', () => {
  it('long throws from the deep go through a relay fielder (the ground is 64 x 70 m)', () => {
    let relays = 0, longDirect = 0;
    for (let seed = 1; seed <= 120 && relays === 0; seed++) {
      const s = play(seed, true);
      for (const e of s.events ?? []) if (e.type === 'throw') {
        if (e.detail === 'relay') relays++;
        else if (Math.hypot(e.x!, e.z! - (e.end === 'striker' ? 10.06 : -10.06)) > 55 && e.detail === 'direct') longDirect++;
      }
    }
    expect(relays).toBeGreaterThan(0);
    expect(longDirect).toBe(0);
  }, 60000);
});
