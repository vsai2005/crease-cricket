import React, { useEffect, useRef, useState } from 'react';
import type { createLocalTelemetry } from '../../../packages/telemetry';
import { clearLog, downloadLog, getLog, logEvent, recording } from './motionLog';
import type { BatPose } from '../../../packages/bat-tracking';
import type { LiveContact } from '../../../packages/cricket';
import type { BodyState } from '../../../packages/body-tracking';
import type { CameraQuality, SampleTiming } from '../../../packages/motion/quality';
import type { PipelineStats } from '../../../packages/motion/free';

type P3 = { x: number; y: number; z: number };
const f2 = (v: number) => v.toFixed(2), f0 = (v: number) => v.toFixed(0);
const p3 = (p: P3 | null | undefined) => p ? `${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)}` : '–';

export type LastSwing = { shot: string; power: number; direction: number; at: number; confidence?: number } | null;
const SHOTS = ['none', 'straight', 'cover', 'pull', 'sweep', 'defend', 'loft'];
const ms = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(0));

/** On-screen motion diagnostics: recognised shot, tracking confidence, latency, FPS; logs swings + 5 s summaries locally. */
export function MotionDiag({ telemetry, status, fps, last, intendedRef, extra, poseCount, bat, contact, body, pitch, rejects, pipeline, inferredShare, quality }: {
  telemetry: ReturnType<typeof createLocalTelemetry>;
  status: { state: string; confidence: number; calibration: number; message: string; backend?: string; delegate?: string };
  fps: number; last: LastSwing; intendedRef: React.MutableRefObject<string>; extra: Record<string, unknown>; poseCount: React.MutableRefObject<number>; bat?: React.MutableRefObject<BatPose | null>; contact?: LiveContact | null;
  /** Motion V3 body state getter (null when body tracking is off). */
  body?: () => BodyState | null;
  /** Pitch indicator: predicted and actual first bounce (simulation values). */
  pitch?: { predicted: P3 | null; actual: P3 | null };
  /** Bat samples the engine rejected for contact this delivery, by reason. */
  rejects?: Record<string, number>;
  /** Stage 6 capture / inference counters from the motion controller. */
  quality: () => { camera?: ReturnType<CameraQuality['summary']>; phone?: ReturnType<SampleTiming['summary']> & { state:string; active:boolean; bestRttMs:number|null } };
  pipeline?: () => PipelineStats | null;
  /** Share of recent drawn-bat frames that were inferred (beyond the newest measurement) rather than measured. */
  inferredShare?: () => number | null;
}) {
  const pipeRef = useRef<{ t: number; seen: number; res: number } | null>(null);
  const rate = useRef({ count: 0, at: performance.now(), perSec: 0 });
  const [tick, setTick] = useState(0), [open, setOpen] = useState(false), [intended, setIntended] = useState('none');
  const statusRef = useRef(status); statusRef.current = status;
  const fpsRef = useRef(fps); fpsRef.current = fps;
  useEffect(() => { const id = setInterval(() => setTick(t => t + 1), 500); return () => clearInterval(id); }, []);
  useEffect(() => {
    const id = setInterval(() => {
      const s = telemetry.snapshot();
      logEvent({ type: 'summary', state: statusRef.current.state, confidence: +statusRef.current.confidence.toFixed(2), gameFps: fpsRef.current, inferAvgMs: s.inference.averageMs, inferP95Ms: s.inference.p95Ms, frameAgeAvgMs: s.frameAge.averageMs, frameAgeP95Ms: s.frameAge.p95Ms, dropped: s.droppedFrames });
    }, 5000);
    return () => clearInterval(id);
  }, [telemetry]);
  void tick;
  { const now = performance.now(), r = rate.current; if (now - r.at >= 1000) { r.perSec = (poseCount.current - r.count) * 1000 / (now - r.at); r.count = poseCount.current; r.at = now; } }
  const s = telemetry.snapshot();
  // Frame age is measured from camera capture to pose result, so it already includes inference time.
  const lat = s.frameAge.averageMs;
  const { camera, phone } = open ? quality() : {camera:undefined,phone:undefined};
  const swings = getLog().filter(e => e.type === 'swing' && e.intended !== 'none');
  const hit = swings.filter(e => e.intended === e.shot).length;
  return <aside className={`motion-diag ${open ? '' : 'collapsed'}`} aria-label="Motion diagnostics">
    <button className="diag-toggle" onClick={() => setOpen(o => !o)}>{open ? 'Diagnostics ▾' : 'Diag ▸'}</button>
    {open && <div className="diag-body">
      <div><b>{status.state}</b> · conf <b>{Math.round((camera?.confidence ?? status.confidence) * 100)}%</b> · calib {Math.round(status.calibration * 100)}%</div>
      <div>Engine: <b>{status.backend ?? 'not started'}{status.delegate ? ` · ${status.delegate}` : ''}</b> · poses <b>{rate.current.perSec.toFixed(1)}/s</b> (need ≥8 for shot type)</div>
      <div className="diag-msg">{status.message}</div>
      {(() => { const p = pipeline?.(); if (!p) return null; const now = performance.now(), prev = pipeRef.current;
        const rate = prev && now > prev.t ? { cam: (p.framesSeen - prev.seen) * 1000 / (now - prev.t), poses: (p.results - prev.res) * 1000 / (now - prev.t) } : null;
        if (!prev || now - prev.t > 2000) pipeRef.current = { t: now, seen: p.framesSeen, res: p.results };
        const q = (a: number[], f: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(0) : '–'; };
        return <div>Pipeline{p.legacy ? ' (legacy)' : ''}: {p.camera ? `${p.camera} · ` : ''}camera {rate ? rate.cam.toFixed(1) : '–'} fps · poses <b>{rate ? rate.poses.toFixed(1) : '–'}/s</b> · infer p50 {q(p.infer, .5)} p95 {q(p.infer, .95)} ms · sample age p50 <b>{q(p.ages, .5)}</b> p95 {q(p.ages, .95)} ms · gap max {q(p.gaps, 1)} ms · dropped before/after {p.droppedBefore}/{p.droppedAfter}{inferredShare?.() != null ? ` · drawn bat inferred ${Math.round(inferredShare!()! * 100)} % of frames (measured otherwise; contact uses measured only)` : ''}</div>; })()}
      {bat?.current && <div>Body yaw <b>{bat.current.yawDeg.toFixed(0)}°</b> · bat grip u{bat.current.grip.x.toFixed(2)} v{bat.current.grip.y.toFixed(2)} d{bat.current.grip.z.toFixed(2)} · dir {bat.current.dir.x.toFixed(2)},{bat.current.dir.y.toFixed(2)},{bat.current.dir.z.toFixed(2)} (estimated) · tip speed {bat.current.tipSpeed.toFixed(1)} T/s · {bat.current.trusted ? 'trusted' : 'LOW CONFIDENCE'}</div>}
      {(() => { const b = body?.(); if (!b) return <div>Body tracking: <b>off</b> (bat only)</div>; const r = b.root, o = b.orientation;
        return <>
          <div>Body {b.identity.state}{b.identity.accept ? '' : ` · frame rejected (${b.identity.reason})`} · process <b>{b.processMs.toFixed(2)} ms</b></div>
          <div>Root (est., m, cam x/up/away) <b>{p3(r?.pelvis)}</b> · {r ? `${r.state} ${Math.round(r.confidence * 100)}% · cue ${r.cue} · dist ~${f2(r.distance)} m` : 'calibrating'}{r?.nearEdge ? ` · EDGE ${r.edge}` : ''}</div>
          <div>Ground plane: {r?.horizon != null ? `learned (horizon y ${f2(r.horizon)})` : 'assumed (level camera)'}{o ? ` · hips ${f0(o.hipsYaw)}° shoulders ${f0(o.shouldersYaw)}° twist ${f0(o.twist)}° · lean fwd ${f0(o.leanFwd)}° side ${f0(o.leanSide)}°` : ''}</div>
          <div>Head yaw {o ? f0(o.head.yaw) : '–'}° pitch {o ? f0(o.head.pitch) : '–'}° roll {o ? f0(o.head.roll) : '–'}° ({o?.head.state ?? '–'})</div>
          <div>Feet L <b>{b.feet[0] ? (b.feet[0].planted ? 'planted' : 'moving') : 'not tracked'}</b>{b.feet[0] ? ` ${b.feet[0].state} lift ${(b.feet[0].lift * 100).toFixed(0)} cm` : ''} · R <b>{b.feet[1] ? (b.feet[1].planted ? 'planted' : 'moving') : 'not tracked'}</b>{b.feet[1] ? ` ${b.feet[1].state} lift ${(b.feet[1].lift * 100).toFixed(0)} cm` : ''}{b.weight !== null ? ` · weight L${Math.round((1 - b.weight) * 100)}/R${Math.round(b.weight * 100)}` : ''}</div>
          <div>Wrists {b.wristStates.join(' / ')} · joint confidence: torso {o ? Math.round(o.confidence * 100) : 0}% head {o ? Math.round(o.head.confidence * 100) : 0}%</div>
          <div>Bat sample age <b>{bat?.current ? f0(performance.now() - bat.current.timestamp) : '–'} ms</b> · bat root offset (world) {p3(bat?.current?.root)}</div>
        </>; })()}
      {pitch && (pitch.predicted || pitch.actual) && <div>Pitch: predicted <b>{p3(pitch.predicted)}</b> · actual <b>{p3(pitch.actual)}</b>{pitch.predicted && pitch.actual ? ` · error ${(Math.hypot(pitch.predicted.x - pitch.actual.x, pitch.predicted.z - pitch.actual.z) * 100).toFixed(1)} cm (simulation)` : ''}</div>}
      {rejects && Object.values(rejects).some(n => n > 0) && <div>Bat samples not used this ball: {Object.entries(rejects).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(' · ')}</div>}
      {contact && <div>Contact: <b>{contact.quality}</b> at x{contact.point.x.toFixed(2)} y{contact.point.y.toFixed(2)} z{contact.point.z.toFixed(2)} · bat {contact.batSpeed.toFixed(1)} m/s → ball {contact.exitSpeed.toFixed(1)} m/s</div>}
      <div>Shot: <b>{last ? `${last.shot.toUpperCase()}${last.confidence !== undefined ? ` (${Math.round(last.confidence * 100)}%)` : ''}` : '–'}</b>{last ? ` · pwr ${last.power.toFixed(2)} · dir ${last.direction.toFixed(2)}` : ''}</div>
      <div>FPS game <b>{fps}</b></div>
      <div>Inference {ms(s.inference.averageMs)} ms (p95 {ms(s.inference.p95Ms)}) · frame age {ms(s.frameAge.averageMs)} ms</div>
      {camera && <div>Trusted bat <b>{camera.trusted.perSecond.toFixed(1)}/s</b> (last 2 s) · {camera.trusted.count}/{camera.fresh} fresh frames · low confidence {camera.uncertain} · missing {camera.missing} · last trusted {ms(camera.trusted.silenceMs)} ms ago</div>}
      {phone && <div>Phone {phone.active ? 'active' : phone.state} · {phone.perSecond.toFixed(1)}/s · best round trip {ms(phone.bestRttMs)} ms · estimated send-to-game p50 {ms(phone.medianMs)} p95 {ms(phone.p95Ms)} ms · last packet {ms(phone.silenceMs)} ms ago</div>}
      <div>Camera→pose <b>{ms(lat)} ms</b> · motion→display ≈ <b>{lat == null || !fps ? '–' : (lat + 1000 / fps).toFixed(0)} ms</b> (target ≤115) · dropped {s.droppedFrames}</div>
      <label>Intended shot <select value={intended} onChange={e => { setIntended(e.target.value); intendedRef.current = e.target.value; }}>{SHOTS.map(x => <option key={x}>{x}</option>)}</select></label>
      <div>Match <b>{hit}/{swings.length}</b>{swings.length ? ` (${Math.round(100 * hit / swings.length)}%)` : ''}</div>
      <label><input type="checkbox" defaultChecked={recording.on} onChange={e => { recording.on = e.target.checked; if (e.target.checked) logEvent({ type: 'note', note: 'recording-start', options: extra }); }} /> Record my landmark sequence on this device (no video, not uploaded)</label>
      <div className="diag-actions"><button onClick={() => downloadLog({...extra, ...quality()})}>Download log</button><button onClick={() => { clearLog(); setTick(t => t + 1); }}>Clear</button></div>
    </div>}
  </aside>;
}
