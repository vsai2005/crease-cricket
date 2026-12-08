import { describe, expect, it } from 'vitest';
import { BodyTracker, LIMITS, toWorld, wrapDeg, type BodyState } from '../packages/body-tracking';
import { renderPerson, sequence, type PersonSpec } from '../packages/body-tracking/synthetic3d';

// Synthetic 3D person through a pinhole camera: geometry and code paths only, NOT real-human accuracy.
const BASE: PersonSpec = { x: 0, z: 2.6, yawDeg: -90 };

function track(to: Partial<PersonSpec>, o: { from?: Partial<PersonSpec>; noise?: number; hidden?: number[] } = {}) {
  const a = { ...BASE, ...o.from }, b = { ...a, ...to };
  const frames = sequence([{ t: 0, spec: a }, { t: 700, spec: a }, { t: 1400, spec: b }, { t: 2400, spec: b }], 30, {}, { noise: o.noise ?? 0.001, hidden: o.hidden });
  const bt = new BodyTracker();
  const states: BodyState[] = frames.map(f => bt.update(f));
  return { s: states[states.length - 1], states, bt };
}
const finite = (v: unknown): boolean => typeof v === 'number' ? Number.isFinite(v) : v && typeof v === 'object' ? Object.values(v).every(finite) : true;

describe('Motion V3 orientation + retargeting data (synthetic, NOT real-human accuracy)', () => {
  it('hips / shoulders yaw: side-on batter reads about -90, facing the camera about 0', () => {
    expect(track({}).s.orientation!.hipsYaw).toBeCloseTo(-90, -1);
    expect(Math.abs(track({ yawDeg: 0 }).s.orientation!.hipsYaw)).toBeLessThan(8);
  });

  it('spine twist (shoulders vs hips) is measured and limited to +/-60', () => {
    const o = track({ twistDeg: 35 }).s.orientation!;
    expect(o.twist).toBeGreaterThan(25); expect(o.twist).toBeLessThan(45);
    expect(Math.abs(track({ twistDeg: 85 }).s.orientation!.twist)).toBeLessThanOrEqual(LIMITS.twist);
  });

  it('torso bending forward / sideways is split along the hips direction', () => {
    const f = track({ leanFwdDeg: 30 }).s.orientation!;
    expect(f.leanFwd).toBeGreaterThan(22); expect(Math.abs(f.leanSide)).toBeLessThan(8);
    const sd = track({ leanSideDeg: 20 }, { from: { yawDeg: 0 } }).s.orientation!;
    expect(sd.leanSide).toBeGreaterThan(12); expect(Math.abs(sd.leanFwd)).toBeLessThan(10);
  });

  it('head rotation is measured relative to the shoulders and does not turn the body', () => {
    const s = track({ headYawDeg: 40 }, { from: { yawDeg: 0 } }).s.orientation!;
    expect(s.head.yaw).toBeGreaterThan(28); expect(s.head.yaw).toBeLessThan(52);
    expect(Math.abs(s.shouldersYaw)).toBeLessThan(8);
    expect(Math.abs(s.hipsYaw)).toBeLessThan(8);
  });

  it('head tilt (roll) and nod (pitch) are measured against the learned neutral', () => {
    const roll = track({ headRollDeg: 20 }, { from: { yawDeg: 0 } }).s.orientation!.head.roll;
    expect(roll).toBeGreaterThan(12); expect(roll).toBeLessThan(28);
    const pitch = track({ headPitchDeg: 25 }, { from: { yawDeg: 0 } }).s.orientation!.head.pitch;
    expect(pitch).toBeGreaterThan(12);
  });

  it('joint limits: extreme head turns are clamped (no 180 degree neck)', () => {
    const h = track({ headYawDeg: 130 }, { from: { yawDeg: 0 } }).s.orientation!.head;
    expect(Math.abs(h.yaw)).toBeLessThanOrEqual(LIMITS.headYaw);
  });

  it('hidden head (face occluded): head holds its last value, then eases back to neutral when lost', () => {
    const bt = new BodyTracker();
    sequence([{ t: 0, spec: { ...BASE, yawDeg: 0, headYawDeg: 30 } }, { t: 1200, spec: { ...BASE, yawDeg: 0, headYawDeg: 30 } }], 30).forEach(f => bt.update(f));
    const before = bt.last!.orientation!.head.yaw;
    const st: string[] = [];
    for (let i = 1; i < 60; i++) { const s = bt.update(renderPerson(1200 + i * 33, { ...BASE, yawDeg: 0, headYawDeg: 30 }, {}, { hidden: [0, 2, 5, 7, 8] })); st.push(s.orientation!.head.state); if (i < 7) expect(s.orientation!.head.yaw).toBeCloseTo(before, 6); }
    expect(st).toContain('estimated'); expect(st.at(-1)).toBe('lost');
    expect(Math.abs(bt.last!.orientation!.head.yaw)).toBeLessThan(Math.abs(before));
  });

  it('wrists are reported relative to the shoulders (free-hand gestures) and hidden wrists are held, then lost', () => {
    const up = track({ wristR: { x: -0.25, y: 0.45, z: 0.05 } }, { from: { yawDeg: 0 } }).s;
    expect(up.wrists[1]!.y).toBeGreaterThan(0.3);
    const bt = new BodyTracker();
    sequence([{ t: 0, spec: BASE }, { t: 800, spec: BASE }], 30).forEach(f => bt.update(f));
    for (let i = 1; i < 40; i++) bt.update(renderPerson(800 + i * 33, BASE, {}, { hidden: [16] }));
    expect(bt.last!.wristStates[1]).toBe('lost');
  });

  it('a rear foot holds its stance and fades out as occlusion persists', () => {
    const tracker = new BodyTracker();
    const cam = { tiltDeg: 12, height: 1.35 };
    const worlds = Array.from({ length: 64 }, (_, i) => toWorld(tracker.update(renderPerson(
      i * 40, BASE, cam, { hidden: i >= 26 && i < 56 ? [28, 30, 32] : [] },
    ))));
    const before = worlds[25]!;
    const brieflyHidden = worlds[30]!;
    expect(brieflyHidden.feet[1]).toEqual(before.feet[1]);
    expect(brieflyHidden.footHeading?.[1]).toBe(before.footHeading?.[1]);
    expect(brieflyHidden.planted[1]).toBe(true);
    expect(brieflyHidden.feet[1]?.y).toBe(0);
    expect(worlds[44]!.footInfluence?.[1]).toBeLessThan(0.6);
    expect(worlds[55]!.feet[1]).toBeNull();
    expect(worlds[55]!.planted[1]).toBe(false);
    expect(worlds[56]!.footInfluence?.[1]).toBe(0);
    expect(worlds.at(-1)!.footInfluence?.[1]).toBe(1);
    expect(worlds.at(-1)!.feet[1]).toEqual(before.feet[1]);
  });

  it('wrapDeg keeps angles continuous across +/-180', () => {
    expect(wrapDeg(190)).toBe(-170); expect(wrapDeg(-190)).toBe(170); expect(wrapDeg(540)).toBe(180);
  });

  it('world mapping: one consistent frame for root, bat and feet; clamped to the play space; all finite', () => {
    const { s } = track({ x: 0.4, z: 2.2, crouch: 0.2 });
    const w = toWorld(s)!;
    expect(w.root.x).toBeLessThan(-0.3); // camera right -> world -x
    expect(w.root.z).toBeLessThan(-0.3); // toward the camera (bowler) -> world -z
    expect(w.drop).toBeGreaterThan(0.15);
    expect(Math.abs(w.bat.x - w.root.x)).toBeLessThan(0.1); // shoulders move with the root (no duplicate translation)
    expect(finite(w)).toBe(true);
    const far = toWorld(track({ z: 0.9 }).s)!; // 1.7 m toward the camera: clamped
    expect(far.root.z).toBeGreaterThanOrEqual(-1.3);
  });

  it('every generated value stays finite across steps, crouches, leans, head turns and occlusion', () => {
    for (const [to, o] of [[{ z: 2.0, x: 0.3 }, {}], [{ crouch: 0.4, leanFwdDeg: 50 }, {}], [{ headYawDeg: 70, headRollDeg: 30 }, { hidden: [7] }], [{ yawDeg: 90 }, { hidden: [23, 27, 28] }]] as [Partial<PersonSpec>, { hidden?: number[] }][]) {
      for (const s of track(to, o).states) { expect(finite(s)).toBe(true); expect(finite(toWorld(s))).toBe(true); }
    }
  });

  it('is deterministic: the same frames give the same body states', () => {
    const a = track({ x: 0.2, leanFwdDeg: 20 }).states.map(s => ({ ...s, processMs: 0 }));
    const b = track({ x: 0.2, leanFwdDeg: 20 }).states.map(s => ({ ...s, processMs: 0 }));
    expect(a).toEqual(b);
  });
});
