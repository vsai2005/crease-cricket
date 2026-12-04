import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import { batToWorld } from '../packages/bat-tracking';
import type { PoseFrame } from '../packages/motion-sdk/index';

/**
 * Local human-motion replay (calibration / verification). Replays a recorded landmark sequence through the real
 * tracking pipeline and prints measurements. Recordings stay on the device: landmarks only, never video.
 *   Record in the app: camera play -> diagnostics -> "Record my landmark sequence" -> Download log (JSON), or
 *   tools/recordpose.mjs (JSONL, fake camera).
 *   Replay:  MOTION_FILE=<path> npx vitest run tests/motionReplay.test.ts   (npm run motion:replay)
 * Without MOTION_FILE only the format parser is checked.
 */
type Rec = { options: { hand: 'left' | 'right'; movement: 'compact' | 'full'; control: 'easy' | 'natural'; sensitivity?: number; body?: 'off' | 'balanced' }; frames: PoseFrame[] };

export function parseRecording(text: string): Rec {
  const t = text.trim();
  if (t.startsWith('{"options"') || t.split('\n')[0].includes('"options"') && !t.startsWith('{"meta"')) {
    // JSONL (tools/recordpose.mjs): header line with options, then one frame per line.
    const lines = t.split('\n');
    return { options: JSON.parse(lines[0]).options, frames: lines.slice(1).map(l => { const f = JSON.parse(l); return { ...f, landmarks: Float32Array.from(f.landmarks) }; }) };
  }
  // In-app log: { meta, entries: [{ type: 'pose', capture, aspect, lm }, ...] }.
  const log = JSON.parse(t) as { meta: Record<string, unknown>; entries: { type: string; capture?: number; aspect?: number; lm?: number[]; options?: Record<string, unknown> }[] };
  const start = log.entries.find(e => e.type === 'note' && e.options)?.options ?? log.meta;
  const options = { hand: (start.hand as 'left' | 'right') ?? 'right', movement: (start.mode as 'compact' | 'full') ?? 'compact', control: 'easy' as const, sensitivity: 1, body: 'balanced' as const };
  const frames = log.entries.filter(e => e.type === 'pose' && e.lm && e.capture !== undefined).map(e => ({ timestamp: e.capture!, aspectRatio: e.aspect ?? 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: Float32Array.from(e.lm!) }));
  return { options, frames };
}

export function analyse(rec: Rec) {
  const tr = new FreeTracker(rec.options);
  let poses = 0, trusted = 0, swings = 0; const tips: { t: number; x: number; y: number; z: number }[] = []; const depth: number[] = [];
  for (const f of rec.frames) {
    const o = tr.push(f); if (o.pose) { poses++; if (o.pose.trusted) { trusted++; const w = batToWorld(o.pose, { hand: rec.options.hand, mode: rec.options.control, movement: rec.options.movement, sensitivity: rec.options.sensitivity ?? 1, neutral: tr.calibration.neutral }); tips.push({ t: f.timestamp, ...w.tip }); } }
    if (o.event) swings++;
    if (o.full?.root) depth.push(o.full.root.pelvis.z);
  }
  const dur = rec.frames.length > 1 ? (rec.frames.at(-1)!.timestamp - rec.frames[0].timestamp) / 1000 : 0;
  const speeds: number[] = []; for (let i = 1; i < tips.length; i++) { const dt = (tips[i].t - tips[i - 1].t) / 1000; if (dt > 0 && dt < 0.3) speeds.push(Math.hypot(tips[i].x - tips[i - 1].x, tips[i].y - tips[i - 1].y, tips[i].z - tips[i - 1].z) / dt); }
  speeds.sort((a, b) => a - b);
  // Jitter while the bat is still: median frame-to-frame tip movement over consecutive samples slower than 0.3 m/s.
  const stillSpread = (() => { const d: number[] = []; for (let i = 1; i < tips.length; i++) { const dt = (tips[i].t - tips[i - 1].t) / 1000, m = Math.hypot(tips[i].x - tips[i - 1].x, tips[i].y - tips[i - 1].y, tips[i].z - tips[i - 1].z); if (dt > 0 && m / dt < 0.3) d.push(m); } if (d.length < 5) return null; d.sort((a, b) => a - b); return d[d.length >> 1]; })();
  return {
    seconds: +dur.toFixed(1), frames: rec.frames.length, posesPerSec: dur ? +(rec.frames.length / dur).toFixed(1) : 0, trustedShare: poses ? +(trusted / poses).toFixed(2) : 0, swingsRecognised: swings,
    tipSpeedP95: speeds.length ? +speeds[Math.floor(speeds.length * 0.95)].toFixed(2) : null, tipSpeedMax: speeds.length ? +speeds.at(-1)!.toFixed(2) : null,
    stillTipJitterMedian: stillSpread === null ? null : +stillSpread.toFixed(3), rootDepthSpread: depth.length ? +(Math.max(...depth) - Math.min(...depth)).toFixed(3) : null,
  };
}

describe('motion replay', () => {
  it('parses both recording formats', () => {
    const jsonl = `{"options":{"hand":"right","movement":"compact","control":"easy","sensitivity":1,"body":"balanced"}}\n{"timestamp":10,"aspectRatio":1.333,"capabilities":{"image2D":true,"estimatedDepth":true},"landmarks":[0.1,0.2,0,0.9]}`;
    expect(parseRecording(jsonl).frames[0].landmarks.length).toBe(4);
    const log = JSON.stringify({ meta: { hand: 'left' }, entries: [{ type: 'note', options: { hand: 'left', mode: 'full' } }, { type: 'pose', capture: 5, aspect: 1.333, lm: [0.1, 0.2, 0, 0.9] }] });
    const r = parseRecording(log); expect(r.options.hand).toBe('left'); expect(r.options.movement).toBe('full'); expect(r.frames[0].timestamp).toBe(5);
  });
  const file = process.env.MOTION_FILE;
  it.runIf(!!file && existsSync(file!))('replays a recording and reports measurements', () => {
    const m = analyse(parseRecording(readFileSync(file!, 'utf8')));
    console.log('MOTION REPLAY', JSON.stringify(m, null, 1));
    expect(m.frames).toBeGreaterThan(0);
  }, 120000);
});
