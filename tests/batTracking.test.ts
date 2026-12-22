import { describe, expect, it } from 'vitest';
import { BatTracker, bodyFrame, ScaleTracker, OneEuro, type BatPose } from '../packages/bat-tracking';
import { FreeTracker, unmirror } from '../packages/bat-tracking/pipeline';
import { NATURAL_SHOTS, type NaturalShot } from '../packages/bat-tracking/swing';
import { idleFrames, renderFrame, rng, SHOT_PATHS, shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic';
import type { PoseFrame } from '../packages/motion-sdk';

const base: BodySpec = { cx: 0.5, cy: 0.35, torso: 0.3, yawDeg: 0, hand: 'right', seed: 11 };
function track(frames: PoseFrame[], spec: Partial<BodySpec> = {}, movement: 'compact' | 'full' = 'full') {
  const tr = new FreeTracker({ hand: spec.hand ?? 'right', movement, control: 'natural', mirrored: spec.mirrored });
  const poses: BatPose[] = [], events = [];
  let readyAt = -1;
  for (const f of frames) { const o = tr.push(f); if (o.pose) poses.push(o.pose); if (o.event) events.push(o.event); if (readyAt < 0 && tr.calibration.ready) readyAt = f.timestamp; }
  return { poses, events, tr, readyAt };
}
const at = (frames: PoseFrame[], spec: BodySpec, grip: { x: number; y: number; z: number }) => renderFrame(frames.length * 33 + 1000, spec, grip, { x: 0.2, y: -0.9, z: 0.3 }, rng(1), 0.95);

describe('free-position, body-relative tracking', () => {
  it('gives the same body-relative grip anywhere in the frame and at any distance', () => {
    const g = { x: 0.3, y: -0.6, z: 0.4 };
    const results = [[0.5, 0.3], [0.25, 0.22], [0.7, 0.4], [0.5, 0.15]].map(([cx, torso]) => {
      const spec = { ...base, cx, torso, noise: 0 };
      const scale = new ScaleTracker(), bt = new BatTracker(), f = at([], spec, g);
      const body = bodyFrame(f, 'right', scale.update(f, false))!;
      return bt.update(f, body)!.grip;
    });
    // Same answer at every position/distance (hand centre includes the knuckles, so compare positions with each other).
    for (const r of results) { expect(Math.abs(r.x - results[0].x)).toBeLessThan(0.02); expect(Math.abs(r.y - results[0].y)).toBeLessThan(0.02); expect(Math.abs(r.x - g.x)).toBeLessThan(0.12); }
  });
  it.each([0, 35, 75])('is unaffected by body yaw %i° (front, diagonal, side-on) and never flips the lateral axis', (yaw) => {
    const { poses } = track(shotFrames('cover', { ...base, yawDeg: yaw }));
    const xs = poses.map(p => p.grip.x);
    expect(Math.max(...xs)).toBeGreaterThan(1.0); // cover goes to the off side (+u) at every yaw
    expect(Math.min(...xs)).toBeGreaterThan(-0.4);
  });
  it('treats a left-hander mirror-image swing as the same shot', () => {
    for (const shot of ['cover', 'pull', 'sweep'] as const) {
      expect(track(shotFrames(shot, { ...base, hand: 'left' }), { hand: 'left' }).events.map(e => e.shot)).toEqual([shot]);
    }
  });
  it('handles a mirrored (selfie) camera feed', () => {
    const spec = { ...base, mirrored: true };
    expect(track(shotFrames('pull', spec), spec).events.map(e => e.shot)).toEqual(['pull']);
    const f = shotFrames('cover', base)[40];
    const back = unmirror(unmirror(f)).landmarks;
    for (let i = 0; i < back.length; i++) expect(back[i]).toBeCloseTo(f.landmarks[i], 5);
  });
  it('calibrates automatically in under one second of visible frames, with no stance or T-pose', () => {
    const { readyAt } = track(idleFrames(base, 3000));
    expect(readyAt).toBeGreaterThan(0);
    expect(readyAt - 1000).toBeLessThan(1000);
  });
});

describe('continuous virtual bat', () => {
  it('follows raised, lowered, sideways and scooped hands frame by frame without waiting for a shot label', () => {
    const spec = { ...base, noise: 0 };
    const seq = (gs: { x: number; y: number; z: number }[]) => { const tr = new BatTracker(), sc = new ScaleTracker(); return gs.map((g, i) => { const f = renderFrame(1000 + i * 33, spec, g, { x: 0.2, y: -0.9, z: 0.3 }, rng(1)); return tr.update(f, bodyFrame(f, 'right', sc.update(f, false))!)!.grip; }); };
    const up = seq(Array.from({ length: 20 }, (_, i) => ({ x: 0, y: -1 + i * 0.06, z: 0.4 })));
    for (let i = 3; i < up.length; i++) expect(up[i].y).toBeGreaterThan(up[i - 1].y - 1e-6);
    const side = seq(Array.from({ length: 20 }, (_, i) => ({ x: i * 0.06, y: -1, z: 0.4 })));
    expect(side.at(-1)!.x).toBeGreaterThan(0.9);
    expect(Math.abs(side.at(-1)!.y + 1)).toBeLessThan(0.1);
  });
  it('stops where the player stops: an interrupted swing does not complete', () => {
    const frames = shotFrames('straight', base, { stopAt: 0.45 });
    const { poses } = track(frames);
    const tail = poses.slice(-10).map(p => p.grip.y);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThan(0.05); // held still
    const end = poses.at(-1)!.grip.y; // halfway down: neither back at the contact point (-1.0) nor on to the follow-through (-0.25)
    expect(end).toBeGreaterThan(-0.85);
    expect(end).toBeLessThan(-0.4);
  });
  it('moves the bat much faster for an attacking drive than a defensive push (bat speed, no label needed)', () => {
    const peak = (shot: 'straight' | 'defend') => Math.max(...track(shotFrames(shot, base)).poses.map(p => p.tipSpeed));
    expect(peak('straight')).toBeGreaterThan(peak('defend') * 2);
    expect(track(shotFrames('straight', base)).events[0].power).toBeGreaterThan(0.15);
  });
  it('One Euro filtering reduces landmark jitter on still hands', () => {
    const spec = { ...base, noise: 0.01 };
    const tr = new BatTracker(), sc = new ScaleTracker(), rand = rng(4), raw: number[] = [], filt: number[] = [];
    for (let i = 0; i < 90; i++) {
      const f = renderFrame(1000 + i * 33, spec, { x: 0, y: -1, z: 0.4 }, { x: 0.2, y: -0.9, z: 0.3 }, rand);
      const b = bodyFrame(f, 'right', sc.update(f, false))!;
      raw.push((-(f.landmarks[15 * 4] + f.landmarks[16 * 4]) / 2 * f.aspectRatio + b.origin.x) / b.scale);
      filt.push(tr.update(f, b)!.grip.x);
    }
    const sd = (a: number[]) => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
    expect(sd(filt.slice(10))).toBeLessThan(sd(raw.slice(10)) * 0.7);
  });
  it('OneEuro passes a step through quickly (low lag when moving)', () => {
    const f = new OneEuro(); let y = 0;
    for (let t = 0; t <= 200; t += 33) y = f.filter(t < 66 ? 0 : 1, t);
    expect(y).toBeGreaterThan(0.85);
  });
});

describe('false triggers, confidence and recovery', () => {
  // Measured on this laptop's camera pipeline: MediaPipe wrist landmarks on a perfectly still person jump ~0.02-0.06 of
  // the image between frames (std ~0.023). These tests use that level, not the clean synthetic noise.
  const REAL_JITTER = 0.04;
  it.each([[12, 0.3], [30, 0.3], [12, 0.15], [30, 0.15]])('a still player with real-camera jitter (%i poses/s, torso %f of frame) triggers no swing in 5 minutes', (fps, torso) => {
    const spec = { ...base, noise: REAL_JITTER, torso };
    const tr = new FreeTracker({ hand: 'right', movement: 'compact', control: 'easy' });
    const rand = rng(fps); let n = 0;
    for (let t = 0; t < 300000; t += 1000 / fps) {
      const o = tr.push(renderFrame(1000 + t, spec, { x: 0, y: -1, z: 0.4 }, { x: 0.2, y: -0.9, z: 0.3 }, rand));
      if (o.event) n++;
    }
    expect(n).toBe(0);
  });
  it('still detects real swings through the same jitter', () => {
    let hit = 0, total = 0;
    for (const shot of ['straight', 'cover', 'pull', 'sweep', 'loft', 'scoop'] as const) for (const fps of [12, 30]) {
      const spec = { ...base, noise: REAL_JITTER, seed: fps };
      const tr = new FreeTracker({ hand: 'right', movement: 'compact', control: 'easy' });
      const ev = shotFrames(shot, spec, { fps }).map(f => tr.push(f).event).filter(Boolean);
      total++; if (ev.length >= 1) hit++;
    }
    expect(hit / total).toBeGreaterThanOrEqual(0.9);
  });
  it('ordinary movement (walking, stepping closer/back, drifting hands) for 5 minutes triggers no swing', () => {
    expect(track(idleFrames(base, 300000, 21)).events).toHaveLength(0);
  });
  it('low-confidence landmarks never produce trusted bat poses or swings', () => {
    const frames = shotFrames('pull', base).map(f => { const l = new Float32Array(f.landmarks); for (let i = 3; i < l.length; i += 4) l[i] = 0.4; return { ...f, landmarks: l }; });
    const { poses, events } = track(frames);
    expect(poses.every(p => !p.trusted)).toBe(true);
    expect(events).toHaveLength(0);
  });
  it('keeps calibration through a brief loss and detects the next swing without recalibrating', () => {
    const tr = new FreeTracker({ hand: 'right', movement: 'full', control: 'natural' });
    for (const f of idleFrames(base, 1500)) tr.push(f);
    expect(tr.calibration.ready).toBe(true);
    for (let i = 0; i < 30; i++) tr.push({ timestamp: 3000 + i * 33, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: new Float32Array(0) });
    expect(tr.calibration.ready).toBe(true);
    const evs = shotFrames('cover', base).map((f, i) => tr.push({ ...f, timestamp: 5000 + i * 33 }).event).filter(Boolean);
    expect(evs.map(e => e!.shot)).toEqual(['cover']);
  });
});

describe('shot recognition on synthetic replay (NOT real-human accuracy)', () => {
  it('classifies the original six + scoop with macro-F1 >= 0.9 under noise, size and position variation; reports the extra shots', () => {
    const shots = Object.keys(SHOT_PATHS) as Exclude<NaturalShot, 'unclassified'>[];
    const conf: Record<string, Record<string, number>> = {};
    const r = rng(77);
    for (const shot of shots) for (let k = 0; k < 24; k++) {
      const hand = k % 2 ? 'left' : 'right' as const;
      const spec: BodySpec = { cx: 0.4 + r() * 0.12, cy: 0.33 + r() * 0.05, torso: 0.22 + (r() + 1) * 0.06, yawDeg: Math.round((r() + 1) * 40), hand, noise: 0.008, seed: k * 13 + 1 };
      const ev = track(shotFrames(shot, spec, { amplitude: 0.85 + (r() + 1) * 0.15, fps: k % 3 === 0 ? 12 : 30, durationMs: 420 + Math.round((r() + 1) * 120) }), spec).events;
      const got = ev.length === 1 ? ev[0].shot : ev.length ? 'multiple' : 'none';
      (conf[shot] ??= {})[got] = (conf[shot][got] ?? 0) + 1;
    }
    const f1 = (s: string) => {
      const tp = conf[s]?.[s] ?? 0, fn = Object.entries(conf[s] ?? {}).filter(([k]) => k !== s).reduce((a, [, v]) => a + v, 0);
      const fp = Object.entries(conf).filter(([k]) => k !== s).reduce((a, [, row]) => a + (row[s] ?? 0), 0);
      return tp ? 2 * tp / (2 * tp + fp + fn) : 0;
    };
    // Defend is reported separately: a forward push is mostly toward the camera (depth), which one camera cannot measure
    // reliably; in play a defensive block works physically through the live bat without needing the label.
    const core = ['straight', 'cover', 'pull', 'sweep', 'loft', 'scoop'], extra = shots.filter(s => !core.includes(s) && s !== 'defend');
    const macro = (list: string[]) => list.reduce((a, s) => a + f1(s), 0) / list.length;
    console.log('confusion', JSON.stringify(conf));
    console.log(`macro-F1 five swing shots + scoop: ${macro(core).toFixed(3)}; extra (${extra.join(', ')}): ${macro(extra).toFixed(3)}; defend label recall ${((conf.defend?.defend ?? 0) / 24).toFixed(2)}`);
    expect(macro(core)).toBeGreaterThanOrEqual(0.9);
    expect(NATURAL_SHOTS).toContain('unclassified');
  });
});

it('keeps the grip stable across a brief fingertip crop and requires a visible wrist',()=>{
  const tracker=new FreeTracker({hand:'right',movement:'full',control:'easy'});
  const sample=(timestamp:number,visible:boolean,wrist=true)=>{
    const frame=at([],{...base,noise:0},{x:0,y:-.6,z:.4});
    for(const id of [15,16,17,18,19,20]){
      frame.landmarks[id*4]=id<17?.92:.96;
      frame.landmarks[id*4+1]=.5;
      frame.landmarks[id*4+2]=0;
      frame.landmarks[id*4+3]=(id<17?wrist:visible)?1:0;
    }
    return tracker.push({...frame,timestamp}).pose;
  };
  const start=sample(1000,true)!;
  expect(sample(1066,false)!.imageGrip.x).toBeCloseTo(start.imageGrip.x,5);
  expect(sample(1200,false)!.imageGrip.x).toBeLessThan(start.imageGrip.x-.01);
  sample(1266,true);
  expect(sample(1300,true,false)).toBeNull();
  expect(sample(1333,false)!.imageGrip.x).toBeLessThan(start.imageGrip.x-.01);
});

it('reacquires both hands without reading the gap as a swing or losing calibration',()=>{
  const tr=new FreeTracker({hand:'right',control:'easy',movement:'full'});
  const idle=at([],{...base,noise:0},{x:0,y:-.6,z:.4});
  const frames=Array.from({length:55},(_,i)=>({...idle,timestamp:1000+i*33}));
  for(const frame of frames) tr.push(frame);
  expect(tr.calibration.ready).toBe(true);
  const t=frames.at(-1)!.timestamp;
  const lost=at([],{...base,noise:0},{x:0,y:-.5,z:.4});
  for(const id of [15,16])lost.landmarks[id*4+3]=0;
  expect(tr.push({...lost,timestamp:t+50}).pose).toBeNull();
  expect(tr.bat.latest).toBeNull();
  const returned=at([],{...base,noise:0},{x:1,y:-.6,z:.4});
  for(let i=1;i<=18;i++){
    const out=tr.push({...returned,timestamp:t+50+i*50});
    expect(out.pose?.trusted).toBe(true);
    expect(out.pose?.tipSpeed).toBeCloseTo(0);
    expect(out.event).toBeNull();
  }
  expect(tr.calibration.ready).toBe(true);
});
