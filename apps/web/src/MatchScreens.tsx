/** The screens around a whole match: the toss, the break between innings and the final card (fullMatch.ts). */
import { useEffect, useRef, useState } from 'react';
import { battingSide, matchResult, other, targetNow, teamOf, toss, type Coin, type FullMatch, type InningsLine, type Side } from './fullMatch';
import { oversLabel, type MatchOvers } from './matchLength';

const FLIP_MS = 1500;
const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

export function TossCard(p: { seed: number; overs: MatchOvers; reducedMotion: boolean; onFirst: (first: Side) => void; onBack: () => void }) {
  const [call, setCall] = useState<Coin | null>(null), [landed, setLanded] = useState(false), choices = useRef<HTMLDivElement>(null);
  const result = call && toss(p.seed, call);
  useEffect(() => {
    if (!call) return;
    const id = setTimeout(() => setLanded(true), p.reducedMotion ? 200 : FLIP_MS);
    return () => clearTimeout(id);
  }, [call, p.reducedMotion]);
  useEffect(() => { if (landed) choices.current?.querySelector('button')?.focus(); }, [landed]);
  return <section className="menu-card toss-card panel-enter">
    <div className="eyebrow">{teamOf('you').name} V {teamOf('them').name} · {oversLabel(p.overs).toUpperCase()} A SIDE</div>
    <h2>{!result || !landed ? 'The toss.' : result.won ? 'You won the toss.' : `${teamOf('them').name} won the toss.`}</h2>
    <div className={`coin ${call ? landed ? `down ${result!.coin}` : `up ${result!.coin}` : ''}`} aria-hidden><i className="heads">C</i><i className="tails"><b /><b /><b /></i></div>
    {!call && <><p className="note">Call it while the coin is in the air.</p><div className="choice-row"><button className="primary" onClick={() => setCall('heads')}>Heads</button><button className="primary" onClick={() => setCall('tails')}>Tails</button></div></>}
    {call && <p className="note" role="status">{landed ? `You called ${call}. It is ${result!.coin}.${result!.won ? ' What will you do?' : ` They ${result!.theirs === 'bat' ? 'bat' : 'bowl'} first.`}` : `You called ${call}…`}</p>}
    {landed && result && <div className="choice-row" ref={choices}>{result.won
      ? <><button className="primary" onClick={() => p.onFirst('you')}>Bat first</button><button className="primary" onClick={() => p.onFirst('them')}>Bowl first</button></>
      : <button className="primary" onClick={() => p.onFirst(result.theirs === 'bat' ? 'them' : 'you')}>{result.theirs === 'bat' ? 'Take the field' : 'Go out to bat'} <span>→</span></button>}</div>}
    <button className="text-button" onClick={p.onBack}>← Change setup</button>
  </section>;
}

function Line({ side, line, won }: { side: Side; line: InningsLine; won?: boolean }) {
  return <div className={`innings-line${won ? ' won' : ''}`}><i className={`badge ${side}`} aria-hidden>{teamOf(side).name[0]}</i><span><strong>{teamOf(side).name}</strong><small>{line.best || 'No runs off the bat'}</small></span><b>{line.runs}<em>/{line.wickets}</em></b><small className="ov">{overs(line.balls)} ov</small></div>;
}

export function BreakCard(p: { match: FullMatch; overs: MatchOvers; onStart: () => void; onLeave: () => void }) {
  const line = p.match.done!, batting = battingSide(p.match), target = targetNow(p.match);
  return <section className="menu-card break-card panel-enter">
    <div className="eyebrow">INNINGS BREAK</div>
    <h2>{batting === 'you' ? `You need ${target} to win.` : `Defend ${line.runs}.`}</h2>
    <Line side={p.match.first} line={line} />
    {p.overs > 1 && <ol className="result-overs" aria-label="Runs in each over">{line.overs.map((o, i) => <li key={i} className={o.wickets ? 'w' : ''}><span className="tiny">OV {i + 1}</span><strong>{o.runs}</strong>{o.wickets > 0 && <small>{o.wickets}W</small>}</li>)}</ol>}
    <p className="note">{batting === 'you' ? `${target} in ${oversLabel(p.overs)}: ${(target / p.overs).toFixed(1)} an over.` : `${teamOf('them').name} need ${target} in ${oversLabel(p.overs)}. You choose every ball.`}</p>
    <button className="primary" autoFocus onClick={p.onStart}>{batting === 'you' ? 'Start the chase' : 'Take the field'} <span>→</span></button>
    <button className="text-button" onClick={p.onLeave}>Return to ground · the match is saved</button>
  </section>;
}

export function FullResult(p: { match: FullMatch; second: InningsLine; onAgain: () => void; onLeave: () => void }) {
  const { winner, text } = matchResult(p.match, p.second), chasing = other(p.match.first);
  return <section className="menu-card results full-result panel-enter">
    <div className="eyebrow">MATCH COMPLETE</div>
    <h2>{winner === 'you' ? 'You won the match.' : winner ? 'Beaten this time.' : 'Nothing between them.'}</h2>
    <p className="match-text" role="status">{text}</p>
    <Line side={p.match.first} line={p.match.done!} won={winner === p.match.first} />
    <Line side={chasing} line={p.second} won={winner === chasing} />
    <button className="primary" onClick={p.onAgain}>Play again <span>↗</span></button>
    <button className="text-button" onClick={p.onLeave}>Return to ground</button>
  </section>;
}
