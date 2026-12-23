import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { GameSnapshot } from '../../../packages/cricket';
import { canLeave, type DirectionSector } from '../../../packages/cricket/manualStroke';
import { idealLine } from '../../../packages/cricket/stroke';
import { SIDE_STEP } from '../../../packages/cricket/config';
import { LOFT_CONFIDENCE } from '../../../packages/cricket/confidence';
import { manualTimingMeter, MANUAL_WIND_UP_MS, settledEase, timingWindows } from '../../../packages/cricket/timing';
import { eventPressTime, gamepadHint, type BattingButton, type BattingInput, type ControlStyle } from './input/battingInput';
import { aimCovered, type MapDot } from './input/fieldMap';
import {
  controlLabel, controlSize, MAX_CONTROL_SIZE, MIN_CONTROL_SIZE, moveControl,
  resetBattingLayout, resizeControl, type BattingLayout, type LayoutControl,
} from './input/battingLayout';

const SHOTS: BattingButton[] = ['loft', 'advance', 'front', 'back', 'leave'];
/** Easy has no Leave button: Defend covers it (the Leave key still works). */
const shotButtons = (style: ControlStyle) => SHOTS.filter(id => id !== 'leave' || style === 'pro');
const RUNNING: BattingButton[] = ['run', 'stop'];
const KEY_LABELS: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift',
};
export const keyHint = (code: string): string => KEY_LABELS[code] ?? code.replace(/^(Key|Digit)/, '');
const percent = (value: number) => `${value * 100}%`;

function placementStyle(layout: BattingLayout, id: LayoutControl, style: ControlStyle): CSSProperties {
  const { x, y, size } = layout[id] ?? {};
  return {
    '--control-size': `${size ?? controlSize(id, style)}px`,
    ...(x !== undefined && y !== undefined ? {
      inset: 'auto',
      left: `calc((100% - var(--control-size)) * ${x})`,
      top: `calc((100% - var(--control-size)) * ${y})`,
    } : {}),
  } as CSSProperties;
}

const RUN_GUARD_MS = 300;

/** One drawn sign per button, so it is found without reading. */
const ICONS: Record<BattingButton, ReactNode> = {
  front: <><path d="M6.2 20.6 3.4 17.8l9.3-9.9c.8-.8 2-.9 2.8-.1l.7.7c.8.8.7 2-.1 2.8z" fill="currentColor" /><path d="m15.6 8.4 4-4" /><circle cx="6.2" cy="6.6" r="2.3" fill="currentColor" stroke="none" /></>,
  back: <path d="M12 3.2 19 5.6v5.6c0 4.6-3 7.9-7 9.6-4-1.700-7-5-7-9.600V5.600z M12 7.500v9" />,
  loft: <><path d="M3.500 19.500C6 10.500 11 5.500 18.500 5" /><path d="m14.500 2.700 4.600 2.200-2.600 4.300" /><path d="M3.500 20.500h6" /></>,
  advance: <><path d="m6 17.500 6-5.500-6-5.500" /><path d="m12.500 17.500 6-5.500-6-5.500" /></>,
  leave: <><circle cx="12" cy="12" r="8" /><path d="m6.500 17.500 11-11" /></>,
  run: <><circle cx="14.800" cy="4.600" r="1.900" fill="currentColor" stroke="none" /><path d="m13 8.500-3.500 4 3.800 2.700-1.300 5.300M9.500 12.500 6 14M13 8.500 9.300 7.600 6.700 10M13 8.500l3 3 3-.7M10 16l-3 4.200" /></>,
  stop: <path d="M8 11V5.700a1.300 1.300 0 0 1 2.600 0V10M10.600 10V4.300a1.300 1.300 0 0 1 2.600 0V10M13.200 10V5.300a1.300 1.300 0 0 1 2.600 0V12M15.800 11V8a1.300 1.300 0 0 1 2.600 0v6c0 4-2.600 6.800-6.200 6.800-2.700 0-4.300-1.300-5.500-3.600L4.300 13a1.300 1.300 0 0 1 2.300-1.300L8 13.800" />,
};
const Icon = ({ id }: { id: BattingButton }) => <svg className="bat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[id]}</svg>;

function ShotControl({ input, id, layout, confidence }: { input: BattingInput; id: BattingButton; layout: BattingLayout; confidence?: number }) {
  const label = controlLabel(id, input.style);
  // Run and Stop appear under the thumb that has just played the shot: ignore a second tap meant for the shot.
  const [shown] = useState(() => performance.now());
  const running = id === 'run' || id === 'stop';
  const loft = id === 'loft' ? input.loft : undefined;
  // Loft carries the batter's confidence as a ring (the confidence bar over the batter was removed): brass once lofted
  // shots are safe (LOFT_CONFIDENCE), grey below.
  const ring = id === 'loft' && confidence !== undefined
    ? { '--confidence': `${Math.round(confidence * 100)}%`, '--confidence-colour': confidence >= LOFT_CONFIDENCE ? '#ffc91f' : '#8f9bd0' } : {};
  return <button type="button" className={`bat-control${id === 'loft' && confidence !== undefined ? ' with-confidence' : ''}`} data-control={id}
    style={{ ...placementStyle(layout, id, input.style), ...ring } as CSSProperties}
    aria-label={label + (id === 'loft' && confidence !== undefined ? `, batter confidence ${Math.round(confidence * 100)}%` : '')} aria-pressed={loft}
    onPointerDown={event => {
      if (event.button === 0) {
        const time = eventPressTime(event.timeStamp, performance.timeOrigin);
        if (running && time - shown < RUN_GUARD_MS) return;
        if (event.pointerType === 'touch') navigator.vibrate?.(8);
        // On touch-down, as in other cricket games. Waiting for the finger to lift started the stroke late.
        input.press(id, time, 'pointer');
      }
    }}
    onClick={event => {
      if (event.detail === 0) input.press(id, eventPressTime(event.timeStamp, performance.timeOrigin), 'keyboard');
    }}>
    <Icon id={id} />
    <span>{label}{loft !== undefined && <small>{loft ? 'On' : 'Off'}</small>}</span>
    <kbd className={input.lastDevice === 'gamepad' ? 'pad-hint' : undefined}>
      {input.lastDevice === 'gamepad' ? gamepadHint(id) : keyHint(input.keyboardBindings[id])}
    </kbd>
  </button>;
}

/** The stick's rim: four arrows, and a lit arc on the aimed side (amber when a fielder stands there). The field itself is
 * on the round map in the corner (FieldRadar). */
function StickRim({ aim, covered }: { aim: MapDot; covered: boolean }) {
  const aimed = Math.hypot(aim.x, aim.y) > 0, turn = Math.atan2(aim.x, aim.y) * 180 / Math.PI;
  return <svg className="bat-stick-rim" viewBox="-50 -50 100 100" aria-hidden>
    {[0, 90, 180, 270].map(a => <path key={a} d="M-3.200-38.500 0-41.700 3.200-38.500" transform={`rotate(${a})`} />)}
    {aimed && <path className={covered ? 'lit covered' : 'lit'} d="M-17.800-43.200A46.700 46.700 0 0 1 17.800-43.200" transform={`rotate(${turn})`} />}
  </svg>;
}

const REGIONS: Record<DirectionSector, string> = {
  straight: 'Straight', cover: 'Cover', off: 'Point', 'back-off': 'Third man', back: 'Behind',
  'fine-leg': 'Fine leg', leg: 'Square leg', on: 'Mid-wicket',
};

function Joystick({ input, layout, field }: { input: BattingInput; layout: BattingLayout; field: readonly MapDot[] }) {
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
  return <button type="button" className="bat-control bat-joystick" data-control="aim" style={placementStyle(layout, 'aim', input.style)}
    aria-label={`Direction joystick, ${REGIONS[input.direction.sector]}${aimCovered(field, input.aim) ? ', fielder there' : ''}. Activate to centre`}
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
    <StickRim aim={input.aim} covered={aimCovered(field, input.aim)} />
    <span className="bat-joystick-knob" aria-hidden style={{ left: `${50 + x * range}%`, top: `${50 - y * range}%` }} />
    {(x !== 0 || y !== 0) && <span className="bat-joystick-caption" aria-hidden>{REGIONS[input.direction.sector]}</span>}
  </button>;
}

/** Hold a side to move the batter across his crease; the finger may slide from one side to the other. */
function MoveControl({ input, layout }: { input: BattingInput; layout: BattingLayout }) {
  const pointer = useRef<number | null>(null), [way, setWay] = useState(0);
  const go = (next: number) => { input.setMove(next); setWay(next); };
  const side = (event: PointerEvent<HTMLElement>) => { const r = event.currentTarget.getBoundingClientRect(); return event.clientX < r.left + r.width / 2 ? -1 : 1; };
  const end = (event: PointerEvent<HTMLElement>) => { if (pointer.current === event.pointerId) { pointer.current = null; go(0); } };
  useEffect(() => () => input.setMove(0), [input]);
  const keys = input.keyboardBindings, pad = input.lastDevice === 'gamepad';
  return <div className="bat-control bat-move" data-control="move" data-way={way || undefined} role="group" aria-label="Move the batter: hold left or right"
    style={placementStyle(layout, 'move', input.style)}
    onPointerDown={event => {
      if (event.button !== 0 || pointer.current !== null) return;
      pointer.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      go(side(event));
    }}
    onPointerMove={event => { if (pointer.current === event.pointerId && side(event) !== way) go(side(event)); }}
    onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
    <svg viewBox="0 0 24 24" aria-hidden><path d="M15 5.500 8.500 12l6.500 6.500" /></svg>
    <span>Move{<kbd className={pad ? 'pad-hint' : undefined}>{pad ? 'R stick' : `${keyHint(keys.moveLeft)} ${keyHint(keys.moveRight)}`}</kbd>}</span>
    <svg viewBox="0 0 24 24" aria-hidden><path d="M9 5.500 15.500 12 9 18.500" /></svg>
  </div>;
}

/** Which way to move for the aimed stroke once the ball is on its way: -1 the screen's left, 1 its right, 0 stay. */
export function stepToward(s: GameSnapshot, angle: number, hand: 'left' | 'right'): number {
  const m = s.manualBatting;
  if (!m?.arrival || m.timing || m.leftBall || s.stage !== 'delivery') return 0;
  const h = hand === 'left' ? -1 : 1, gap = (m.arrival.x - m.shift) * h - idealLine(angle), way = Math.sign(gap) * h;
  return Math.abs(gap) < .14 || way * m.shift > SIDE_STEP.reach - .03 ? 0 : way;
}

export function battingMeter(snapshot: GameSnapshot) {
  const manual = snapshot.manualBatting;
  if (!manual) return null;
  const arrival = (manual.arrival?.contact ?? 0) * 1000;
  const style = snapshot.bowling?.style === 'pace' ? 'pace' : 'spin';
  const ease = settledEase(manual.confidence), bar = manualTimingMeter(snapshot.time * 1000, arrival, manual.offsetMs, manual.difficulty, style, ease);
  const press = manual.timing && snapshot.timingError !== undefined
    ? manualTimingMeter(arrival - MANUAL_WIND_UP_MS - manual.offsetMs + snapshot.timingError * 1000,
      arrival, manual.offsetMs, manual.difficulty, style, ease).marker : null;
  return { ...bar, press, marker: manual.arrival && snapshot.phase === 'bowling' && !manual.timing ? bar.marker : null };
}

/** When to press for this ball, for the ring that closes on it. Null when there is nothing to time. */
export function pressMoment(s: GameSnapshot): { due: number; perfect: number } | null {
  const m = s.manualBatting;
  if (!m?.arrival || m.timing || m.leftBall) return null;
  return { due: m.arrival.contact - (MANUAL_WIND_UP_MS + m.offsetMs) / 1000, perfect: Math.max(45, timingWindows(m.difficulty, settledEase(m.confidence)).perfect) / 1000 }; // a shorter flash is not seen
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

export const BattingControls = memo(function BattingControls({ input, layout, canRun, live, field, runRisk, confidence }: {
  // BattingInput mutates in place. Compare a snapshot of its visible values too.
  controlsKey?: string; input: BattingInput; layout: BattingLayout; canRun: boolean; live: boolean; field: readonly MapDot[]; runRisk: ReactNode; confidence?: number;
}) {
  const shots = shotButtons(input.style).filter(id => id !== 'leave' || canLeave(input.format));
  return <div className="bat-control-layer" data-batting-controls data-style={input.style} data-live={live || undefined} role="group" aria-label="Manual batting controls">
    <Joystick input={input} layout={layout} field={field} />
    {!canRun && <MoveControl input={input} layout={layout} />}
    {/* Once the ball is hit the shot is over: running takes the shot buttons' place. */}
    {(canRun ? RUNNING : shots).map(id => <ShotControl key={id} id={id} input={input} layout={layout} confidence={id === 'loft' ? confidence : undefined} />)}
    {canRun && runRisk}
  </div>;
});

export function BattingLayoutEditor({ layout, style, onChange, onClose }: {
  layout: BattingLayout; style: ControlStyle; onChange: (layout: BattingLayout) => void; onClose: () => void;
}) {
  const [selected, setSelected] = useState<LayoutControl>('front');
  const [group, setGroup] = useState<'shots' | 'running'>('shots');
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
    <div className="bat-control-layer" data-style={style} ref={surface}>
      {(['aim', 'move', ...(group === 'shots' ? shotButtons(style) : RUNNING)] as const).map(id => <button type="button" key={id} className="bat-control" data-control={id}
        aria-label={`Move ${controlLabel(id, style)}`} aria-pressed={selected === id} style={placementStyle(layout, id, style)}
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
        }}>{id === 'aim' ? 'Aim' : controlLabel(id, style)}</button>)}
    </div>
    <div className="bat-layout-toolbar">
      <h2>Edit batting layout</h2>
      <p>Drag a control or focus it and use the arrow keys.</p>
      <button type="button" onClick={() => { setGroup(group === 'shots' ? 'running' : 'shots'); setSelected(group === 'shots' ? 'run' : 'front'); }}>
        {group === 'shots' ? 'Show running buttons' : 'Show shot buttons'}</button>
      <label>{controlLabel(selected, style)} size <output>{layout[selected]?.size ?? controlSize(selected, style)} px</output>
        <input type="range" min={MIN_CONTROL_SIZE} max={MAX_CONTROL_SIZE}
          value={layout[selected]?.size ?? controlSize(selected, style)} aria-label={`${controlLabel(selected, style)} size`}
          onChange={event => onChange(resizeControl(layout, selected, event.currentTarget.valueAsNumber))} />
      </label>
      <div><button type="button" aria-label="Reset batting layout" onClick={() => onChange(resetBattingLayout())}>Reset layout</button>
        <button type="button" aria-label="Finish editing batting layout" onClick={onClose}>Done</button></div>
    </div>
  </div>;
}
