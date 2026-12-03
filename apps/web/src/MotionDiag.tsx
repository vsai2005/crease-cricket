import React, { useEffect, useRef, useState } from 'react';
import type { createLocalTelemetry } from '../../../packages/telemetry';
import { clearLog, downloadLog, getLog, logEvent } from './motionLog';

export type LastSwing = { shot: string; power: number; direction: number; at: number } | null;
const SHOTS = ['none', 'straight', 'cover', 'pull', 'sweep', 'defend', 'loft'];
const ms = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(0));

/** On-screen motion diagnostics: recognised shot, tracking confidence, latency, FPS; logs swings + 5 s summaries locally. */
export function MotionDiag({ telemetry, status, fps, last, intendedRef, extra, poseCount }: {
  telemetry: ReturnType<typeof createLocalTelemetry>;
  status: { state: string; confidence: number; calibration: number; message: string; backend?: string; delegate?: string };
  fps: number; last: LastSwing; intendedRef: React.MutableRefObject<string>; extra: Record<string, unknown>; poseCount: React.MutableRefObject<number>;
}) {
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
  const swings = getLog().filter(e => e.type === 'swing' && e.intended !== 'none');
  const hit = swings.filter(e => e.intended === e.shot).length;
  return <aside className={`motion-diag ${open ? '' : 'collapsed'}`} aria-label="Motion diagnostics">
    <button className="diag-toggle" onClick={() => setOpen(o => !o)}>{open ? 'Diagnostics ▾' : 'Diag ▸'}</button>
    {open && <div className="diag-body">
      <div><b>{status.state}</b> · conf <b>{Math.round(status.confidence * 100)}%</b> · calib {Math.round(status.calibration * 100)}%</div>
      <div>Engine: <b>{status.backend ?? 'not started'}{status.delegate ? ` · ${status.delegate}` : ''}</b> · poses <b>{rate.current.perSec.toFixed(1)}/s</b> (need ≥8 for shot type)</div>
      <div className="diag-msg">{status.message}</div>
      <div>Shot: <b>{last ? last.shot.toUpperCase() : '–'}</b>{last ? ` · pwr ${last.power.toFixed(2)} · dir ${last.direction.toFixed(2)}` : ''}</div>
      <div>FPS game <b>{fps}</b></div>
      <div>Inference {ms(s.inference.averageMs)} ms (p95 {ms(s.inference.p95Ms)}) · frame age {ms(s.frameAge.averageMs)} ms</div>
      <div>Latency est. <b>{ms(lat)} ms</b> (target ≤115) · dropped {s.droppedFrames}</div>
      <label>Intended shot <select value={intended} onChange={e => { setIntended(e.target.value); intendedRef.current = e.target.value; }}>{SHOTS.map(x => <option key={x}>{x}</option>)}</select></label>
      <div>Match <b>{hit}/{swings.length}</b>{swings.length ? ` (${Math.round(100 * hit / swings.length)}%)` : ''}</div>
      <div className="diag-actions"><button onClick={() => downloadLog(extra)}>Download log</button><button onClick={() => { clearLog(); setTick(t => t + 1); }}>Clear</button></div>
    </div>}
  </aside>;
}
