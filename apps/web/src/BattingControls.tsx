import { memo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { GameSnapshot } from '../../../packages/cricket';
import { canLeave } from '../../../packages/cricket/manualStroke';
import { LOFT_CONFIDENCE } from '../../../packages/cricket/confidence';
import { manualTimingMeter, MANUAL_WIND_UP_MS } from '../../../packages/cricket/timing';
import { eventPressTime, gamepadHint, type BattingButton, type BattingInput } from './input/battingInput';
import {
  CONTROL_LABELS, CONTROL_SIZES, MAX_CONTROL_SIZE, MIN_CONTROL_SIZE, moveControl,
  resetBattingLayout, resizeControl, type BattingLayout, type LayoutControl,
} from './input/battingLayout';

const SHOTS: BattingButton[] = ['loft', 'advance', 'front', 'back', 'leave'];
const RUNNING: BattingButton[] = ['run', 'stop'];
const KEY_LABELS: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift',
};
export const keyHint = (code: string): string => KEY_LABELS[code] ?? code.replace(/^(Key|Digit)/, '');
const percent = (value: number) => `${value * 100}%`;

function placementStyle(layout: BattingLayout, id: LayoutControl): CSSProperties {
  const { x, y, size } = layout[id] ?? {};
  return {
    '--control-size': `${size ?? CONTROL_SIZES[id]}px`,
    ...(x !== undefined && y !== undefined ? {
      inset: 'auto',
      left: `calc((100% - var(--control-size)) * ${x})`,
      top: `calc((100% - var(--control-size)) * ${y})`,
    } : {}),
  } as CSSProperties;
}

function ShotControl({ input, id, layout, confidence }: { input: BattingInput; id: BattingButton; layout: BattingLayout; confidence?: number }) {
  const pending = useRef<{ time: number; pointer: number } | null>(null);
  const loft = id === 'loft' ? input.loft : undefined;
  // Loft carries the batter's confidence as a ring (the confidence bar over the batter was removed): green once lofted
  // shots are safe (LOFT_CONFIDENCE), amber below.
  const ring = id === 'loft' && confidence !== undefined
    ? { '--confidence': `${Math.round(confidence * 100)}%`, '--confidence-colour': confidence >= LOFT_CONFIDENCE ? '#5fe08a' : '#f0b54a' } : {};
  return <button type="button" className={`bat-control${id === 'loft' && confidence !== undefined ? ' with-confidence' : ''}`} data-control={id}
    style={{ ...placementStyle(layout, id), ...ring } as CSSProperties}
    aria-label={CONTROL_LABELS[id] + (id === 'loft' && confidence !== undefined ? `, batter confidence ${Math.round(confidence * 100)}%` : '')} aria-pressed={loft}
    onPointerDown={event => {
      if (event.button === 0) {
        pending.current = { time: eventPressTime(event.timeStamp, performance.timeOrigin), pointer: event.pointerId };
      }
    }}
    onPointerCancel={event => { if (pending.current?.pointer === event.pointerId) pending.current = null; }}
    onClick={event => {
      const keyboard = event.detail === 0;
      const time = (keyboard ? undefined : pending.current?.time) ?? eventPressTime(event.timeStamp, performance.timeOrigin);
      pending.current = null;
      input.press(id, time, keyboard ? 'keyboard' : 'pointer');
    }}>
    <span>{CONTROL_LABELS[id]}{loft !== undefined && <small>{loft ? 'On' : 'Off'}</small>}</span>
    <kbd className={input.lastDevice === 'gamepad' ? 'pad-hint' : undefined}>
      {input.lastDevice === 'gamepad' ? gamepadHint(id) : keyHint(input.keyboardBindings[id])}
    </kbd>
  </button>;
}

function Joystick({ input, layout }: { input: BattingInput; layout: BattingLayout }) {
  const pointer = useRef<number | null>(null);
  const [, redraw] = useState(0);
  function aim(event: PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) * 2 / rect.width - 1;
    const y = 1 - (event.clientY - rect.top) * 2 / rect.height;
    const length = Math.hypot(x, y);
    const scale = length < 0.18 ? 0 : 1 / Math.max(length, 1);
    input.setJoystick(x * scale, y * scale);
    redraw(value => value + 1);
  }
  const { x, y } = input.aim;
  const range = 27 / Math.max(1, Math.hypot(x, y));
  const keys = input.keyboardBindings;
  return <button type="button" className="bat-control bat-joystick" data-control="aim" style={placementStyle(layout, 'aim')}
    aria-label={`Direction joystick, ${input.direction.sector.replace('-', ' ')}. Activate to centre`}
    title={input.lastDevice === 'gamepad' ? 'Left stick or D-pad to aim' : `Aim: ${[keys.up, keys.left, keys.down, keys.right].map(keyHint).join(' ')}`}
    onPointerDown={event => {
      if (event.button !== 0 || pointer.current !== null) return;
      pointer.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      aim(event);
    }}
    onPointerMove={event => { if (pointer.current === event.pointerId) aim(event); }}
    onPointerUp={event => { if (pointer.current === event.pointerId) aim(event); }}
    onLostPointerCapture={event => { if (pointer.current === event.pointerId) pointer.current = null; }}
    onPointerCancel={event => {
      if (pointer.current !== event.pointerId) return;
      input.setJoystick(0, 0);
      redraw(value => value + 1);
    }}
    onClick={event => {
      if (event.detail !== 0) return;
      input.setJoystick(0, 0);
      input.lastDevice = 'keyboard';
      redraw(value => value + 1);
    }}>
    <span className="bat-joystick-axis" aria-hidden>▲</span>
    <span className="bat-joystick-knob" aria-hidden style={{ left: `${50 + x * range}%`, top: `${50 - y * range}%` }} />
    <span className="bat-joystick-caption" aria-hidden>{input.direction.sector.replace('-', ' ')}</span>
  </button>;
}

export function battingMeter(snapshot: GameSnapshot) {
  const manual = snapshot.manualBatting;
  if (!manual) return null;
  const arrival = (manual.arrival?.contact ?? 0) * 1000;
  const style = snapshot.bowling?.style === 'pace' ? 'pace' : 'spin';
  const bar = manualTimingMeter(snapshot.time * 1000, arrival, manual.offsetMs, manual.difficulty, style);
  const press = manual.timing && snapshot.timingError !== undefined
    ? manualTimingMeter(arrival - MANUAL_WIND_UP_MS - manual.offsetMs + snapshot.timingError * 1000,
      arrival, manual.offsetMs, manual.difficulty, style).marker : null;
  return { ...bar, press, marker: manual.arrival && snapshot.phase === 'bowling' && !manual.timing ? bar.marker : null };
}

/** `showTiming` false is the default since Sai found the timing bar distracting. The batter-confidence meter sat over the
 * batter on a phone and was removed too (Sai, 2026-12-19), so with timing off nothing is drawn. */
export function BattingMeters({ snapshot, marker, showTiming = true }: { snapshot: GameSnapshot; marker: Ref<HTMLElement>; showTiming?: boolean }) {
  const meter = battingMeter(snapshot);
  const manual = snapshot.manualBatting;
  if (!meter || !manual || !showTiming) return null;
  return <section className="bat-meters" aria-label="Batting meters">
    <div className="bat-meter-label"><span>Timing</span><span>{snapshot.stage === 'delivery' ? `${Math.round(snapshot.deliverySpeed * 3.6)} km/h` : ''}</span></div>
    <div className="bat-timing-track" role="img" aria-label={`Shot timing: green centre, yellow on either side, red at the ends${meter.press === null ? '' : ', shot marked'}`}>
      <span className="bat-timing-edge" style={{ left: percent(meter.edge[0]), right: percent(1 - meter.edge[1]) }} />
      <span className="bat-timing-good" style={{ left: percent(meter.good[0]), right: percent(1 - meter.good[1]) }} />
      <span className="bat-timing-perfect" style={{ left: percent(meter.perfect[0]), right: percent(1 - meter.perfect[1]) }} />
      <i ref={marker} className="bat-timing-cursor" />
      {meter.press !== null && <i className="bat-timing-press" style={{ left: percent(meter.press) }} />}
    </div>
  </section>;
}

export const BattingControls = memo(function BattingControls({ input, layout, canRun, runRisk, confidence }: {
  // BattingInput mutates in place. Compare a snapshot of its visible values too.
  controlsKey?: string; input: BattingInput; layout: BattingLayout; canRun: boolean; runRisk: ReactNode; confidence?: number;
}) {
  const shots = SHOTS.filter(id => id !== 'leave' || canLeave(input.format));
  return <div className="bat-control-layer" data-batting-controls role="group" aria-label="Manual batting controls">
    <Joystick input={input} layout={layout} />
    {[...shots, ...(canRun ? RUNNING : [])].map(id => <ShotControl key={id} id={id} input={input} layout={layout} confidence={id === 'loft' ? confidence : undefined} />)}
    {canRun && runRisk}
  </div>;
});

export function BattingLayoutEditor({ layout, onChange, onClose }: {
  layout: BattingLayout; onChange: (layout: BattingLayout) => void; onClose: () => void;
}) {
  const [selected, setSelected] = useState<LayoutControl>('front');
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);
  function move(button: HTMLButtonElement, id: LayoutControl, x: number, y: number) {
    const area = surface.current?.getBoundingClientRect();
    if (!area) return;
    const rect = button.getBoundingClientRect();
    onChange(moveControl(layout, id, (x - area.left) / Math.max(1, area.width - rect.width),
      (y - area.top) / Math.max(1, area.height - rect.height)));
  }
  return <div className="bat-layout-editor" role="dialog" aria-modal="true" aria-label="Edit batting layout">
    <div className="bat-control-layer" ref={surface}>
      {(['aim', ...SHOTS, ...RUNNING] as const).map(id => <button type="button" key={id} className="bat-control" data-control={id}
        aria-label={`Move ${CONTROL_LABELS[id]}`} aria-pressed={selected === id} style={placementStyle(layout, id)}
        onClick={() => setSelected(id)}
        onPointerDown={event => {
          if (event.button !== 0 || drag.current) return;
          setSelected(id);
          const rect = event.currentTarget.getBoundingClientRect();
          drag.current = { pointer: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (start?.pointer === event.pointerId) move(event.currentTarget, id, event.clientX - start.x, event.clientY - start.y);
        }}
        onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) drag.current = null; }}
        onKeyDown={event => {
          const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
          const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
          if (!dx && !dy) return;
          event.preventDefault();
          setSelected(id);
          const rect = event.currentTarget.getBoundingClientRect();
          move(event.currentTarget, id, rect.left + 8 * dx, rect.top + 8 * dy);
        }}>{id === 'aim' ? 'Aim' : CONTROL_LABELS[id]}</button>)}
    </div>
    <div className="bat-layout-toolbar">
      <h2>Edit batting layout</h2>
      <p>Drag a control or focus it and use the arrow keys.</p>
      <label>{CONTROL_LABELS[selected]} size <output>{layout[selected]?.size ?? CONTROL_SIZES[selected]} px</output>
        <input type="range" min={MIN_CONTROL_SIZE} max={MAX_CONTROL_SIZE}
          value={layout[selected]?.size ?? CONTROL_SIZES[selected]} aria-label={`${CONTROL_LABELS[selected]} size`}
          onChange={event => onChange(resizeControl(layout, selected, event.currentTarget.valueAsNumber))} />
      </label>
      <div><button type="button" aria-label="Reset batting layout" onClick={() => onChange(resetBattingLayout())}>Reset layout</button>
        <button type="button" aria-label="Finish editing batting layout" onClick={onClose}>Done</button></div>
    </div>
  </div>;
}
