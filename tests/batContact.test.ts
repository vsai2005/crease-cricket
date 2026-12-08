import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import {
  BAT_GEOMETRY, MAX_BAT_SPEED, MAX_EXIT_SPEED, batAt, closestOnBat, lateralOffset, respond, sweepContact,
  type BallSample, type BatSample,
} from '../packages/cricket/livebat';

type P = { x: number; y: number; z: number };
const len = (p: P) => Math.hypot(p.x, p.y, p.z);

/** Read the "Bat" node bounding boxes from the runtime GLB (the mesh the player actually sees). */
function glbBat() {
  const buf = readFileSync('public/assets/equipment.glb');
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const node = json.nodes.find((n: { name: string }) => n.name === 'Bat');
  const boxes = json.meshes[node.mesh].primitives.map((p: { attributes: { POSITION: number } }) => json.accessors[p.attributes.POSITION]);
  return { boxes: boxes as { min: number[]; max: number[] }[] };
}

/** A straight ball along +z passing through `at` at time `tc` with speed `v` (sampled at 120 Hz like the engine). */
function ballPath(at: P, tc: number, v = 30, vx = 0, vy = 0): BallSample[] {
  return Array.from({ length: 60 }, (_, i) => {
    const t = tc - 0.25 + i / 120;
    return { t, position: { x: at.x + vx * (t - tc), y: at.y + vy * (t - tc), z: at.z + v * (t - tc) }, velocity: { x: vx, y: vy, z: v } };
  });
}
/** Bat samples: grip and blade direction, moving with `vel` (m/s) through `t0..t1`. */
function bat(t: number, grip: P, dir: P, trusted = true): BatSample {
  const l = len(dir);
  return { t, grip, tip: { x: grip.x + dir.x / l * 0.86, y: grip.y + dir.y / l * 0.86, z: grip.z + dir.z / l * 0.86 }, trusted };
}
/** Vertical bat whose blade point `along` metres from the grip is at `p` (plus an offset). */
const vertical = (t: number, p: P, along: number, off: P = { x: 0, y: 0, z: 0 }) => bat(t, { x: p.x + off.x, y: p.y + along + off.y, z: p.z + off.z }, { x: 0, y: -1, z: 0 });

describe('visible bat and collider alignment (equipment.glb)', () => {
  it('collider toe, shoulder and blade width match the rendered bat within 1 cm', () => {
    const { boxes } = glbBat();
    const PIVOT_OFFSET = 0.06; // stadium.ts places the bat node origin 0.06 m below the grip along the blade
    const stadium = readFileSync('apps/web/src/stadium.ts', 'utf8');
    expect(stadium).toContain('new THREE.Vector3(0,.06,0)');
    const toe = -Math.min(...boxes.map(b => b.min[1])) + PIVOT_OFFSET;
    const blade = boxes[1];
    const shoulder = -blade.max[1] + PIVOT_OFFSET;
    const halfWidth = Math.max(Math.abs(blade.min[0]), Math.abs(blade.max[0]));
    expect(Math.abs(toe - BAT_GEOMETRY.toe)).toBeLessThan(0.01);
    expect(Math.abs(shoulder - BAT_GEOMETRY.shoulder)).toBeLessThan(0.01);
    expect(Math.abs(halfWidth - BAT_GEOMETRY.halfWidth)).toBeLessThan(0.002);
    // Depth: the collider is not thicker than the visible blade.
    const depth = blade.max[2] - blade.min[2];
    expect(BAT_GEOMETRY.halfDepth * 2).toBeLessThanOrEqual(depth + 1e-3);
  });

  it('keeps the bat rigid while it rotates between camera samples (slerp, not lerp)', () => {
    const a = bat(0, { x: 0, y: 1, z: 9 }, { x: 0, y: -1, z: 0 });
    const b = bat(0.125, { x: 0, y: 1, z: 9 }, { x: 1, y: 0, z: 0 });
    const mid = batAt(a, b, 0.0625);
    const l = len({ x: mid.tip.x - mid.grip.x, y: mid.tip.y - mid.grip.y, z: mid.tip.z - mid.grip.z });
    expect(l).toBeCloseTo(BAT_GEOMETRY.toe, 6);
  });
});

describe('swept contact detection', () => {
  const tc = 1;
  const at = { x: 0, y: 0.6, z: 9 };
  it('finds the earliest contact and its region along the blade', () => {
    for (const [along, region] of [[0.66, 'sweet-spot'], [0.3, 'upper-blade'], [0.78, 'lower-blade'], [0.83, 'toe'], [0.05, 'handle']] as const) {
      const hit = sweepContact(vertical(tc - 0.05, at, along), vertical(tc + 0.05, at, along), ballPath(at, tc));
      expect(hit, `along ${along}`).toBeTruthy();
      expect(hit!.region, `along ${along}`).toBe(region);
      // Earliest contact: the ball front touches the face before reaching the bat centre line.
      expect(hit!.t).toBeLessThan(tc);
      expect(hit!.t).toBeGreaterThan(tc - 0.1);
    }
  });
  it('labels inside and outside edges by side for both batting hands', () => {
    for (const hand of [1, -1] as const) {
      const leg = { x: -0.075 * hand, y: 0, z: 0 }, off = { x: 0.075 * hand, y: 0, z: 0 };
      const hitLeg = sweepContact(vertical(tc - 0.05, at, 0.6, { x: -leg.x, y: 0, z: 0 }), vertical(tc + 0.05, at, 0.6, { x: -leg.x, y: 0, z: 0 }), ballPath(at, tc), { hand });
      const hitOff = sweepContact(vertical(tc - 0.05, at, 0.6, { x: -off.x, y: 0, z: 0 }), vertical(tc + 0.05, at, 0.6, { x: -off.x, y: 0, z: 0 }), ballPath(at, tc), { hand });
      // Ball passing on the leg side of the blade meets the edge facing the leg side = inside edge.
      expect(hitLeg?.region, `hand ${hand}`).toBe('inside-edge');
      expect(hitOff?.region, `hand ${hand}`).toBe('outside-edge');
    }
  });
  it('a ball passing 6 cm clear of the blade is a genuine miss', () => {
    const hit = sweepContact(vertical(tc - 0.05, at, 0.6, { x: 0.054 + 0.036 + 0.06, y: 0, z: 0 }), vertical(tc + 0.05, at, 0.6, { x: 0.054 + 0.036 + 0.06, y: 0, z: 0 }), ballPath(at, tc));
    expect(hit).toBeNull();
  });
  it('does not tunnel when the bat rotates 120 degrees about the hands between two 30 Hz samples', () => {
    // The blade sweeps through the ball's position mid-interval.
    const grip = { x: -0.66, y: 0.6, z: 9 };
    const a = bat(tc - 0.017, grip, { x: Math.cos(-1.05), y: Math.sin(-1.05), z: 0 });
    const b = bat(tc + 0.017, grip, { x: Math.cos(1.05), y: Math.sin(1.05), z: 0 });
    const hit = sweepContact(a, b, ballPath(at, tc, 35));
    expect(hit).toBeTruthy();
    expect(len(hit!.batVelocity)).toBeLessThanOrEqual(MAX_BAT_SPEED + 1e-9);
  });
  it('rejects untrusted (low-confidence) samples', () => {
    expect(sweepContact(vertical(tc - 0.05, at, 0.66, undefined), { ...vertical(tc + 0.05, at, 0.66), trusted: false }, ballPath(at, tc))).toBeNull();
  });
});

describe('impact physics', () => {
  const tc = 1, at = { x: 0, y: 0.6, z: 9 };
  /** Bat moving with velocity `bv` (face leading), contacting at `along`. */
  function swingHit(along: number, bv: P, ballV = 30) {
    const dt = 0.05;
    const p0 = { x: at.x - bv.x * dt, y: at.y - bv.y * dt, z: at.z - bv.z * dt }, p1 = { x: at.x + bv.x * dt, y: at.y + bv.y * dt, z: at.z + bv.z * dt };
    const hit = sweepContact(vertical(tc - dt, p0, along), vertical(tc + dt, p1, along), ballPath(at, tc, ballV));
    expect(hit, `along ${along}`).toBeTruthy();
    return { hit: hit!, res: respond(hit!, { x: 0, y: 0, z: ballV }) };
  }
  it('a stationary defensive bat stops the ball: slow rebound back toward the bowler', () => {
    const { res } = swingHit(0.66, { x: 0, y: 0, z: 0 });
    expect(res.velocity.z).toBeLessThan(0.5);
    // A still bat returns e_A of the incoming speed: ~0.2-0.3 at the sweet spot (Rod Cross), so ~8 m/s from ~30 m/s.
    expect(len(res.velocity)).toBeLessThan(9.5);
  });
  it('the sweet spot gives the strongest shot; toe, upper blade and handle are weaker', () => {
    const swing = { x: 0, y: 0, z: -14 };
    const sweet = len(swingHit(0.66, swing).res.velocity);
    for (const along of [0.83, 0.3, 0.1]) expect(len(swingHit(along, swing).res.velocity), `along ${along}`).toBeLessThan(sweet);
  });
  it('fast swings hit harder than slow swings, and exit speed is bounded', () => {
    const slow = len(swingHit(0.66, { x: 0, y: 0, z: -6 }).res.velocity);
    const fast = len(swingHit(0.66, { x: 0, y: 0, z: -24 }).res.velocity);
    expect(fast).toBeGreaterThan(slow + 5);
    const huge = swingHit(0.66, { x: 0, y: 0, z: -34 }).res;
    expect(len(huge.velocity)).toBeLessThanOrEqual(MAX_EXIT_SPEED + 1e-9);
  });
  it('does not create energy in the bat frame (relative normal speed after <= before)', () => {
    for (const bv of [{ x: 0, y: 0, z: -20 }, { x: 8, y: 0, z: -15 }, { x: 0, y: 5, z: -10 }]) {
      const { hit, res } = swingHit(0.66, bv);
      const before = { x: 0 - hit.batVelocity.x, y: 0 - hit.batVelocity.y, z: 30 - hit.batVelocity.z };
      const after = { x: res.velocity.x - hit.batVelocity.x, y: res.velocity.y - hit.batVelocity.y, z: res.velocity.z - hit.batVelocity.z };
      expect(len(after)).toBeLessThanOrEqual(len(before) + 1e-9);
    }
  });
  it('ball direction follows the bat direction (straight, off side, leg side)', () => {
    const straight = swingHit(0.66, { x: 0, y: 0, z: -15 }).res.velocity;
    const off = swingHit(0.66, { x: 9, y: 0, z: -12 }).res.velocity;
    const leg = swingHit(0.66, { x: -9, y: 0, z: -12 }).res.velocity;
    const angle = (v: P) => Math.atan2(v.x, -v.z);
    expect(Math.abs(angle(straight))).toBeLessThan(0.15);
    expect(angle(off)).toBeGreaterThan(0.3);
    expect(angle(leg)).toBeLessThan(-0.3);
  });
  it('an open (upward-facing) blade lofts the ball; a closed blade keeps it down', () => {
    // Blade tilted with the toe toward (open) or away from (closed) the bowler; the bat swings forward through the ball.
    const tilted = (tilt: number) => {
      const dir = { x: 0, y: -1, z: tilt }, dt = 0.05, along = 0.66, l = Math.hypot(1, tilt);
      const g = (k: number) => ({ x: at.x, y: at.y + along / l, z: at.z - tilt * along / l + 14 * k });
      const hit = sweepContact(bat(tc - dt, g(dt), dir), bat(tc + dt, g(-dt), dir), ballPath(at, tc));
      expect(hit).toBeTruthy();
      return respond(hit!, { x: 0, y: 0, z: 30 }).velocity;
    };
    expect(tilted(-0.6).y).toBeGreaterThan(3); // toe forward: face points up the pitch and upward -> lofted
    expect(tilted(0.6).y).toBeLessThan(0); // toe back: face rolled over -> into the ground
  });
  it('a scoop (bat face up, moving up under the ball) sends it up and over toward the keeper', () => {
    // Horizontal bat under the ball, face up (moving +y).
    const dt = 0.05, y0 = 0.6 - 0.036 - 0.04;
    const a = bat(tc - dt, { x: -0.66, y: y0 - 6 * dt, z: 9 }, { x: 1, y: 0, z: 0 });
    const b = bat(tc + dt, { x: -0.66, y: y0 + 6 * dt, z: 9 }, { x: 1, y: 0, z: 0 });
    const hit = sweepContact(a, b, ballPath(at, tc, 25));
    expect(hit).toBeTruthy();
    const out = respond(hit!, { x: 0, y: 0, z: 25 }).velocity;
    expect(out.y).toBeGreaterThan(4);
    expect(out.z).toBeGreaterThan(0);
  });
  it('edges deflect weakly compared with a middled shot', () => {
    const tcx = 1;
    const middled = respond(sweepContact(vertical(tcx - 0.05, at, 0.66, { x: 0, y: 0, z: 0.5 }), vertical(tcx + 0.05, at, 0.66, { x: 0, y: 0, z: -0.5 }), ballPath(at, tcx))!, { x: 0, y: 0, z: 30 });
    const edgeHit = sweepContact(vertical(tcx - 0.05, at, 0.66, { x: 0.08, y: 0, z: 0.5 }), vertical(tcx + 0.05, at, 0.66, { x: 0.08, y: 0, z: -0.5 }), ballPath(at, tcx))!;
    expect(edgeHit.region).toMatch(/edge/);
    const edged = respond(edgeHit, { x: 0, y: 0, z: 30 });
    expect(edged.quality).toBe('edge');
    // The edge keeps much of the ball's original direction (toward the keeper / slips) instead of reversing it.
    expect(edged.velocity.z).toBeGreaterThan(middled.velocity.z);
  });
  it('an off-centre hit across the face twists the bat: less effective mass, slower exit than a middled one', () => {
    const tcx = 1, swing = (dx: number) => sweepContact(vertical(tcx - 0.05, at, 0.66, { x: dx, y: 0, z: 0.5 }), vertical(tcx + 0.05, at, 0.66, { x: dx, y: 0, z: -0.5 }), ballPath(at, tcx))!;
    const mid = swing(0), off = swing(0.04);
    expect(off.region).not.toMatch(/edge/);
    expect(lateralOffset(mid)).toBeLessThan(0.005); expect(lateralOffset(off)).toBeGreaterThan(0.03);
    const vm = respond(mid, { x: 0, y: 0, z: 30 }), vo = respond(off, { x: 0, y: 0, z: 30 });
    expect(vo.effectiveMass).toBeLessThan(vm.effectiveMass * 0.75);
    expect(Math.hypot(vo.velocity.x, vo.velocity.y, vo.velocity.z)).toBeLessThan(Math.hypot(vm.velocity.x, vm.velocity.y, vm.velocity.z) * 0.95);
  });
  it('closestOnBat is consistent with the blade box', () => {
    const frame = { grip: { x: 0, y: 1, z: 9 }, dir: { x: 0, y: -1, z: 0 }, face: { x: 0, y: 0, z: -1 } };
    const c = closestOnBat(frame, { x: 0, y: 1 - 0.66, z: 9 - 0.03 - 0.036 }, 1);
    expect(c.distance).toBeCloseTo(0.036, 6);
    expect(c.region).toBe('sweet-spot');
  });
});

describe('engine contact rules', () => {
  type G = CricketGame;
  const step = (g: G, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && (s.phase === 'bowling' || s.phase === 'flight')) { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };
  function contactPoint(seed: number) {
    const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
    const t = g.getSnapshot().contactTime; const s = step(g, t);
    return { t, ball: { ...s.ball } };
  }
  const live = (seed: number, extra: object = {}) => { const g = new CricketGame({ seed, difficulty: 'club', batControl: 'live', ...extra }); g.start(); return g; };
  const through = (p: P, k = 0) => ({ grip: { x: p.x + k * 1.2, y: p.y + 0.62, z: p.z - k * 1.5 }, tip: { x: p.x + k * 1.2, y: p.y - 0.24, z: p.z - k * 1.5 } });

  it('the shot label never decides the result in Natural mode (same bat path, different labels -> same ball)', () => {
    const { t, ball } = contactPoint(3);
    const run = (label: 'cover' | 'pull') => {
      const g = live(3); g.liveShot = label;
      for (let tt = t - 0.3; tt <= t + 0.15; tt += 1 / 30) { step(g, tt); const b = through(ball, (tt - t) * 6); g.batSample(b.grip, b.tip); }
      return g.getSnapshot().launchVelocity;
    };
    const a = run('cover'), b = run('pull');
    expect(a).toBeTruthy();
    expect(a).toEqual(b);
  });
  it('rejects a duplicate second contact on the same delivery', () => {
    const { t, ball } = contactPoint(3);
    const g = live(3);
    for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = through(ball); g.batSample(b.grip, b.tip); }
    const first = g.getSnapshot().liveContact;
    expect(first).toBeTruthy();
    for (let tt = t + 0.1; tt <= t + 0.5; tt += 1 / 30) { step(g, tt); const b = through(ball); g.batSample(b.grip, b.tip); }
    expect(g.getSnapshot().liveContact!.time).toBe(first!.time);
    expect(g.getSnapshot().events!.filter(e => e.type === 'bat')).toHaveLength(1);
  });
  it('rejects stale samples beyond the latency window (no contact from them)', () => {
    const { t, ball } = contactPoint(3);
    const g = live(3);
    for (let tt = t - 0.3; tt <= t + 0.2; tt += 1 / 30) { step(g, tt); const b = through(ball); g.batSample(b.grip, b.tip, 0.8); }
    expect(g.getSnapshot().liveContact).toBeNull();
  });
  it('late contact rewinds once without teleporting the displayed ball', () => {
    // A delivery reaching the batting point at bat height (seed 3 became a ball at the batter's toes when realism loop 3
    // moved the bowling line; the test is about the rewind, not that ball).
    let seed = 3; while (seed < 60) { const y = contactPoint(seed).ball.y; if (y > 0.3 && y < 1.0) break; seed++; }
    const { t, ball } = contactPoint(seed);
    const g = live(seed);
    let shownBefore: P | null = null;
    // Integer sample index (see liveBat.test.ts): sample 12 (t + 0.1) is the first late one, independent of rounding.
    for (let k = 0; k <= 15; k++) {
      const tt = t - 0.3 + k / 30;
      step(g, tt);
      const late = k >= 12;
      const b = late ? through(ball) : through(ball, 0); // samples at the ball only arrive late
      if (late && !shownBefore) shownBefore = g.getSnapshot().ball;
      // Moves onto the ball line over the 3 frames before it (~7 m/s): physical, not a teleport (impossible-acceleration check).
      const off = late ? 0 : -0.7 * Math.min(1, (12 - k) / 3);
      g.batSample({ ...b.grip, x: b.grip.x + off }, { ...b.tip, x: b.tip.x + off }, 0.12);
      if (late && g.getSnapshot().liveContact) {
        const after = g.getSnapshot().ball;
        // Same frame: the displayed ball has not jumped (correction is blended).
        expect(Math.hypot(after.x - shownBefore!.x, after.y - shownBefore!.y, after.z - shownBefore!.z)).toBeLessThan(0.6);
        break;
      }
    }
    expect(g.getSnapshot().liveContact).toBeTruthy();
    expect(g.getSnapshot().events!.filter(e => e.type === 'correction').length).toBeLessThanOrEqual(1);
  });
  it('a missed delivery still resolves (leave / beaten)', () => {
    const { t, ball } = contactPoint(4);
    const g = live(4);
    for (let tt = t - 0.3; tt <= t + 0.2; tt += 1 / 30) { step(g, tt); const b = through({ ...ball, x: ball.x - 0.7 }); g.batSample(b.grip, b.tip); }
    for (let i = 0; i < 2000 && g.getSnapshot().phase !== 'result' && g.getSnapshot().phase !== 'ready'; i++) g.update(1 / 60);
    expect(g.getSnapshot().liveContact).toBeNull();
    expect(g.getSnapshot().history).toHaveLength(1);
  });
});
