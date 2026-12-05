import { describe, expect, it } from 'vitest';
import { DEPTH_TRUST, LM } from '../packages/bat-tracking/index.ts';
import { GestureRecognizer, sectorFromBearing, type GestureState } from '../packages/gestures/index.ts';
import type { PoseFrame } from '../packages/motion-sdk/index.ts';

const ASPECT = 16 / 9;
const TORSO = 0.30;
const STATES: GestureState[] = ['pre-delivery', 'held', 'inspection', 'delivery', 'in-play', 'other'];

function put(frame: PoseFrame, id: number, x: number, y: number, z = 0, visibility = 0.95): void {
  frame.landmarks.set([x, y, z, visibility], id * 4);
}

function stance(t: number, sideOn = false): PoseFrame {
  const frame: PoseFrame = {
    timestamp: t,
    aspectRatio: ASPECT,
    capabilities: { image2D: true, estimatedDepth: true },
    landmarks: new Float32Array(33 * 4),
  };
  const halfWidth = sideOn ? 0.023 : 0.07;
  const shoulderZ = sideOn ? 0.08 : 0;
  put(frame, LM.nose, 0.50, 0.22);
  put(frame, LM.lShoulder, 0.50 + halfWidth, 0.34, shoulderZ);
  put(frame, LM.rShoulder, 0.50 - halfWidth, 0.34, -shoulderZ);
  put(frame, LM.lElbow, 0.59, 0.46);
  put(frame, LM.rElbow, 0.40, 0.46);
  put(frame, LM.lHip, 0.50 + halfWidth, 0.64, shoulderZ);
  put(frame, LM.rHip, 0.50 - halfWidth, 0.64, -shoulderZ);
  grip(frame, 0.50, 0.585);
  return frame;
}

function grip(frame: PoseFrame, x: number, y: number): PoseFrame {
  put(frame, LM.lWrist, x + 0.014, y);
  put(frame, LM.rWrist, x - 0.014, y);
  return frame;
}

function raisedPalm(t: number, fingerVisibility = 0.95, fingerY = 0.08): PoseFrame {
  const frame = stance(t);
  put(frame, LM.rElbow, 0.37, 0.26);
  put(frame, LM.rWrist, 0.36, 0.12);
  put(frame, LM.rIndex, 0.35, fingerY, 0, fingerVisibility);
  put(frame, LM.rPinky, 0.33, fingerY + 0.01, 0, fingerVisibility);
  return frame;
}

function pointing(t: number, direction: -1 | 1, lateral = 1, depth = 0, visibility = 0.95): PoseFrame {
  const frame = stance(t);
  const imageLeft = direction === -1;
  const shoulderX = imageLeft ? 0.43 : 0.57;
  const dx = direction * lateral * TORSO / ASPECT;
  const dz = -depth * TORSO / (ASPECT * DEPTH_TRUST);
  const dy = lateral === 0 ? 0 : -0.04;
  put(frame, imageLeft ? LM.rElbow : LM.lElbow, shoulderX + dx / 2, 0.34 + dy / 2, dz / 2, visibility);
  put(frame, imageLeft ? LM.rWrist : LM.lWrist, shoulderX + dx, 0.34 + dy, dz, visibility);
  return frame;
}

function tap(t: number, down: boolean): PoseFrame {
  return grip(stance(t), 0.50, 0.676 + (down ? 0.08 * TORSO : 0));
}

describe('stop and lowering', () => {
  it('confirms a held open palm at 300 ms and exposes progress before confirmation', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(raisedPalm(100), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(250), 'pre-delivery')).toBeNull();
    expect(recognizer.pending).toEqual({ candidate: 'stop', progress: 0.5 });
    expect(recognizer.update(raisedPalm(399), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(400), 'pre-delivery')).toMatchObject({ type: 'stop', t: 400 });
    expect(recognizer.pending).toBeNull();
  });

  // Playability V4 (first human test: the stop gesture never fired): a palm at the top of the head is enough, with a
  // vertical forearm (elbow about shoulder height); touching the head or the batting grip / backlift never stops.
  it('stops for a palm at the top of the head, not at the forehead, a head touch or the batting grip', () => {
    const nose = 0.22;
    const raisedTo = (t: number, above: number, fingers = 0.95, elbowY = 0.34 + 0.05 * TORSO) => { const f = stance(t);
      const wy = nose - above * TORSO; put(f, LM.rElbow, 0.37, elbowY); put(f, LM.rWrist, 0.36, wy);
      put(f, LM.rIndex, 0.35, wy - 0.04, 0, fingers); put(f, LM.rPinky, 0.33, wy - 0.03, 0, fingers); return f; };
    const stops = (frames: (t: number) => PoseFrame) => { const r = new GestureRecognizer({ handedness: 'right' });
      let out = null; for (let t = 0; t <= 600 && !out; t += 100) out = r.update(frames(t), 'pre-delivery'); return out?.type === 'stop'; };
    expect(stops(t => raisedTo(t, 0.2))).toBe(true); // top of the head, palm visible, elbow just below the shoulder
    expect(stops(t => raisedTo(t, 0.08))).toBe(false); // forehead height
    expect(stops(t => raisedTo(t, 0.2, 0.2))).toBe(false); // fingers hidden (a hand on the head or helmet)
    expect(stops(t => raisedTo(t, 0.4, 0.2))).toBe(true); // fingers hidden but clearly above the head
    expect(stops(t => raisedTo(t, 0.2, 0.95, 0.34 + 0.2 * TORSO))).toBe(false); // elbow well below the shoulder
    expect(stops(t => stance(t))).toBe(false); // stance, grip at the hips
    expect(stops(t => grip(stance(t), 0.47, nose - 0.2 * TORSO))).toBe(false); // high backlift: hands together at the head
    expect(stops(t => raisedTo(t, 0.15 * 0.98))).toBe(false); // just below the threshold
  });

  it('discounts an occluded palm and rejects visible fingers held below the wrist', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 100 });
    expect(recognizer.update(raisedPalm(0, 0.95, 0.16), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(100, 0.95, 0.16), 'pre-delivery')).toBeNull();
    expect(recognizer.pending).toBeNull();
    expect(recognizer.update(raisedPalm(200, 0.2), 'pre-delivery')).toBeNull();
    const stop = recognizer.update(raisedPalm(300, 0.2), 'pre-delivery');
    expect(stop?.type).toBe('stop');
    expect(stop?.confidence).toBeCloseTo(0.95 * 0.8);
  });

  it('uses the lowest visibility seen during confirmation and honors minConfidence', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 100, minConfidence: 0.75 });
    const belowThreshold = raisedPalm(0);
    put(belowThreshold, LM.rElbow, 0.37, 0.26, 0, 0.74);
    expect(recognizer.update(belowThreshold, 'pre-delivery')).toBeNull();
    expect(recognizer.pending).toBeNull();
    expect(recognizer.update(raisedPalm(50, 0.81), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(150), 'pre-delivery')?.confidence).toBeCloseTo(0.81);
  });

  it.each(['held', 'inspection'] as const)('readies after both hands stay lowered in %s for 300 ms', state => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(stance(0), state)).toBeNull();
    expect(recognizer.update(stance(500), state)).toBeNull();
    expect(recognizer.update(raisedPalm(600), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(1000), 'pre-delivery')?.type).toBe('stop');
    expect(recognizer.update(raisedPalm(1100), state)).toBeNull();
    expect(recognizer.update(stance(1200), state)).toBeNull();
    expect(recognizer.update(raisedPalm(1400), state)).toBeNull();
    expect(recognizer.update(stance(1500), state)).toBeNull();
    expect(recognizer.update(stance(1799), state)).toBeNull();
    expect(recognizer.update(stance(1800), state)).toMatchObject({ type: 'ready', t: 1800 });
    expect(recognizer.update(stance(4000), state)).toBeNull();
  });

  it.each(['held', 'inspection'] as const)('does not emit stop in %s', state => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 0 });
    expect(recognizer.update(raisedPalm(0), state)).toBeNull();
    expect(recognizer.pending).toBeNull();
  });

  it('does not ready from lowering while still in pre-delivery', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 0 });
    expect(recognizer.update(raisedPalm(0), 'pre-delivery')?.type).toBe('stop');
    expect(recognizer.update(stance(100), 'pre-delivery')).toBeNull();
    expect(recognizer.update(stance(500), 'pre-delivery')).toBeNull();
    expect(recognizer.pending).toBeNull();
  });

  it('enforces the stop cooldown without blocking ready', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 100 });
    expect(recognizer.update(raisedPalm(0), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(100), 'pre-delivery')?.type).toBe('stop');
    expect(recognizer.update(stance(200), 'held')).toBeNull();
    expect(recognizer.update(stance(500), 'held')?.type).toBe('ready');
    expect(recognizer.update(raisedPalm(600), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(700), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(1299), 'pre-delivery')).toBeNull();
    expect(recognizer.update(raisedPalm(1300), 'pre-delivery')?.type).toBe('stop');
  });
});

describe('bat tap', () => {
  it.each(['pre-delivery', 'held', 'inspection'] as const)('readies after two complete dips in %s', state => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(tap(0, false), state)).toBeNull();
    expect(recognizer.update(tap(120, true), state)).toBeNull();
    expect(recognizer.update(tap(260, false), state)).toBeNull();
    expect(recognizer.pending).toEqual({ candidate: 'ready', progress: 0.5 });
    expect(recognizer.update(tap(400, true), state)).toBeNull();
    expect(recognizer.update(tap(570, false), state)).toMatchObject({ type: 'ready', t: 570 });
    expect(recognizer.pending).toBeNull();
  });

  it.each([false, true])('rejects a dip pair after the window or after losing the grip (%s)', loseGrip => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    const state = 'pre-delivery';
    expect(recognizer.update(tap(0, false), state)).toBeNull();
    expect(recognizer.update(tap(100, true), state)).toBeNull();
    expect(recognizer.update(tap(200, false), state)).toBeNull();
    if (loseGrip) expect(recognizer.update(stance(300), state)).toBeNull();
    const second = loseGrip ? 400 : 1400;
    expect(recognizer.update(tap(second, false), state)).toBeNull();
    expect(recognizer.update(tap(second + 60, true), state)).toBeNull();
    expect(recognizer.update(tap(second + 101, false), state)).toBeNull();
  });

  it('enforces the ready cooldown for consecutive tap pairs', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', cooldownMs: 600 });
    const commands = Array.from({ length: 15 }, (_, i) =>
      recognizer.update(tap(i * 100, i % 2 === 1), 'pre-delivery')).filter(command => command !== null);
    expect(commands).toMatchObject([{ type: 'ready', t: 400 }, { type: 'ready', t: 1200 }]);
  });
});

describe('pointing and sectors', () => {
  it.each([
    ['right', -1, 'off', 90], ['right', 1, 'leg', -90],
    ['left', -1, 'leg', -90], ['left', 1, 'off', 90],
  ] as const)('maps %s-handed pointing in raw image direction %s to %s', (handedness, direction, sector, bearing) => {
    const recognizer = new GestureRecognizer({ handedness });
    expect(recognizer.update(pointing(100, direction), 'pre-delivery')).toBeNull();
    expect(recognizer.update(pointing(499, direction), 'pre-delivery')).toBeNull();
    const inspect = recognizer.update(pointing(500, direction), 'pre-delivery');
    expect(inspect).toMatchObject({ type: 'inspect', sector, t: 500 });
    expect(inspect?.bearingDeg).toBeCloseTo(bearing);
  });

  it.each([[1, 'front-off', 45], [-1, 'back-off', 135]] as const)('uses signed depth for diagonal sector %s', (depth, sector, bearing) => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(pointing(0, -1, 1, depth), 'inspection')).toBeNull();
    const inspect = recognizer.update(pointing(400, -1, 1, depth), 'inspection');
    expect(inspect).toMatchObject({ type: 'inspect', sector });
    expect(inspect?.bearingDeg).toBeCloseTo(bearing);
  });

  it.each([[0.75, true, null], [0.95, false, null], [0.95, true, 'front']] as const)(
    'requires reliable estimated depth when the arm points at the camera (%s, %s)', (visibility, estimatedDepth, sector) => {
      const recognizer = new GestureRecognizer({ handedness: 'right' });
      for (const t of [0, 200, 400, 600]) {
        const frame = pointing(t, -1, 0, 0.85, visibility);
        frame.capabilities.estimatedDepth = estimatedDepth;
        const command = recognizer.update(frame, 'inspection');
        expect(command?.sector ?? null).toBe(t === 400 ? sector : null);
        if (sector === null) expect(recognizer.pending).toBeNull();
      }
    },
  );

  it('rejects a projected straight arm with a bend in depth', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 0 });
    const frame = pointing(0, -1);
    put(frame, LM.rElbow, 0.43 - TORSO / ASPECT / 2, 0.32, -0.22);
    expect(recognizer.update(frame, 'pre-delivery')).toBeNull();
  });

  it('rejects a pointing pose with a second extended arm below the shoulder', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 0 });
    const frame = pointing(0, -1);
    put(frame, LM.lElbow, 0.62, 0.44);
    put(frame, LM.lWrist, 0.67, 0.54);
    expect(recognizer.update(frame, 'pre-delivery')).toBeNull();
    expect(recognizer.pending).toBeNull();
  });

  it.each(['empty landmarks', 'low shoulder visibility'] as const)('clears inspection confirmation on %s', loss => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(pointing(0, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(200, -1), 'inspection')).toBeNull();
    expect(recognizer.pending).toEqual({ candidate: 'inspect', progress: 0.5, sector: 'off' });
    const lost = pointing(300, -1);
    if (loss === 'empty landmarks') lost.landmarks = new Float32Array();
    else put(lost, LM.lShoulder, 0.57, 0.34, 0, 0.5);
    expect(recognizer.update(lost, 'inspection')).toBeNull();
    expect(recognizer.pending).toBeNull();
    expect(recognizer.update(pointing(400, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(800, -1), 'inspection')?.type).toBe('inspect');
  });

  it('holds the sector through a boundary crossing of less than 20 degrees and applies cooldown by sector', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(pointing(0, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(200, -1, 1, 1 / Math.sqrt(3)), 'inspection')).toBeNull();
    expect(recognizer.pending).toEqual({ candidate: 'inspect', progress: 0.5, sector: 'off' });
    expect(recognizer.update(pointing(400, -1), 'inspection')?.sector).toBe('off');
    expect(recognizer.update(pointing(450, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(850, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(900, -1, 1, 1), 'inspection')).toBeNull();
    expect(recognizer.pending).toEqual({ candidate: 'inspect', progress: 0, sector: 'front-off' });
    expect(recognizer.update(pointing(1299, -1, 1, 1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(1300, -1, 1, 1), 'inspection')?.sector).toBe('front-off');
  });

  it('clears held candidates and cooldown on reset and applies new handedness', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right', confirmMs: 100 });
    expect(recognizer.update(pointing(0, -1), 'inspection')).toBeNull();
    recognizer.setHandedness('left');
    expect(recognizer.pending).toBeNull();
    expect(recognizer.update(pointing(100, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(200, -1), 'inspection')?.sector).toBe('leg');
    recognizer.reset();
    expect(recognizer.update(pointing(300, -1), 'inspection')).toBeNull();
    expect(recognizer.update(pointing(400, -1), 'inspection')?.sector).toBe('leg');
  });

  it.each([
    [0, 'front'], [45, 'front-off'], [90, 'off'], [135, 'back-off'],
    [180, 'behind'], [-180, 'behind'], [-179, 'behind'], [181, 'behind'], [-181, 'behind'],
    [-135, 'back-leg'], [-90, 'leg'], [-45, 'front-leg'], [360, 'front'], [450, 'off'],
  ] as const)('maps %s degrees to %s', (bearing, sector) => {
    expect(sectorFromBearing(bearing)).toBe(sector);
  });
});

describe('batting motions and inactive states', () => {
  it.each(STATES)('ignores jittery front-facing and side-on stances for 10 seconds at 15 fps in %s', state => {
    for (const sideOn of [false, true]) {
      const recognizer = new GestureRecognizer({ handedness: 'right' });
      let seed = 713;
      const jitter = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed / 2 ** 32 - 0.5) * 0.02;
      };
      for (let i = 0; i <= 150; i++) {
        const frame = stance(i * 1000 / 15, sideOn);
        for (let j = 0; j < frame.landmarks.length; j += 4) {
          if (frame.landmarks[j + 3] === 0) continue;
          frame.landmarks[j] += jitter();
          frame.landmarks[j + 1] += jitter();
          frame.landmarks[j + 2] += jitter();
        }
        expect(recognizer.update(frame, state)).toBeNull();
      }
    }
  });

  it('ignores two hands scooping from hip to overhead and holding there', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    for (let t = 0; t <= 1000; t += 40) {
      const lift = Math.min(1, t / 400);
      const frame = grip(stance(t), 0.5, 0.64 - 0.54 * lift);
      put(frame, LM.rElbow, 0.4, 0.46 - 0.21 * lift);
      put(frame, LM.lElbow, 0.6, 0.46 - 0.21 * lift);
      expect(recognizer.update(frame, 'pre-delivery')).toBeNull();
      expect(recognizer.pending).toBeNull();
    }
  });

  it('ignores a low, horizontal sweep with the hands together', () => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    for (let t = 0; t <= 1000; t += 40) {
      const x = 0.3 + 0.4 * Math.min(1, t / 480);
      const frame = grip(stance(t), x, 0.69);
      put(frame, LM.rElbow, (0.43 + x - 0.014) / 2, 0.515);
      put(frame, LM.lElbow, (0.57 + x + 0.014) / 2, 0.515);
      expect(recognizer.update(frame, 'pre-delivery')).toBeNull();
      expect(recognizer.pending).toBeNull();
    }
  });

  it.each([-1, 1] as const)('ignores a brief extended cut or pull follow-through (%s)', direction => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    for (let t = 0; t <= 1000; t += 40) {
      const frame = t >= 160 && t < 480 ? pointing(t, direction) : stance(t);
      expect(recognizer.update(frame, 'pre-delivery')).toBeNull();
    }
    expect(recognizer.pending).toBeNull();
  });

  it.each(['delivery', 'in-play', 'other'] as const)('ignores full gesture sequences in %s and clears pending', state => {
    const recognizer = new GestureRecognizer({ handedness: 'right' });
    expect(recognizer.update(raisedPalm(0), 'pre-delivery')).toBeNull();
    expect(recognizer.pending?.candidate).toBe('stop');
    for (let i = 1; i <= 5; i++) expect(recognizer.update(raisedPalm(i * 100), state)).toBeNull();
    for (let i = 6; i <= 10; i++) expect(recognizer.update(pointing(i * 100, -1), state)).toBeNull();
    for (let i = 11; i <= 15; i++) expect(recognizer.update(tap(i * 100, i % 2 === 0), state)).toBeNull();
    expect(recognizer.pending).toBeNull();
  });
});
