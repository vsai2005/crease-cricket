/**
 * Round 3 presentation: ball tracking for LBW appeals, as shown on TV and in the best cricket games (Hawk-Eye style):
 * PITCHING / IMPACT / WICKETS rows and a top-down path (behind the bowler's view) from the pitch point to the pad, then
 * the engine's predicted path (dashed) on to the stumps. Reads the engine's own LBW decision (packages/cricket/lbw.ts):
 * the graphic can never disagree with the decision. Umpire's call margins are not modelled (as in the engine).
 */
import type { LbwDecision } from '../../../packages/cricket/lbw';

/** Half the wicket width plus the ball radius: the engine's line test (lbw.ts). */
const LINE = 0.2286 / 2 + 0.036;
const WICKET_Z = 20.12 / 2;

export type Zone = 'IN LINE' | 'OUTSIDE OFF' | 'OUTSIDE LEG';
export interface TrackingRows {
  pitching: Zone | 'FULL TOSS'; impact: Zone; wickets: 'HITTING' | 'MISSING'; out: boolean;
  /** Each row supports the out decision (shown red, as on TV) or saves the batter (green). */
  against: { pitching: boolean; impact: boolean; wickets: boolean };
}

const zone = (x: number, hand: 1 | -1): Zone => (x * hand < -LINE ? 'OUTSIDE LEG' : x * hand > LINE ? 'OUTSIDE OFF' : 'IN LINE');

/** The three ball-tracking rows, or null when there is nothing to show (no pad impact, or bat first). */
export function trackingRows(d: LbwDecision | null | undefined): TrackingRows | null {
  if (!d || !d.impact || d.batFirst) return null;
  const hand = d.hand ?? 1;
  const pitching = d.pitch ? zone(d.pitch.x, hand) : 'FULL TOSS';
  const impact = d.inLine ? 'IN LINE' : zone(d.impact.x, hand) === 'IN LINE' ? 'OUTSIDE OFF' : zone(d.impact.x, hand);
  return {
    pitching, impact, wickets: d.wouldHit ? 'HITTING' : 'MISSING', out: d.out,
    against: { pitching: pitching !== 'OUTSIDE LEG', impact: impact === 'IN LINE' || (d.out && impact === 'OUTSIDE OFF'), wickets: d.wouldHit },
  };
}

/** Path for the top-down view: screen x = -world x (behind the bowler, looking at the striker), y = world z. */
export function trackingPath(d: LbwDecision) {
  const P = (p: { x: number; z: number }) => ({ x: -p.x, y: p.z });
  const pitch = d.pitch ? P(d.pitch) : null, impact = P(d.impact!);
  const predicted = d.predicted.map(P);
  const top = Math.min(pitch?.y ?? impact.y, impact.y) - 0.8;
  return { pitch, impact, predicted, top, bottom: WICKET_Z + 0.5 };
}

const X = 4; // the line is narrow: draw x four times wider than z (as broadcast graphics exaggerate the stumps' view)

export function BallTracking({ lbw }: { lbw: LbwDecision | null | undefined }) {
  const rows = trackingRows(lbw);
  if (!rows || !lbw) return null;
  const p = trackingPath(lbw), h = p.bottom - p.top;
  const sx = (x: number) => x * X;
  const pts = [p.impact, ...p.predicted.slice(1)].map(q => `${sx(q.x).toFixed(3)},${q.y.toFixed(3)}`).join(' ');
  const row = (label: string, value: string, against: boolean) => (
    <div className={`bt-row ${against ? 'against' : 'saves'}`}><span>{label}</span><b>{value}</b></div>
  );
  return (
    <aside className="ball-tracking" aria-label={`Ball tracking: ${rows.out ? 'out' : 'not out'}`}>
      <div className="tiny">BALL TRACKING · LBW</div>
      <svg viewBox={`${-1.6 * X} ${p.top.toFixed(3)} ${3.2 * X} ${h.toFixed(3)}`} role="img" aria-label="Ball path from behind the bowler">
        <rect x={-1.525 * X} y={p.top} width={3.05 * X} height={h} fill="#b99a64" opacity=".85" />
        <rect x={-LINE * X} y={p.top} width={2 * LINE * X} height={h} fill="#ffffff" opacity=".12" />
        <line x1={-1.6 * X} x2={1.6 * X} y1={WICKET_Z - 1.22} y2={WICKET_Z - 1.22} stroke="#fff" strokeWidth=".04" />
        <rect x={-0.1143 * X} y={WICKET_Z - 0.03} width={0.2286 * X} height=".06" fill="#f4f7fa" />
        {p.pitch && <line x1={sx(p.pitch.x)} y1={p.top} x2={sx(p.pitch.x)} y2={p.pitch.y} stroke="#ff5a4a" strokeWidth=".08" opacity=".5" />}
        {p.pitch && <line x1={sx(p.pitch.x)} y1={p.pitch.y} x2={sx(p.impact.x)} y2={p.impact.y} stroke="#ff5a4a" strokeWidth=".1" />}
        <polyline points={pts} fill="none" stroke="#5ab0ff" strokeWidth=".1" strokeDasharray=".25 .15" />
        {p.pitch && <circle cx={sx(p.pitch.x)} cy={p.pitch.y} r=".18" fill="#ff5a4a" />}
        <circle cx={sx(p.impact.x)} cy={p.impact.y} r=".18" fill="#ffd640" />
      </svg>
      <div className="bt-rows">
        {row('PITCHING', rows.pitching, rows.against.pitching)}
        {row('IMPACT', rows.impact, rows.against.impact)}
        {row('WICKETS', rows.wickets, rows.against.wickets)}
      </div>
      <strong className={rows.out ? 'bt-out' : 'bt-notout'}>{rows.out ? 'OUT' : 'NOT OUT'}</strong>
    </aside>
  );
}

/** TV score-bug numbers: current run rate, and in a chase the runs needed, balls left and required rate. */
export function scoreBug(score: number, balls: number, target: number | null | undefined, totalBalls: number) {
  const crr = balls ? (score * 6) / balls : 0;
  if (!target) return { crr, need: null as number | null, left: null as number | null, rrr: null as number | null };
  const need = Math.max(0, target - score), left = Math.max(0, totalBalls - balls);
  return { crr, need, left, rrr: left ? (need * 6) / left : need > 0 ? Infinity : 0 };
}
