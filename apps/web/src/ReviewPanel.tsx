/**
 * The review on the screen: the call on the field and the choice to ask, the third umpire's checks one after the other, and the answer.
 * Everything is read from the match (packages/cricket/review.ts). A check shows its result only when its time has come.
 */
import React, { useEffect, useRef } from 'react';
import { stepAt, stepsOf, type Review, type Step } from '../../../packages/cricket/review';

type Tone = 'red' | 'green' | 'amber' | 'plain';
export interface Row { step: Step; label: string; value: string; tone: Tone; state: 'waiting' | 'now' | 'done' }

const KIND = { lbw: 'LBW', caught: 'CAUGHT BEHIND', 'run-out': 'RUN OUT', stumped: 'STUMPED' } as const;
/** "12 cm" for a margin at the crease; never 0. */
const apart = (m: number) => `${Math.max(1, Math.round(Math.abs(m) * 100))} cm`;

/** What the board says to every check. `red` speaks for out, as on television. */
export function reviewRows(r: Pick<Review, 'stage' | 'clock' | 'appeal'>): Row[] {
  const a = r.appeal, now = r.stage === 'done' ? { index: 99, k: 1 } : r.stage === 'check' ? stepAt(a, r.clock) : { index: -1, k: 0 }, t = a.tracking;
  // The answer to a check comes when its picture has shown it.
  const told: Record<Step, number> = { 'no-ball': .7, edge: .82, pitching: .8, impact: .7, wickets: .74, line: .66 };
  return stepsOf(a).map(([step], i) => {
    const state = i < now.index || (i === now.index && now.k >= told[step]) ? 'done' : i === now.index ? 'now' : 'waiting';
    let label = '', value = '', tone: Tone = 'plain';
    if (step === 'no-ball') { label = 'FRONT FOOT'; value = 'FAIR BALL'; tone = 'plain'; }
    else if (step === 'edge') { label = 'EDGE DETECTOR'; value = a.bat ? 'BAT INVOLVED' : 'NO BAT'; tone = a.kind === 'caught' ? a.bat ? 'red' : 'green' : a.bat ? 'green' : 'red'; }
    else if (step === 'pitching') { label = 'PITCHING'; value = t!.pitching.toUpperCase(); tone = t!.pitching === 'outside leg' ? 'green' : 'red'; }
    else if (step === 'impact') { label = 'IMPACT'; value = t!.impact.toUpperCase(); tone = t!.impact === 'in line' ? 'red' : t!.impact === "umpire's call" ? 'amber' : a.strokeAttempted || t!.impact === 'outside leg' ? 'green' : 'red'; }
    else if (step === 'wickets') { label = 'WICKETS'; value = t!.wickets.toUpperCase(); tone = t!.wickets === 'hitting' ? 'red' : t!.wickets === 'missing' ? 'green' : 'amber'; }
    else { label = 'AT THE CREASE'; value = a.margin < 0 ? `SHORT BY ${apart(a.margin)}` : `HOME BY ${apart(a.margin)}`; tone = a.margin < 0 ? 'red' : 'green'; }
    return { step, label, value: state === 'done' ? value : '', tone: state === 'done' ? tone : 'plain', state };
  });
}

/** The sound picture: height of the wave at `x` (0 to 1 over the shown time). A bat is a short sharp spike, a pad a lower, wider one. */
export function wave(x: number, bat: boolean, pad: boolean): number {
  const hiss = (.035 + .02 * Math.sin(x * 31)) * Math.sin(x * 913 + 3 * Math.sin(x * 177)), burst = (at: number, wide: number, high: number) => high * Math.exp(-(((x - at) / wide) ** 2)) * Math.sin((x - at) * 640);
  return hiss + (bat ? burst(.56, .022, .95) : 0) + (pad ? burst(.62 + (bat ? .08 : 0), .038, .5) : 0);
}

function EdgeWave({ review }: { review: () => Review | null | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const el = canvas.current, c = el?.getContext('2d'), r = review();
      if (!el || !c || !r) return;
      const { step, k } = stepAt(r.appeal, r.clock), shown = step === 'edge' ? Math.min(1, k * 1.12) : 1, w = el.width, h = el.height;
      c.clearRect(0, 0, w, h);
      c.strokeStyle = 'rgba(120,190,255,.16)'; c.lineWidth = 1; c.beginPath(); for (let i = 1; i < 8; i++) { c.moveTo(i * w / 8, 0); c.lineTo(i * w / 8, h); } c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
      c.strokeStyle = '#f0c860'; c.lineWidth = 2.4; c.beginPath();
      for (let i = 0; i <= w * shown; i++) { const y = h / 2 - wave(i / w, r.appeal.bat, r.appeal.kind === 'lbw') * h * .46; if (i) c.lineTo(i, y); else c.moveTo(i, y); } c.stroke();
      if (shown < 1) { c.strokeStyle = '#ffffffcc'; c.lineWidth = 2; c.beginPath(); c.moveTo(w * shown, 0); c.lineTo(w * shown, h); c.stroke(); }
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [review]);
  return <canvas ref={canvas} width={440} height={96} className="rv-wave" aria-hidden="true"/>;
}

export function ReviewPanel(p: { review: Review; latest: () => Review | null | undefined; mine: boolean; asker: string; partner: string; onAsk: (take: boolean) => void; onSkip: () => void }) {
  const { review: r, mine } = p, a = r.appeal, kind = KIND[a.kind];
  if (r.stage === 'offer') {
    const left = Math.max(0, Math.ceil(r.limit - r.clock));
    if (!mine) return <section className="review-card thinking" role="status"><b>{a.onField ? 'OUT' : 'NOT OUT'}</b><span><strong>{p.asker} are asking for a review</strong><small>{kind} · the third umpire will look at it</small></span></section>;
    return <section className="review-card offer" role="alertdialog" aria-label={`${a.onField ? 'Given out' : 'Not out'}, ${kind}. Ask for a review?`}>
      <header><b className={a.onField ? 'out' : 'in'}>{a.onField ? 'GIVEN OUT' : 'NOT OUT'}</b><span>{kind}</span><i aria-label={`${left} seconds left`}>{left}</i></header>
      <p><b>{p.partner}:</b> “{r.advice === 'review it' ? (a.onField ? 'Review it. That did not look out to me.' : 'Ask! I think we have got this one.') : r.advice === 'leave it' ? (a.onField ? 'That looked out. Save the review.' : 'Leave it. That was not out.') : 'Hard to say. It is up to you.'}”</p>
      <div><button className="ask" onClick={() => p.onAsk(true)}>REVIEW <small>{r.left[r.by === 'batting' ? 'batting' : 'fielding']} left</small></button><button onClick={() => p.onAsk(false)}>{a.onField ? 'WALK OFF' : 'PLAY ON'}</button></div>
      <em style={{ width: `${Math.max(0, 1 - r.clock / r.limit) * 100}%` }}/>
    </section>;
  }
  const rows = reviewRows(r), edge = r.stage === 'check' && stepAt(a, r.clock).step === 'edge';
  return <>
    <aside className="review-board" aria-label="Third umpire"><header><b>{r.by === 'umpire' ? 'THIRD UMPIRE' : 'DECISION REVIEW'}</b><span>{kind}</span></header>
      {rows.map(row => <div key={row.step} className={`rv-row ${row.state} ${row.tone}`}><span>{row.label}</span><b>{row.value || (row.state === 'now' ? '· · ·' : '')}</b></div>)}
      <footer>{a.onField === null ? 'SENT UP BY THE UMPIRE' : `ON THE FIELD: ${a.onField ? 'OUT' : 'NOT OUT'}`}</footer>
    </aside>
    {edge && <EdgeWave review={p.latest}/>}
    {r.stage === 'check' && <button className="review-skip" onClick={p.onSkip}>Skip <kbd>K</kbd></button>}
    {r.stage === 'done' && <div className={`review-answer ${r.out ? 'out' : 'in'}`} role="status"><b>{r.out ? 'OUT' : 'NOT OUT'}</b><span>{r.by === 'umpire' ? 'THIRD UMPIRE' : r.verdict === 'overturned' ? 'DECISION OVERTURNED' : r.verdict === "umpire's call" ? "UMPIRE'S CALL · REVIEW KEPT" : `DECISION STANDS · ${r.left[r.by]} REVIEW${r.left[r.by] === 1 ? '' : 'S'} LEFT`}</span></div>}
  </>;
}
