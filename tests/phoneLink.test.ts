import { describe, expect, it } from 'vitest';
import { ClockSync, eulerToQuat, parsePhoneMsg, PhoneBatModel, PhoneSwingDetector, rotate } from '../packages/phone-link/protocol';

const close = (v: { x: number; y: number; z: number }, x: number, y: number, z: number) => {
  expect(v.x).toBeCloseTo(x, 5); expect(v.y).toBeCloseTo(y, 5); expect(v.z).toBeCloseTo(z, 5);
};

describe('phone orientation -> game bat direction', () => {
  it('deviceorientation quaternion: beta tilts the top of the phone up, alpha turns it counter-clockwise', () => {
    const up = rotate(eulerToQuat(0, 90, 0), [0, 1, 0]);
    expect(up[2]).toBeCloseTo(1, 6);
    const west = rotate(eulerToQuat(90, 0, 0), [0, 1, 0]);
    expect(west[0]).toBeCloseTo(-1, 6);
  });
  it('calibrated pointing at the screen: that is toward the bowler (-z); right is +x; up and down are y', () => {
    for (const heading of [0, 37, 180, 271]) { // the room can face any compass direction
      const m = new PhoneBatModel();
      expect(m.calibrate(eulerToQuat(heading, 0, 0))).toBe(true);
      close(m.batDir(eulerToQuat(heading, 0, 0))!, 0, 0, -1);
      close(m.batDir(eulerToQuat(heading - 90, 0, 0))!, 1, 0, 0); // turned clockwise = to the player's right
      close(m.batDir(eulerToQuat(heading, -90, 0))!, 0, -1, 0); // top of the phone down = bat hanging
      close(m.batDir(eulerToQuat(heading, 90, 0))!, 0, 1, 0);
    }
  });
  it('roll about the phone\'s long axis does not change the bat direction', () => {
    const m = new PhoneBatModel(); m.calibrate(eulerToQuat(10, 0, 0));
    close(m.batDir(eulerToQuat(10, 0, 60))!, 0, 0, -1);
  });
  it('refuses to calibrate while the phone points up or down (heading undefined)', () => {
    const m = new PhoneBatModel();
    expect(m.calibrate(eulerToQuat(0, 80, 0))).toBe(false);
    expect(m.batDir(eulerToQuat(0, 0, 0))).toBeNull();
  });
});

describe('phone message validation (untrusted input)', () => {
  it('accepts a well-formed sample and normalises its quaternion', () => {
    const m = parsePhoneMsg(JSON.stringify({ t: 's', seq: 1, ts: 10, q: [0, 0, 0, 2 * 0.6], r: [1, 2, 3] }));
    expect(m && m.t === 's' && m.q[3]).toBeCloseTo(1, 6);
  });
  it('rejects malformed, oversized and out-of-range input', () => {
    for (const bad of ['', 'nope', '{}', '[]', 'null', JSON.stringify({ t: 's', seq: 1, ts: 1, q: [0, 0, 0], r: [0, 0, 0] }),
      JSON.stringify({ t: 's', seq: 1, ts: 1, q: [0, 0, 0, 1], r: [0, 0, 1e9] }), JSON.stringify({ t: 's', seq: 1, ts: 'x', q: [0, 0, 0, 1], r: [0, 0, 0] }),
      JSON.stringify({ t: 's', seq: 1, ts: 1, q: [0, 0, 0, 0], r: [0, 0, 0] }), JSON.stringify({ t: 'pong', a: 1 }), 'x'.repeat(600),
      JSON.stringify({ t: 'eval', code: 'alert(1)' })]) expect(parsePhoneMsg(bad)).toBeNull();
  });
});

describe('clock sync', () => {
  it('recovers the phone-game offset from the lowest round trip', () => {
    const c = new ClockSync(), offset = 5000;
    c.add(100, 100 + 40 + offset, 200); // slow, asymmetric exchange
    c.add(300, 305 + offset, 310); // fast exchange: 10 ms round trip
    expect(c.offset).toBeCloseTo(offset, 0);
    expect(c.toGame(9000 + offset)).toBeCloseTo(9000, 0);
    expect(c.rtt).toBe(10);
  });
});

describe('gyro swing detector', () => {
  const feed = (d: PhoneSwingDetector, rates: number[], t0 = 0) => rates.map((r, i) => d.push(t0 + i * 16, r)).filter(Boolean);
  it('finds one swing at its peak', () => {
    const d = new PhoneSwingDetector();
    const ev = feed(d, [10, 50, 300, 700, 1100, 900, 500, 200, 40, 20]);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.peakTime).toBe(4 * 16);
    expect(ev[0]!.peakDps).toBe(1100);
  });
  it('ignores jitter and a slow waggle; a second swing inside the cooldown does not double count', () => {
    const d = new PhoneSwingDetector();
    expect(feed(d, [100, 150, 230, 300, 250, 90, 20])).toHaveLength(0); // peak below minPeak
    expect(feed(d, [400, 900, 300, 50, 600, 900, 200], 1000)).toHaveLength(1);
  });
});

import { PhoneBatLink } from '../apps/web/src/phoneBat';
describe('game side of the phone link', () => {
  const OFFSET = 70_000; // phone clock runs 70 s ahead of the game page's clock
  const sample = (seq: number, phoneTs: number, alpha: number, beta: number, rate: number) =>
    JSON.stringify({ t: 's', seq, ts: phoneTs, q: eulerToQuat(alpha, beta, 0), r: [rate, 0, 0] });
  it('links, calibrates from the phone button, maps direction and converts swing times to the game clock', () => {
    const dirs: { x: number; y: number; z: number }[] = [], swings: number[] = [], states: string[] = [];
    const link = new PhoneBatLink('1234', { onDir: d => dirs.push(d), onSwing: s => swings.push(s.peakTime), onState: s => states.push(s) });
    link.receive(JSON.stringify({ t: 'pong', a: 1000, b: 1004 + OFFSET }), 1008); // 8 ms round trip
    link.receive(sample(1, 1010 + OFFSET, 30, 0, 0), 1015);
    expect(states).toContain('linked');
    expect(dirs).toHaveLength(0); // not calibrated yet: no bat direction
    link.receive(JSON.stringify({ t: 'cal' }), 1020);
    expect(link.state).toBe('calibrated');
    link.receive(sample(2, 1030 + OFFSET, 30, -90, 0), 1036);
    close(dirs.at(-1)!, 0, -1, 0); // phone top down = bat hanging
    const rates = [50, 300, 800, 1200, 700, 200, 30];
    rates.forEach((r, i) => link.receive(sample(3 + i, 2000 + i * 16 + OFFSET, 30, 0, r), 2005 + i * 16));
    expect(swings).toHaveLength(1);
    expect(swings[0]).toBeCloseTo(2000 + 3 * 16, 0); // the 1200 deg/s peak, on the game clock
  });
  it('ignores junk and stale (repeated) samples', () => {
    const dirs: unknown[] = [];
    const link = new PhoneBatLink('1234', { onDir: d => dirs.push(d) });
    link.receive(sample(5, 10, 0, 0, 0), 10); link.receive('{"t":"cal"}', 11);
    link.receive(sample(6, 20, 0, 0, 0), 20);
    link.receive(sample(6, 21, 0, 0, 0), 21); // same seq again
    link.receive('garbage', 22); link.receive('{"t":"s"}', 23);
    expect(dirs).toHaveLength(1);
  });
});

import { GripFollower } from '../apps/web/src/phoneBat';
import { CricketGame } from '../packages/cricket';
describe('camera grip under 60 Hz phone samples', () => {
  // A swing: the hands sweep ~1.2 m across in 0.5 s and come back, seen by the camera at 10 Hz.
  const camGrip = (ms: number) => ({ x: -0.6 + 1.2 * Math.sin(Math.min(1, ms / 500) * Math.PI / 2) - (ms > 500 ? 0.4 * Math.sin(Math.min(1, (ms - 500) / 300) * Math.PI) : 0), y: 0.9, z: 9.1 });
  const run = (follow: boolean) => {
    const g = new CricketGame({ seed: 7, difficulty: 'club', batControl: 'live' }); g.start();
    let s = g.getSnapshot();
    while (s.time < s.contactTime - 0.5) { g.update(1 / 120); s = g.getSnapshot(); }
    const f = new GripFollower();
    let latest = camGrip(0);
    for (let ms = 0; ms <= 800; ms += 1000 / 60) {
      if (Math.floor(ms / 100) !== Math.floor((ms - 1000 / 60) / 100) || ms === 0) { latest = camGrip(Math.floor(ms / 100) * 100); f.push(latest, ms); }
      const grip = follow ? f.at(ms)! : latest;
      g.update(1 / 60);
      g.batSample(grip, { x: grip.x, y: grip.y - 0.86, z: grip.z }, 0, true);
    }
    return (g as unknown as { batSamples: { trusted: boolean }[] }).batSamples.filter(b => !b.trusted).length;
  };
  it('the latest-grip approach is rejected at camera steps (the bug)', () => { expect(run(false)).toBeGreaterThan(0); });
  it('the follower keeps every phone sample trusted through a fast swing', () => { expect(run(true)).toBe(0); });
  it('is continuous: no jump when a new camera grip arrives', () => {
    const f = new GripFollower();
    f.push({ x: 0, y: 0, z: 0 }, 0); f.push({ x: 1, y: 0, z: 0 }, 100);
    const before = f.at(149)!.x; f.push({ x: -1, y: 0, z: 0 }, 150);
    expect(Math.abs(f.at(150)!.x - before)).toBeLessThan(0.02);
  });
});
