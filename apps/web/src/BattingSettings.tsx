import { useEffect, useRef, useState } from 'react';
import { keyHint } from './BattingControls';
import { eventPressTime, type BattingBindings, type BattingInput, type ControlStyle } from './input/battingInput';
import { CONTROL_LABELS, controlLabel } from './input/battingLayout';
import { calibrationOffset, MAX_INPUT_OFFSET_MS, TAP_BEATS, TAP_PERIOD_MS, tapBeatIndex } from './input/battingCalibration';

const BINDING_LABELS: Record<keyof BattingBindings, string> = {
  up: 'Aim up', down: 'Aim down', left: 'Aim left', right: 'Aim right', moveLeft: 'Move left', moveRight: 'Move right',
  front: CONTROL_LABELS.front, back: CONTROL_LABELS.back, advance: CONTROL_LABELS.advance,
  leave: CONTROL_LABELS.leave, loft: CONTROL_LABELS.loft, run: CONTROL_LABELS.run, stop: CONTROL_LABELS.stop,
};

function TapCalibration({ onOffset }: { onOffset: (ms: number) => void }) {
  const [active, setActive] = useState(false);
  const [beat, setBeat] = useState(0);
  const [taps, setTaps] = useState(0);
  const [result, setResult] = useState<number | null | undefined>();
  const tapButton = useRef<HTMLButtonElement>(null);
  const session = useRef<{ start: number; samples: Map<number, number>; timers: number[] } | null>(null);
  const pointerTime = useRef<number | undefined>(undefined);

  useEffect(() => () => session.current?.timers.forEach(timer => window.clearTimeout(timer)), []);
  useEffect(() => { if (active) tapButton.current?.focus(); }, [active]);

  function start() {
    if (session.current) return;
    const start = performance.now() + 900;
    const samples = new Map<number, number>();
    const timers = Array.from({ length: TAP_BEATS }, (_, index) =>
      window.setTimeout(() => setBeat(index + 1), start + index * TAP_PERIOD_MS - performance.now()));
    timers.push(window.setTimeout(() => {
      const offset = calibrationOffset(start, [...samples.values()]);
      if (offset !== null) onOffset(offset);
      setResult(offset);
      setActive(false);
      session.current = null;
    }, start + (TAP_BEATS - 1) * TAP_PERIOD_MS + MAX_INPUT_OFFSET_MS + 1 - performance.now()));
    session.current = { start, samples, timers };
    setBeat(0);
    setTaps(0);
    setResult(undefined);
    setActive(true);
  }

  return <div className="bat-tap-calibration">
    <button type="button" aria-label="Start eight-beat calibration" onClick={start} disabled={active}>Calibrate input offset</button>
    {active && <>
      <p>Tap as the beat changes. Use touch, click, Enter, or Space.</p>
      <button type="button" ref={tapButton} aria-label="Tap on the beat" className="bat-tap-target"
        onPointerDown={event => { pointerTime.current = eventPressTime(event.timeStamp, performance.timeOrigin); }}
        onPointerCancel={() => { pointerTime.current = undefined; }}
        onClick={event => {
          const time = (event.detail === 0 ? undefined : pointerTime.current)
            ?? eventPressTime(event.timeStamp, performance.timeOrigin);
          pointerTime.current = undefined;
          const run = session.current;
          if (!run) return;
          const index = tapBeatIndex(run.start, time);
          if (index === null || run.samples.has(index)) return;
          run.samples.set(index, time);
          setTaps(run.samples.size);
        }}>
        <span key={beat} className={beat ? 'bat-tap-cue' : undefined}>{beat ? `Beat ${beat} / ${TAP_BEATS}` : 'Get ready'}</span>
      </button>
      <p role="status">{taps} / {TAP_BEATS} taps recorded</p>
    </>}
    {result !== undefined && <p role="status">{result === null
      ? 'One tap on each of the eight beats is needed. Try again.'
      : `Saved input offset: ${result} ms.`}</p>}
  </div>;
}

export type TimingRing = 'auto' | 'on' | 'off';
export function BattingSettings({ input, style, onStyle, offset, onOffset, learn, onLearn, ring, onRing, onEditLayout }: {
  input: BattingInput; style: ControlStyle; onStyle: (style: ControlStyle) => void; offset: number; onOffset: (ms: number) => void; onEditLayout: () => void;
  learn: boolean; onLearn: (on: boolean) => void; ring: TimingRing; onRing: (ring: TimingRing) => void;
}) {
  const [capture, setCapture] = useState<keyof BattingBindings | null>(null);
  const [message, setMessage] = useState('');
  const bindings = input.keyboardBindings;
  const label = (id: keyof BattingBindings) => id === 'front' || id === 'back' ? controlLabel(id, style) : BINDING_LABELS[id];
  return <section className="bat-settings" aria-labelledby="bat-settings-title">
    <h3 id="bat-settings-title">Controls</h3>
    <label>Batting style<select aria-label="Batting style" value={style} onChange={event => onStyle(event.target.value as ControlStyle)}>
      <option value="easy">Easy · Hit and Defend, footwork is automatic</option>
      <option value="pro">Pro · choose front or back foot</option>
    </select></label>
    <label>Timing ring<select aria-label="Timing ring" value={ring} onChange={event => onRing(event.target.value as TimingRing)}>
      <option value="auto">On Practice and Club</option>
      <option value="on">Always</option>
      <option value="off">Never</option>
    </select></label>
    <button type="button" aria-label="Edit batting layout" onClick={onEditLayout}>Edit batting layout</button>
    <label className="check"><input type="checkbox" checked={learn} onChange={event => onLearn(event.target.checked)} /> Learn my timing from my shots</label>
    <label className="bat-offset">Input offset <output>{offset > 0 ? '+' : ''}{offset} ms</output>
      <input type="range" min={-MAX_INPUT_OFFSET_MS} max={MAX_INPUT_OFFSET_MS} aria-label="Input offset"
        value={offset} onChange={event => onOffset(event.currentTarget.valueAsNumber)} />
    </label>
    <TapCalibration onOffset={onOffset} />
    <details>
      <summary>Keyboard bindings</summary>
      <p>Choose an action, then press its new key. Shared keys swap actions. Esc cancels.</p>
      <div className="bat-bindings">
        {(Object.keys(BINDING_LABELS) as (keyof BattingBindings)[]).map(id => <button type="button" key={id}
          aria-label={`Rebind ${label(id)}, current key ${keyHint(bindings[id])}`}
          aria-pressed={capture === id}
          onClick={() => { setCapture(id); setMessage(`Press a key for ${label(id)}.`); }}
          onBlur={() => { if (capture === id) { setCapture(null); setMessage(''); } }}
          onKeyDown={event => {
            if (capture !== id || event.code === 'Tab') return;
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            if (event.code === 'Escape') {
              setCapture(null);
              setMessage('Rebinding cancelled.');
            } else if (event.ctrlKey || event.metaKey || event.altKey || !input.rebind(id, event.code)) {
              setMessage('Choose a different key.');
            } else {
              setCapture(null);
              setMessage(`${label(id)} bound to ${keyHint(input.keyboardBindings[id])}.`);
            }
          }}><span>{label(id)}</span><kbd>{capture === id ? 'Press key' : keyHint(bindings[id])}</kbd></button>)}
      </div>
      <p role="status">{message}</p>
    </details>
  </section>;
}
