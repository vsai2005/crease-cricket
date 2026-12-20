import { describe, expect, it } from 'vitest';
import { CricketGame, MAX_SWEEP_GAP } from '../packages/cricket';

type P = { x: number; y: number; z: number };
const step = (g: CricketGame, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };
/** Ball position at bat height in the batting zone from an unstruck twin game. */
function contactPoint(): { t: number; ball: P; seed: number } {
  for (let seed = 1; seed < 60; seed++) {
    const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
    let s = step(g, g.getSnapshot().contactTime - 0.15);
    for (let i = 0; i < 400 && s.phase === 'bowling'; i++) {
      if (s.ball.z > 8 && s.ball.z < 9.4 && s.ball.y > 0.3 && s.ball.y < 0.9) return { t: s.time, ball: { ...s.ball }, seed };
      g.update(1 / 240); s = g.getSnapshot();
    }
  }
  throw new Error('no delivery at bat height');
}
const C = contactPoint();
const bat = (dx: number) => ({ grip: { x: C.ball.x + dx, y: C.ball.y + 0.55, z: C.ball.z }, tip: { x: C.ball.x + dx, y: C.ball.y - 0.3, z: C.ball.z } });

/** Two trusted samples on opposite sides of the ball, `gap` seconds apart around the ball's arrival; optionally a
 * processed-but-lost camera frame in between. */
function play(gap: number, lostBetween: boolean) {
  const g = new CricketGame({ seed: C.seed, difficulty: 'club', batControl: 'live' }); g.start();
  step(g, C.t - gap / 2); let b = bat(-0.6); g.batSample(b.grip, b.tip, 0, true);
  if (lostBetween) { step(g, C.t - gap / 4); g.batLost(0); }
  step(g, C.t + gap / 2); b = bat(0.6); g.batSample(b.grip, b.tip, 0, true);
  step(g, C.t + gap / 2 + 0.05);
  return g.getSnapshot();
}

describe('tracking loss vs slow inference (Stage 5.2)', () => {
  it('a real swing across the ball during a slow-inference gap (no frames lost) still hits', () => {
    expect(play(0.2, false).liveContact).toBeTruthy();
    expect(play(0.45, false).liveContact).toBeTruthy(); // within MAX_SWEEP_GAP: measured stalls reach ~0.5 s
  });
  it('a processed frame with no usable bat (tracking lost) breaks the sweep: no teleport hit, counted as lost', () => {
    const s = play(0.2, true);
    expect(s.liveContact).toBeNull();
    expect(s.debug?.rejects?.lost).toBeGreaterThan(0);
  });
  it('a pathological stall longer than MAX_SWEEP_GAP is not swept (counted as gap)', () => {
    const s = play(MAX_SWEEP_GAP + 0.1, false);
    expect(s.liveContact).toBeNull();
    expect(s.debug?.rejects?.gap).toBeGreaterThan(0);
  });
  it('rejections after the contact window (player turning to watch the ball) are not counted', () => {
    const g = new CricketGame({ seed: C.seed, difficulty: 'club', batControl: 'live' }); g.start();
    step(g, C.t - 0.2); const b = bat(-1.5); g.batSample(b.grip, b.tip, 0, true); // a clean miss, well wide
    const s0 = step(g, g.getSnapshot().releaseTime! + 0.01);
    void s0;
    const late = (g.getSnapshot().contactTime ?? 0) + 0.6;
    for (let k = 0; k < 6; k++) { step(g, late + k * 0.1); g.batLost(0); g.batSample(b.grip, b.tip, 0, false); }
    const r = g.getSnapshot().debug?.rejects;
    expect((r?.lost ?? 0) + (r?.untrusted ?? 0)).toBe(0);
  });
});

// Playability V4: on a laptop at ~10 poses/s the fastest part of a real swing is the frame that blurs out. One lost
// frame inside a swing that keeps going the same way is bridged; teleports and longer losses still break the sweep.
describe('blur bridge (Playability V4)', () => {
  function swing(lost: number, swingFirst = true) {
    const g = new CricketGame({ seed: C.seed, difficulty: 'club', batControl: 'live' }); g.start();
    // 10 poses/s at a steady 5 m/s: -0.2 s and -0.1 s on the approach, a lost frame, then +0.1 s beyond the ball (the
    // straight path crosses the ball's line exactly as it arrives).
    const at = (k: number) => bat(0.5 * k);
    if (swingFirst) { step(g, C.t - 0.2); const b0 = at(-2); g.batSample(b0.grip, b0.tip, 0, true); }
    step(g, C.t - 0.1); let b = at(-1); g.batSample(b.grip, b.tip, 0, true);
    for (let i = 0; i < lost; i++) { step(g, C.t + 0.01 * (i + 1)); g.batLost(0); }
    step(g, C.t + 0.1); b = at(1); g.batSample(b.grip, b.tip, 0, true);
    step(g, C.t + 0.15);
    return { s: g.getSnapshot(), bridged: g.bridged };
  }
  it('one blurred frame inside a continuing swing is swept across: the hit counts', () => {
    const r = swing(1);
    expect(r.bridged).toBe(1);
    expect(r.s.liveContact).toBeTruthy();
  });
  it('two lost frames in a row still break the sweep', () => {
    const r = swing(2);
    expect(r.bridged).toBe(0);
    expect(r.s.liveContact).toBeNull();
  });
  it('without swing history (a bat that reappears elsewhere) the loss still breaks the sweep', () => {
    const r = swing(1, false);
    expect(r.bridged).toBe(0);
    expect(r.s.liveContact).toBeNull();
  });
});

describe('slow motion and the implausible-movement guard (Playability V4 Beginner)', () => {
  // A real, smooth swing: the hands sweep 1.2 m in 0.2 s (peak ~180 m/s^2). Shown at 0.5x game time it spans half
  // the game seconds: 2x the speed and 4x the acceleration (~720 m/s^2, over MAX_GRIP_ACCEL) in game terms.
  function swing(gameScale: number, told: number) {
    const g = new CricketGame({ seed: C.seed, difficulty: 'club', batControl: 'live' }); g.start();
    g.inputTimeScale = told;
    step(g, C.t - 0.6);
    const t0 = g.getSnapshot().time;
    for (let i = 0; i <= 15; i++) {
      const tr = i / 60, k = Math.min(1, tr / 0.2), x = -0.6 + 1.2 * k * k * (3 - 2 * k);
      step(g, t0 + tr * gameScale);
      const b = bat(x - C.ball.x + 3); g.batSample(b.grip, b.tip, 0, true); // well clear of the ball
    }
    return g.getSnapshot().debug?.rejects?.implausible ?? 0;
  }
  it('real time: accepted', () => { expect(swing(1, 1)).toBe(0); });
  it('slow motion without telling the engine: the real swing is rejected (the bug)', () => { expect(swing(0.5, 1)).toBeGreaterThan(0); });
  it('slow motion with inputTimeScale: accepted', () => { expect(swing(0.5, 0.5)).toBe(0); });
});

it.each(['handoff','recalibration'])('does not award a hit across a controller %s',reason=>{
  const g=new CricketGame({seed:C.seed,difficulty:'club',batControl:'live'});
  g.start();
  step(g,C.t-.1);
  const a=bat(-.6), b=bat(.6);
  g.batSample(a.grip,a.tip,0,true,undefined,'phone');
  step(g,C.t+.1);
  if(reason==='recalibration')g.resetBatSweep();
  g.batSample(b.grip,b.tip,0,true,undefined,reason==='handoff'?'camera':'phone');
  expect(step(g,C.t+.15).liveContact).toBeFalsy();
});
