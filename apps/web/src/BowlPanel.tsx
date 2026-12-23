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
const FIELDS: readonly (readonly [FieldKind, string])[] = [['auto', 'Auto'], ['attack', 'Attack'], ['defend', 'Defend']];

/** The pitch seen from behind the batter: tap where the ball should land. The batter's end is at the bottom. */
function PitchPicker({ pick, setPick, leftHanded }: { pick: BowlRequest; setPick: (f: (p: BowlRequest) => BowlRequest) => void; leftHanded: boolean }) {
  // Off side is on the right for a right-handed batter seen from behind.
  const lines = leftHanded ? LINES : [...LINES].reverse(), lengths = [...LENGTHS].reverse();
  return <div className={`pitch-picker ${leftHanded ? 'left-handed' : ''}`} role="group" aria-label="Where the ball lands (keys 1-5 length, Z X C V line)">
    {lengths.map(([length, name]) => <div key={length} className="pitch-row">
      <span aria-hidden>{name}</span>
      {lines.map(([line, lineName]) => {
        const on = pick.length === length && pick.line === line;
        return <button key={line} className={on ? 'on' : ''} aria-pressed={on} aria-label={`${name}, ${lineName.toLowerCase()}`} onClick={() => setPick(o => ({ ...o, length, line }))} />;
      })}
    </div>)}
    <i className="pitch-stumps" aria-hidden />
  </div>;
}

export function BowlPanel(p: { pick: BowlRequest; setPick: (f: (p: BowlRequest) => BowlRequest) => void; variations: string[]; ready: boolean; onBowl: () => void; last: AiDecision | null; need: number; balls: number; field: FieldKind; setField: (f: FieldKind) => void; leftHanded: boolean }) {
  const set = (k: keyof BowlRequest, v: string | undefined) => p.setPick(o => ({ ...o, [k]: v }));
  const at = (list: readonly (readonly [string, string])[], v?: string) => list.find(([id]) => id === v)?.[1];
  return (
    <div className={`bowl-panel ${p.ready ? '' : 'waiting'}`} role="group" aria-label="Your next delivery">
      <div className="bowl-aim">
        <strong className="bowl-pick">{at(LENGTHS, p.pick.length) ?? 'Any length'}<small>{at(LINES, p.pick.line) ?? 'any line'}</small></strong>
        <PitchPicker pick={p.pick} setPick={p.setPick} leftHanded={p.leftHanded} />
      </div>
      <div className="bowl-choices">
        <p className="bowl-last" role="status">{decisionText(p.last)}</p>
        <div className="bowl-row bowl-field" role="group" aria-label="Field (from the next ball)"><span className="tiny">FIELD</span>{FIELDS.map(([f, t]) => <button key={f} className={p.field === f ? 'on' : ''} aria-pressed={p.field === f} onClick={() => p.setField(f)}>{t}</button>)}</div>
        <div className="bowl-row bowl-type" role="group" aria-label="Variation (keys A / D)"><span className="tiny">BALL</span><button className={!p.pick.variation ? 'on' : ''} aria-pressed={!p.pick.variation} onClick={() => set('variation', undefined)}>Stock</button>{p.variations.map(v => <button key={v} className={p.pick.variation === v ? 'on' : ''} aria-pressed={p.pick.variation === v} onClick={() => set('variation', v)}>{label(v)}</button>)}</div>
      </div>
      <button className="bowl-go" disabled={!p.ready} onClick={p.onBowl}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="15" cy="9" r="5.6" fill="#8e2f2a" stroke="#dcbf8a" /><path d="M12.300 5.500c1.500 1.800 4.200 5.200 5.400 7M3 20l4.500-4.500M2.500 14l3-3M8.500 21l3-3" /></svg>Bowl <kbd>Space</kbd></button>
    </div>
  );
}
