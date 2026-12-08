/**
 * Round 3 presentation: the innings wagon wheel and summary (as in TV graphics and the best cricket games). Each scoring
 * shot is a line from the batter in the direction it went, coloured by runs; wickets are red marks.
 */
import type { DeliveryResult } from '../../../packages/cricket';

export interface WagonLine { x: number; y: number; runs: number; wicket: boolean }
/** Lines in a unit circle (radius 1 = 70 m): x right = off side (right-hander's view), y up = straight. */
export function wagonLines(history: readonly DeliveryResult[]): WagonLine[] {
  return history.filter(h => h.shotDir).map(h => {
    const r = Math.min(1, h.shotDir!.distance / 70), a = h.shotDir!.angleDeg * Math.PI / 180;
    return { x: Math.sin(a) * r, y: -Math.cos(a) * r, runs: h.runs, wicket: h.wicket };
  });
}
export function inningsStats(history: readonly DeliveryResult[]) {
  const legal = history.filter(h => h.legal !== false), runs = history.reduce((s, h) => s + h.runs, 0);
  return {
    balls: legal.length, runs, strikeRate: legal.length ? Math.round(100 * runs / legal.length) : 0,
    dots: legal.length ? Math.round(100 * legal.filter(h => h.runs === 0 && !h.wicket).length / legal.length) : 0,
    fours: history.filter(h => h.outcome === 'four').length, sixes: history.filter(h => h.outcome === 'six').length,
  };
}
const colour = (l: WagonLine) => (l.wicket ? '#ff6b5b' : l.runs >= 6 ? '#ff9a3c' : l.runs >= 4 ? '#ffd640' : l.runs > 0 ? '#e9eef6' : '#7d8799');

export function WagonWheel({ history }: { history: readonly DeliveryResult[] }) {
  const lines = wagonLines(history), st = inningsStats(history);
  return (
    <div className="wagon">
      <svg viewBox="-1.1 -1.1 2.2 2.2" role="img" aria-label={`Wagon wheel: ${lines.length} shots`}>
        <circle r="1" fill="#12321f" stroke="#e9eef6" strokeOpacity=".5" strokeWidth=".012" />
        <circle r=".4" fill="none" stroke="#e9eef6" strokeOpacity=".25" strokeWidth=".008" strokeDasharray=".03 .03" />
        <rect x="-.025" y="-.15" width=".05" height=".3" fill="#c9b98a" opacity=".8" />
        {lines.map((l, i) => l.wicket
          ? <text key={i} x={l.x} y={l.y} fontSize=".12" textAnchor="middle" fill={colour(l)}>✕</text>
          : <line key={i} x1="0" y1="0" x2={l.x} y2={l.y} stroke={colour(l)} strokeWidth={l.runs >= 4 ? '.022' : '.014'} strokeLinecap="round" />)}
        <text x="-1" y="-.92" fontSize=".09" fill="#9aa4b5">LEG</text><text x=".82" y="-.92" fontSize=".09" fill="#9aa4b5">OFF</text>
      </svg>
      <div className="wagon-stats">
        <div><span className="tiny">STRIKE RATE</span><strong>{st.strikeRate}</strong></div>
        <div><span className="tiny">DOT BALLS</span><strong>{st.dots}%</strong></div>
        <div><span className="tiny">4s / 6s</span><strong>{st.fours} / {st.sixes}</strong></div>
      </div>
    </div>
  );
}
