import { describe, expect, it } from 'vitest';
import { CricketGame, type GameSnapshot } from '../packages/cricket';
import { batToWorld, type BatPose, type Vec3 } from '../packages/bat-tracking';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import { SHOT_PATHS, shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic';
import { renderPerson, sequence, type PersonSpec } from '../packages/body-tracking/synthetic3d';
import { GestureRecognizer } from '../packages/gestures';

// Motion V3 batting regression. Synthetic replay only: proves the composition and code paths, NOT real-human accuracy.
type Hand = 'left' | 'right';
const v = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

// ---- Stationary regression: V3 ('balanced') must not change V2 ('off') bat output when the player does not move ----
function worldBats(frames: ReturnType<typeof shotFrames>, hand: Hand, body: 'off' | 'balanced') {
  const tr = new FreeTracker({ hand, movement: 'compact', control: 'natural', body });
  return frames.map(f => {
    const o = tr.push(f);
    return { w: o.pose ? batToWorld(o.pose, { hand, mode: 'natural', movement: 'compact', neutral: tr.calibration.neutral }) : null, event: o.event?.shot ?? null };
  });
}

describe('Motion V3 batting regression (synthetic replay, NOT real-human accuracy)', () => {
  it('stationary player: every shot, both hands -> V3 bat path equals V2 within 1 cm and the same swing labels', () => {
    let worst = 0;
    for (const hand of ['right', 'left'] as Hand[]) {
      const spec: BodySpec = { cx: 0.5, cy: 0.35, torso: 0.24, yawDeg: 70, hand, noise: 0.003, seed: 5 };
      for (const shot of Object.keys(SHOT_PATHS) as (keyof typeof SHOT_PATHS)[]) {
        const frames = shotFrames(shot, spec);
        const a = worldBats(frames, hand, 'off'), b = worldBats(frames, hand, 'balanced');
        expect(b.map(x => x.event), `${hand} ${shot}`).toEqual(a.map(x => x.event));
        a.forEach((x, i) => {
          if (!x.w || !b[i].w) { expect(!!b[i].w).toBe(!!x.w); return; }
          worst = Math.max(worst, Math.hypot(x.w.grip.x - b[i].w!.grip.x, x.w.grip.y - b[i].w!.grip.y, x.w.grip.z - b[i].w!.grip.z), Math.hypot(x.w.tip.x - b[i].w!.tip.x, x.w.tip.y - b[i].w!.tip.y, x.w.tip.z - b[i].w!.tip.z));
        });
      }
    }
    expect(worst).toBeLessThan(0.01);
  });

  // ---- Composition: the root is applied exactly once, in world axes, for both hands ----
  const pose = (extra: Partial<BatPose> = {}): BatPose => ({ timestamp: 1, grip: v(0, -1, 0.5), dir: v(0, -1, 0), confidence: 1, trusted: true, imageGrip: v(), imageTip: v(), yawDeg: 0, tipSpeed: 0, handsSeen: 2, ...extra });

  it('root translation is applied exactly once (no duplicate translation) and the bat keeps its orientation', () => {
    for (const hand of ['right', 'left'] as Hand[]) {
      const o = { hand, mode: 'natural' as const, movement: 'full' as const, neutral: v(0, -1, 0.5) };
      const p = pose({ dir: v(0.3, -0.6, 0.4) }); // a bat well clear of the turf (no ground tilt)
      const a = batToWorld(p, o), r = v(-0.3, -0.1, -0.4), b = batToWorld({ ...p, root: r }, o);
      for (const k of ['x', 'y', 'z'] as const) {
        expect(b.grip[k] - a.grip[k]).toBeCloseTo(r[k], 9); expect(b.tip[k] - a.tip[k]).toBeCloseTo(r[k], 9);
        expect(b.dir[k]).toBeCloseTo(a.dir[k], 12); // no duplicate rotation
      }
    }
  });

  it('the reach clamp applies to the arms only: it cannot cancel a step', () => {
    const o = { hand: 'right' as Hand, mode: 'easy' as const, movement: 'compact' as const, neutral: v(0, -1, 0.5) };
    const far = pose({ grip: v(3, -1, 0.5) }); // hands far beyond the reach envelope
    expect(batToWorld({ ...far, root: v(0.5, 0, 0) }, o).grip.x - batToWorld(far, o).grip.x).toBeCloseTo(0.5, 9);
  });

  it('a non-finite root is ignored (no NaN bat)', () => {
    const w = batToWorld(pose({ root: v(NaN, Infinity, 0.2) }), { hand: 'right', mode: 'natural', movement: 'full', neutral: v(0, -1, 0.5) });
    expect([w.grip.x, w.grip.y, w.grip.z, w.tip.x, w.tip.y, w.tip.z].every(Number.isFinite)).toBe(true);
  });

  // ---- Moving player (3D synthetic person): grip consistency and world-space movement ----
  const PERSON: PersonSpec = { x: 0, z: 2.6, yawDeg: -90, wristL: v(0.05, -0.45, 0.25), wristR: v(-0.05, -0.5, 0.3) };
  function moveGrip(to: Partial<PersonSpec>, hand: Hand = 'right', frozen = false) {
    const a = hand === 'left' ? { ...PERSON, yawDeg: 90 } : PERSON, b = { ...a, ...to };
    const frames = sequence([{ t: 0, spec: a }, { t: 900, spec: a }, { t: 1700, spec: b }, { t: 2600, spec: b }], 30, {}, { noise: 0.0015 });
    const tr = new FreeTracker({ hand, movement: 'full', control: 'natural', body: 'balanced' });
    let first: ReturnType<typeof batToWorld> | null = null, last: ReturnType<typeof batToWorld> | null = null;
    frames.forEach((f, i) => { tr.frozen = frozen && i > 30; const o = tr.push(f); if (o.pose) { const w = batToWorld(o.pose, { hand, mode: 'natural', movement: 'full', neutral: tr.calibration.neutral }); if (i === 27) first = w; last = w; } });
    return { dx: last!.grip.x - first!.grip.x, dy: last!.grip.y - first!.grip.y, dz: last!.grip.z - first!.grip.z, tip: last!.tip.y - first!.tip.y };
  }

  it('stepping toward the bowler / back / sideways moves the bat by the step (both hands, world axes)', () => {
    for (const hand of ['right', 'left'] as Hand[]) {
      const f = moveGrip({ z: 2.1 }, hand); expect(f.dz).toBeLessThan(-0.4); expect(Math.abs(f.dy)).toBeLessThan(0.04); expect(Math.abs(f.dx)).toBeLessThan(0.03);
      const s = moveGrip({ x: 0.4 }, hand); expect(s.dx).toBeLessThan(-0.33); expect(Math.abs(s.dz)).toBeLessThan(0.03);
    }
    expect(moveGrip({ z: 3.0 }).dz).toBeGreaterThan(0.3);
  });

  it('crouching lowers the bat with the shoulders; torso rotation in place does not translate it', () => {
    const c = moveGrip({ crouch: 0.25 }); expect(c.dy).toBeLessThan(-0.18); expect(Math.abs(c.dz)).toBeLessThan(0.04);
    const r = moveGrip({ yawDeg: -60 }); expect(Math.hypot(r.dx, r.dz)).toBeLessThan(0.05);
  });

  it('grip consistency: a step during a live (frozen) delivery does not inflate the body-relative grip', () => {
    const f = moveGrip({ z: 2.1 }, 'right', true);
    expect(f.dz).toBeLessThan(-0.4);
    expect(Math.abs(f.dx)).toBeLessThan(0.03); // was 0.07 m before the frozen-scale correction
    expect(Math.abs(f.dy)).toBeLessThan(0.07); // was 0.13 m; residual is camera tilt (horizon not learned while frozen)
  });

  it('rejects a coherent camera shift as swing intent while retaining the bat pose and timestamp', () => {
    const tracker = new FreeTracker({ hand: 'right', movement: 'full', control: 'natural', body: 'balanced' });
    let guarded = 0;
    const labels = [];
    for (let i = 0; i < 102; i++) {
      const timestamp = 1000 + i * 1000 / 30;
      const progress = Math.max(0, Math.min(1, (i - 45) / 9));
      const frame = renderPerson(timestamp, PERSON);
      for (let j = 0; j < frame.landmarks.length; j += 4) {
        frame.landmarks[j] += 0.13 * progress;
        frame.landmarks[j + 1] -= 0.025 * progress;
      }
      // A camera move can perturb the inferred hand depth while image-plane articulation stays constant.
      for (const id of [15, 16, 17, 18, 19, 20]) {
        const pulse = i >= 46 && i < 59 ? Math.sin((i - 46) * Math.PI / 13) : 0;
        frame.landmarks[id * 4 + 2] -= 0.5 * pulse;
      }
      const result = tracker.push(frame);
      if (result.full?.repositioning) {
        guarded++;
        expect(result.pose?.timestamp).toBe(timestamp);
        expect(result.pose?.trusted).toBe(true);
      }
      if (result.event) labels.push(result.event.shot);
    }
    expect(guarded).toBeGreaterThan(3);
    expect(labels).toEqual([]);
  });

  // ---- Engine contact with root movement ----
  const stepTo = (g: CricketGame, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };
  /** A point on the real (unstruck) ball path at bat height (0.3..0.9 m) in the batting zone (z 8.0..9.4), and its time. */
  function ballAtContact(seed: number): { t: number; ball: Vec3 } | null {
    const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
    let s = stepTo(g, g.getSnapshot().contactTime - 0.15);
    for (let i = 0; i < 400 && s.phase === 'bowling'; i++) {
      if (s.ball.z > 8.0 && s.ball.z < 9.4 && s.ball.y > 0.3 && s.ball.y < 0.9) return { t: s.time, ball: { ...s.ball } };
      g.update(1 / 240); s = g.getSnapshot();
    }
    return null;
  }
  /** First seed from `from` whose delivery passes the batter at bat height. */
  const SEED = (() => { for (let seed = 1; seed < 60; seed++) if (ballAtContact(seed)) return seed; throw new Error('no suitable delivery'); })();
  const finish = (g: CricketGame) => { for (let i = 0; i < 600 && g.getSnapshot().phase !== 'result'; i++) g.update(1 / 60); return g.getSnapshot(); };
  /** Play one delivery with a vertical bat whose only movement comes from the root offset over time. */
  function playWithRoot(seed: number, rootAt: (k: number) => Vec3, trusted = true): GameSnapshot {
    const { t, ball } = ballAtContact(seed)!;
    const o = { hand: 'right' as Hand, mode: 'natural' as const, movement: 'full' as const, neutral: v(0, -1, 0.5) };
    const base = batToWorld(pose(), o);
    // Root that puts the vertical bat through the ball's contact point, plus the scenario's offset.
    const onLine = v(ball.x - base.grip.x, 0, ball.z - base.grip.z);
    const g = new CricketGame({ seed, difficulty: 'club', batControl: 'live' }); g.start();
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const tt = t - 0.3 + i * (0.42 / n); stepTo(g, tt);
      const r = rootAt(i / n);
      const w = batToWorld(pose({ root: v(onLine.x + r.x, r.y, onLine.z + r.z), trusted }), o);
      g.batSample(w.grip, w.tip, 0, trusted);
    }
    return finish(g);
  }

  it('root movement produces the intended contact change: in line -> contact, 45 cm aside -> miss', () => {
    expect(playWithRoot(SEED, () => v()).liveContact).toBeTruthy();
    expect(playWithRoot(SEED, () => v(0.45, 0, 0)).liveContact).toBeNull();
  });

  it('contact while moving sideways into the line, forward to meet the ball, and back toward the stumps', () => {
    expect(playWithRoot(SEED, k => v(0.45 * (1 - Math.min(1, k * 1.6)), 0, 0)).liveContact).toBeTruthy();
    expect(playWithRoot(SEED, k => v(0, 0, -0.25 + 0.25 * Math.min(1, k * 1.6))).liveContact).toBeTruthy();
    expect(playWithRoot(SEED, k => v(0, 0, 0.2 - 0.2 * Math.min(1, k * 1.6))).liveContact).toBeTruthy();
  });

  it('contact while crouching (root lowers the bat) still meets the ball', () => {
    expect(playWithRoot(SEED, k => v(0, -0.15 * k, 0)).liveContact).toBeTruthy();
  });

  it('low-confidence samples cannot create contact even when the root puts the bat in line', () => {
    expect(playWithRoot(SEED, () => v(), false).liveContact).toBeNull();
  });

  // ---- Gesture conflicts ----
  it('natural footwork (stepping, crouching, turning with hands on the bat) is not a stop or inspect command', () => {
    for (const to of [{ z: 2.1 }, { x: 0.35 }, { crouch: 0.2 }, { yawDeg: -60 }] as Partial<PersonSpec>[]) {
      const frames = sequence([{ t: 0, spec: PERSON }, { t: 600, spec: PERSON }, { t: 1300, spec: { ...PERSON, ...to } }, { t: 2600, spec: { ...PERSON, ...to } }], 30);
      const g = new GestureRecognizer({ handedness: 'right' });
      const cmds = frames.map(f => g.update(f, 'pre-delivery')).filter(Boolean);
      expect(cmds, JSON.stringify(to)).toEqual([]);
    }
  });

  // ---- Identity gate must not drop frames when the hips flicker at the frame edge (Compact framing) ----
  it('hips flickering in and out of view do not cost bat frames (body on vs off)', () => {
    const frames = sequence([{ t: 0, spec: PERSON }, { t: 600, spec: PERSON }, { t: 1300, spec: { ...PERSON, x: 0.2 } }, { t: 2600, spec: { ...PERSON, x: 0.2 } }], 30, {}, { noise: 0.002 })
      .map((f, i) => { if (i % 3 !== 0) return f; const l = new Float32Array(f.landmarks); l[23 * 4 + 3] = 0.1; l[24 * 4 + 3] = 0.1; return { ...f, landmarks: l }; });
    const count = (body: 'off' | 'balanced') => { const tr = new FreeTracker({ hand: 'right', movement: 'compact', control: 'natural', body }); return frames.filter(f => tr.push(f).pose).length; };
    expect(count('balanced')).toBe(count('off'));
  });

  // ---- Crease rules from the tracked body (engine.batSample body argument) ----
  function stumpingRun(ground: number) {
    for (let seed = 1; seed < 40; seed++) {
      const g = new CricketGame({ seed, difficulty: 'club', bowler: 'offspin', batControl: 'live' }); g.start();
      let s = g.getSnapshot();
      for (let i = 0; i < 2400 && s.phase !== 'result'; i++) {
        g.update(1 / 120); s = g.getSnapshot();
        // Bat well away from the line (a clean miss); the body is set at the given crease position.
        if (i % 4 === 0) g.batSample({ x: -1.6, y: 1.0, z: 9.3 }, { x: -1.6, y: 0.2, z: 9.3 }, 0, true, { x: -0.65, z: ground - 0.12, ground });
      }
      const r = s.lastResult;
      // Need a delivery that beats the bat AND the stumps (no bowled / LBW / byes): try another seed otherwise.
      if (!r || r.dismissal === 'bowled' || r.dismissal === 'lbw' || (!r.wicket && r.outcome !== 'dot')) continue;
      if (r) return { stumped: r.dismissal === 'stumped', ground: s.runners?.[0].ground, dismissal: r.dismissal };
    }
    return null;
  }
  it('stepping out of the crease (tracked body) allows a stumping; staying in ground does not', () => {
    const out = stumpingRun(8.2), inn = stumpingRun(9.8);
    expect(inn?.stumped, JSON.stringify(inn)).toBe(false);
    expect(out?.stumped, JSON.stringify(out)).toBe(true);
  });

  it('turning only the head is not a field-inspection (or any) gesture', () => {
    const face = { ...PERSON, yawDeg: 0 };
    for (const headYawDeg of [60, -60]) {
      const frames = sequence([{ t: 0, spec: face }, { t: 600, spec: face }, { t: 1100, spec: { ...face, headYawDeg } }, { t: 2600, spec: { ...face, headYawDeg } }], 30);
      const g = new GestureRecognizer({ handedness: 'right' });
      expect(frames.map(f => g.update(f, 'pre-delivery')).filter(Boolean)).toEqual([]);
    }
  });
});

