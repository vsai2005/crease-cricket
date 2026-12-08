/**
 * Round 3 player bowling: pick the next ball's length, line and variation, then bowl (Space / button).
 * Keys: 1-5 length, Z X C V line, A / D variation. The AI batter's last decision is shown so the player learns.
 */
import type { AiDecision, BowlLine, BowlRequest } from '../../../packages/cricket';

const LENGTHS = [['yorker', 'Yorker'], ['full', 'Full'], ['good', 'Good'], ['short', 'Short'], ['bouncer', 'Bouncer']] as const;
const LINES: readonly (readonly [BowlLine, string])[] = [['wide-off', 'Wide off'], ['off', 'Off stump'], ['middle', 'Middle'], ['leg', 'Leg']];
const label = (v: string) => v.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());

export function decisionText(d: AiDecision | null): string {
  if (!d) return 'The batter waits.';
  if (d.action === 'leave') return 'Last ball: left alone.';
  if (d.shot === 'defend') return 'Last ball: defended.';
  return `Last ball: attacked (${d.shot === 'pull' ? 'pull' : d.shot === 'loft' ? 'lofted drive' : d.shot === 'cover' ? 'off-side drive' : 'straight drive'}).`;
}

export type FieldKind = 'auto' | 'attack' | 'defend';
export function BowlPanel(p: { pick: BowlRequest; setPick: (f: (p: BowlRequest) => BowlRequest) => void; variations: string[]; ready: boolean; onBowl: () => void; last: AiDecision | null; need: number; balls: number; field: FieldKind; setField: (f: FieldKind) => void }) {
  const set = (k: keyof BowlRequest, v: string | undefined) => p.setPick(o => ({ ...o, [k]: v }));
  return (
    <div className="bowl-panel" role="group" aria-label="Your next delivery">
      <div className="bowl-head"><span className="tiny">YOU ARE BOWLING</span><strong>{p.need > 0 ? `Batters need ${p.need}` : 'Target reached'}</strong></div>
      <div className="bowl-row" aria-label="Length (keys 1-5)">{LENGTHS.map(([v, t], i) => <button key={v} className={p.pick.length === v ? 'on' : ''} onClick={() => set('length', v)}>{t}<kbd>{i + 1}</kbd></button>)}</div>
      <div className="bowl-row" aria-label="Line (keys Z X C V)">{LINES.map(([v, t], i) => <button key={v} className={p.pick.line === v ? 'on' : ''} onClick={() => set('line', v)}>{t}<kbd>{'ZXCV'[i]}</kbd></button>)}</div>
      <div className="bowl-row" aria-label="Variation (keys A / D)"><button className={!p.pick.variation ? 'on' : ''} onClick={() => set('variation', undefined)}>Stock</button>{p.variations.map(v => <button key={v} className={p.pick.variation === v ? 'on' : ''} onClick={() => set('variation', v)}>{label(v)}</button>)}</div>
      <div className="bowl-row" aria-label="Field (from the next ball)">{(['auto', 'attack', 'defend'] as const).map(f => <button key={f} className={p.field === f ? 'on' : ''} onClick={() => p.setField(f)}>{f === 'auto' ? 'Field: auto' : f === 'attack' ? 'Attacking field' : 'Defensive field'}</button>)}</div>
      <button className="primary bowl-go" disabled={!p.ready} onClick={p.onBowl}>{p.ready ? 'Bowl' : 'Ball in play…'} <kbd>Space</kbd></button>
      <p className="bowl-last" role="status">{decisionText(p.last)}</p>
    </div>
  );
}
