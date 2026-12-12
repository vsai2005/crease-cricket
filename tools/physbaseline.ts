// Physics plan baseline (engine only, no browser): the same engine and stroke model as keyboard play.
//  1. Launch check: a ball struck straight down the ground from the batter (x 0, y 1.0, z 8.4) at 22 / 26 / 30 m/s and
//     5-45 deg elevation, on the default outfield: carry (first bounce), total distance, rope reached.
//  2. Strokes: N keyboard-equivalent strokes on 'club' (seeded shot, power and timing), one game per over, with the
//     Jolt wicket world: fours, sixes, wickets by kind (run-outs among them), runs per ball.
// Usage: node --experimental-transform-types tools/physbaseline.ts [strokes=300] [out.json]
import { writeFileSync } from 'node:fs';
import { ballAt, advanceBall, measureLaunch, seededRandom, type Ball } from '../packages/cricket/physics.ts';
import { beyondRope, STEP } from '../packages/cricket/config.ts';
import { createCricketGame, type CricketGame, SHOTS } from '../packages/cricket/index.ts';

const [strokesArg = '300', outPath = ''] = process.argv.slice(2);

function launchCheck() {
  const rows: Array<{ speed: number; elevation: number; carry: number; total: number; rope: boolean; flight: number }> = [];
  for (const speed of [22, 26, 30]) for (const elevation of [5, 15, 25, 35, 45]) {
    const e = elevation * Math.PI / 180;
    const ball: Ball = ballAt({ x: 0, y: 1.0, z: 8.4 }, { x: 0, y: speed * Math.sin(e), z: -speed * Math.cos(e) });
    let t = 0, carry = NaN, rope = false;
    while (t < 20 && !ball.stopped) {
      const b = advanceBall(ball, STEP);
      t += STEP;
      if (b && Number.isNaN(carry)) carry = 8.4 - b.z;
      if (beyondRope(ball.position.x, ball.position.z)) { rope = true; break; }
    }
    if (Number.isNaN(carry)) carry = 8.4 - ball.position.z;
    rows.push({ speed, elevation, carry: +carry.toFixed(1), total: +(8.4 - ball.position.z).toFixed(1), rope, flight: +t.toFixed(2) });
  }
  return rows;
}

function advanceTo(game: CricketGame, time: number) {
  let remaining = time - game.getSnapshot().time;
  while (remaining > 1e-9) { const dt = Math.min(1 / 60, remaining); game.update(dt); remaining -= dt; }
}

async function strokes(n: number) {
  const rnd = seededRandom(20261212);
  const tally = { balls: 0, runs: 0, fours: 0, sixes: 0, dots: 0, wickets: 0, wides: 0, noBalls: 0, byKind: {} as Record<string, number>, exitSpeeds: [] as number[], noSwing: 0 };
  // One long game (one Jolt world): a game per over exhausted Jolt's WASM heap after ~45 worlds.
  const game = await createCricketGame({ seed: 7000, difficulty: 'club', overs: Math.ceil(n / 6) + 20, wickets: 9999, target: 99999 });
  {
    for (let ball = 0; tally.balls < n && ball < n * 2; ball++) {
      game.start();
      const s0 = game.getSnapshot();
      if (s0.phase === 'complete') break;
      const shot = SHOTS[Math.floor(rnd() * SHOTS.length)];
      const timing = (rnd() - 0.5) * 0.24; // -120 .. +120 ms around ideal contact
      const power = 0.5 + 0.5 * rnd();
      advanceTo(game, s0.contactTime + timing);
      const swung = game.swing(shot, power);
      if (!swung) tally.noSwing++;
      for (let i = 0; i < 2400 && ['bowling', 'flight', 'result'].includes(game.getSnapshot().phase); i++) game.update(1 / 60);
      const snap = game.getSnapshot();
      const h = snap.history.at(-1);
      if (!h) continue;
      tally.balls++;
      if (h.extra === 'wide') tally.wides++; else if (h.extra === 'no-ball') tally.noBalls++;
      tally.runs += h.runs;
      if (h.runs === 4) tally.fours++; else if (h.runs === 6) tally.sixes++; else if (h.runs === 0 && !h.wicket) tally.dots++;
      if (h.wicket) { tally.wickets++; const k = h.dismissal ?? 'other'; tally.byKind[k] = (tally.byKind[k] ?? 0) + 1; }
      if (snap.launchVelocity) tally.exitSpeeds.push(measureLaunch(snap.launchVelocity).speed);
    }
  }
  const ex = tally.exitSpeeds.sort((a, b) => a - b), q = (f: number) => ex.length ? +ex[Math.floor(ex.length * f)].toFixed(1) : NaN;
  return { ...tally, exitSpeeds: undefined, exitSpeed: { n: ex.length, p25: q(0.25), median: q(0.5), p90: q(0.9), max: q(0.999) }, runsPerBall: +(tally.runs / tally.balls).toFixed(3) };
}

const result = { launch: launchCheck(), strokes: await strokes(+strokesArg) };
console.log(JSON.stringify(result.strokes));
console.table(result.launch);
if (outPath) writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
