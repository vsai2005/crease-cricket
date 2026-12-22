import { describe, expect, it } from 'vitest';
import { RootEstimator, type RootSample } from '../packages/body-tracking/root';
import { FootTracker } from '../packages/body-tracking/feet';
import { renderPerson, sequence, type CameraSpec, type PersonSpec } from '../packages/body-tracking/synthetic3d';
import { unmirror } from '../packages/bat-tracking/pipeline';

// Synthetic 3D person through a pinhole camera: checks geometry and code paths only, NOT real-camera accuracy.
const BASE: PersonSpec = { x: 0, z: 2.6, yawDeg: -90 };

function run(to: Partial<PersonSpec>, o: { cam?: CameraSpec; noise?: number; from?: Partial<PersonSpec>; mirrored?: boolean; hidden?: number[] } = {}) {
  const a = { ...BASE, ...o.from }, b = { ...a, ...to };
  const frames = sequence([{ t: 0, spec: a }, { t: 700, spec: a }, { t: 1500, spec: b }, { t: 2500, spec: b }], 30, o.cam, { noise: o.noise ?? 0.0015, hidden: o.hidden });
  const root = new RootEstimator(), feet = new FootTracker();
  const out: RootSample[] = [];
  for (const raw of frames) {
    const f = o.mirrored ? unmirror(raw) : raw;
    const s = root.update(f, feet.planted);
    feet.update(f, root);
    if (s) out.push(s);
  }
  return { last: out[out.length - 1], all: out };
}

describe('Motion V3 root position (synthetic pinhole, NOT real-camera accuracy)', () => {
  it('stays at the origin when the player stands still (noise inside the deadband)', () => {
    const { all } = run({});
    for (const s of all) { expect(Math.abs(s.pelvis.x)).toBeLessThan(0.01); expect(Math.abs(s.pelvis.z)).toBeLessThan(0.02); }
  });

  it('forward and backward steps move the root toward / away from the camera by about the step (level camera)', () => {
    const level = { cam: { tiltDeg: 0 } };
    expect(run({ z: 2.1 }, level).last.pelvis.z).toBeCloseTo(-0.5, 1);
    expect(run({ z: 3.1 }, level).last.pelvis.z).toBeCloseTo(0.5, 1);
    expect(Math.abs(run({ z: 2.1 }, level).last.pelvis.x)).toBeLessThan(0.02);
  });

  it.each([
    { tiltDeg: -6, height: 0.7, aspect: 4 / 3 },
    { tiltDeg: 6, height: 1.1, aspect: 4 / 3 },
    { tiltDeg: 12, height: 1.35, aspect: 4 / 3 },
    { tiltDeg: 22, height: 1.35, aspect: 9 / 16 },
  ])('estimates level depth for a pitched camera at $tiltDeg degrees', cam => {
    const fwd = run({ z: 2.1 }, { cam }).last;
    const back = run({ z: 3.1 }, { cam }).last;
    expect(fwd.horizon).not.toBeNull();
    expect(Math.abs(fwd.pelvis.z + 0.5)).toBeLessThan(0.035);
    expect(Math.abs(back.pelvis.z - 0.5)).toBeLessThan(0.035);
    expect(Math.abs(fwd.pelvis.y)).toBeLessThan(0.025);
  });

  it.each([-0.1, 0.1])('follows a %s m depth step combined with lateral travel at a low pose rate', dz => {
    const goal = { ...BASE, x: 0.23, z: BASE.z + dz };
    const frames = sequence([
      { t: 0, spec: BASE }, { t: 1400, spec: BASE }, { t: 1900, spec: goal },
      { t: 3450, spec: goal }, { t: 3900, spec: BASE }, { t: 5600, spec: BASE },
    ], 10, { tiltDeg: 12, height: 1.35 }, { noise: 0.002 });
    const root = new RootEstimator();
    const rows = frames.flatMap(frame => { const r = root.update(frame); return r ? [r] : []; });
    const hold = rows.find(r => r.t >= 2750)!;
    expect(Math.abs(hold.pelvis.z - dz)).toBeLessThan(0.025);
    expect(Math.abs(hold.pelvis.x - goal.x)).toBeLessThan(0.025);
    expect(rows.find(r => r.pelvis.z * Math.sign(dz) > 0.045)!.t - 1400).toBeLessThan(1000);
    expect(Math.abs(rows.at(-1)!.pelvis.z)).toBeLessThan(0.035);
  });

  it('left / right steps move the root laterally (camera right = +x), without depth change', () => {
    const l = run({ x: 0.4 }).last, r = run({ x: -0.4 }).last;
    expect(l.pelvis.x).toBeGreaterThan(0.34); expect(l.pelvis.x).toBeLessThan(0.43);
    expect(r.pelvis.x).toBeLessThan(-0.34);
    expect(Math.abs(l.pelvis.z)).toBeLessThan(0.04);
  });

  it('diagonal steps move both axes', () => {
    const d = run({ x: -0.3, z: 2.2 }).last;
    expect(d.pelvis.x).toBeLessThan(-0.24); expect(d.pelvis.z).toBeLessThan(-0.3);
  });

  it('crouching lowers the pelvis and does NOT read as movement toward the camera', () => {
    const c = run({ crouch: 0.25 }).last;
    expect(c.pelvis.y).toBeLessThan(-0.2);
    expect(Math.abs(c.pelvis.z)).toBeLessThan(0.05);
    expect(Math.abs(c.pelvis.x)).toBeLessThan(0.02);
    // Stand -> crouch -> stand returns to the reference height.
    const frames = sequence([{ t: 0, spec: BASE }, { t: 700, spec: BASE }, { t: 1300, spec: { ...BASE, crouch: 0.25 } }, { t: 1900, spec: BASE }, { t: 2600, spec: BASE }], 30, {}, { noise: 0.0015 });
    const root = new RootEstimator(); frames.forEach(f => root.update(f));
    expect(Math.abs(root.last!.pelvis.y)).toBeLessThan(0.03);
  });

  it('body rotation alone (side-on -> facing the camera) creates no translation', () => {
    const r = run({ yawDeg: 0 }).last;
    expect(Math.hypot(r.pelvis.x, r.pelvis.z)).toBeLessThan(0.03);
  });

  it('leaning toward the camera moves the shoulders, not the root (perspective-corrected torso)', () => {
    const r = run({ leanFwdDeg: 30 }, { from: { yawDeg: 0 } }).last;
    expect(Math.abs(r.pelvis.z)).toBeLessThan(0.04);
    // True shoulder shift is -0.25 m; MediaPipe's relative z is down-weighted (DEPTH_TRUST 0.6, as in V2) because it
    // is noisy on real inference, so about 60 % of it is expected.
    expect(r.shoulders.z).toBeLessThan(-0.1);
  });

  it('camera distance changes are perspective-compensated: lateral metres do not depend on distance', () => {
    const near = run({ x: 0.3 }, { from: { z: 2.0 } }).last.pelvis.x, far = run({ x: 0.3 }, { from: { z: 3.4 } }).last.pelvis.x;
    expect(Math.abs(near - far)).toBeLessThan(0.03);
  });

  it('different body heights / proportions keep the movement direction; the metric scale follows the assumed torso', () => {
    for (const p of [{ height: 1.5 }, { height: 1.95 }, { legScale: 1.15, armScale: 0.9 }]) {
      const s = run({ z: 2.1 }, { from: p }).last;
      expect(s.pelvis.z).toBeLessThan(-0.35); expect(s.pelvis.z).toBeGreaterThan(-0.7);
    }
  });

  it('a different camera field of view scales the estimate but keeps its direction (documented limitation)', () => {
    const s = run({ z: 2.1 }, { cam: { vfovDeg: 62 } }).last;
    expect(s.pelvis.z).toBeLessThan(-0.4); expect(s.pelvis.z).toBeGreaterThan(-0.75);
  });

  it('mirrored camera input (after unmirror) gives the same root as the raw camera', () => {
    const raw = run({ x: 0.4 }).last.pelvis.x, mir = run({ x: 0.4 }, { cam: { mirrored: true }, mirrored: true }).last.pelvis.x;
    expect(mir).toBeCloseTo(raw, 3);
  });

  it('partial visibility: hidden hips hold the last root (estimated -> lost), never jump', () => {
    const root = new RootEstimator();
    const ok = sequence([{ t: 0, spec: BASE }, { t: 800, spec: BASE }], 30);
    ok.forEach(f => root.update(f));
    const before = root.last!.pelvis;
    const states: string[] = [];
    for (let i = 1; i <= 40; i++) {
      const s = root.update(renderPerson(800 + i * 33, { ...BASE, x: 0.8 }, {}, { hidden: [23, 24] }));
      states.push(s!.state);
      expect(Math.hypot(s!.pelvis.x - before.x, s!.pelvis.z - before.z)).toBeLessThan(1e-9);
    }
    expect(states).toContain('estimated'); expect(states).toContain('unavailable'); expect(states.at(-1)).toBe('lost');
  });

  it('tracking jitter: heavy landmark noise moves the root only a little (deadband + filter)', () => {
    const { all } = run({}, { noise: 0.006 });
    const xs = all.slice(10).map(s => s.pelvis.x), zs = all.slice(10).map(s => s.pelvis.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.06);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.15);
  });

  it('an unreliable sample cannot teleport the root: slew limit bounds the per-frame change', () => {
    const root = new RootEstimator();
    sequence([{ t: 0, spec: BASE }, { t: 800, spec: BASE }], 30).forEach(f => root.update(f));
    const a = root.last!.pelvis;
    const b = root.update(renderPerson(833, { ...BASE, x: 1.5, z: 1.6 }))!.pelvis; // a 1.8 m "jump" in one frame
    expect(Math.abs(b.x - a.x)).toBeLessThan(0.15); expect(Math.abs(b.z - a.z)).toBeLessThan(0.15);
  });

  it('recovers smoothly after a gap: no jump larger than the slew limit when the hips return', () => {
    const root = new RootEstimator();
    sequence([{ t: 0, spec: BASE }, { t: 800, spec: BASE }], 30).forEach(f => root.update(f));
    for (let i = 1; i <= 10; i++) root.update(renderPerson(800 + i * 33, BASE, {}, { hidden: [23, 24] }));
    let prev = root.last!.pelvis;
    for (let i = 11; i <= 50; i++) {
      const s = root.update(renderPerson(800 + i * 33, { ...BASE, x: 0.3 }))!;
      expect(Math.abs(s.pelvis.x - prev.x)).toBeLessThan(0.16); prev = s.pelvis; // <= 3 m/s x 50 ms
    }
    expect(prev.x).toBeGreaterThan(0.25);
  });

  it('warns near the edge of the camera view', () => {
    expect(run({}).last.nearEdge).toBe(false);
    const edge = run({ x: 1.45 }).last;
    expect(edge.nearEdge).toBe(true); expect(edge.edge).toBe('right');
  });
});

it('warns as fingertips approach either side of a portrait frame',()=>{
  const root=new RootEstimator(), feet=new FootTracker();
  for(let i=0;i<36;i++){
    const f=renderPerson(1000+i*33,{...BASE,yawDeg:0},{aspect:9/16});
    for (const id of [15,16,17,18,19,20]){
      f.landmarks[id*4]=id===19 && i>=34 ? (i===34?.09:.91) : .5;
      f.landmarks[id*4+3]=1;
    }
    const result=root.update(f,feet.planted);
    feet.update(f,root);
    if(i>=33) expect(result?.edge).toBe(i===33?null:i===34?'left':'right');
  }
});
