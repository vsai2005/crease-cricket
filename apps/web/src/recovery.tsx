import React from 'react';

/** Phones take the graphics memory back from a game in the background, and a driver can crash. Everything on the graphics
 *  card is gone then. The match is saved after every ball, so the game loads again and goes on, paused. */
const KEY = 'crease.recover', WINDOW_MS = 5 * 60_000, MAX_RELOADS = 2;
type Store = Pick<Storage, 'getItem' | 'setItem'>;
interface Recovery { resume: boolean; reloads: number[] }

function read(store: Store): Recovery {
  try {
    const r = JSON.parse(store.getItem(KEY) ?? 'null');
    return { resume: r?.resume === true, reloads: Array.isArray(r?.reloads) ? r.reloads.filter((t: unknown) => typeof t === 'number') : [] };
  } catch { return { resume: false, reloads: [] }; }
}

/** Note that the page is about to load again after lost graphics. False when that has just happened twice: another
 *  reload would only go round in a circle. */
export function planReload(store: Store, playing: boolean, now = Date.now()): boolean {
  const reloads = read(store).reloads.filter(t => now - t < WINDOW_MS && t <= now);
  if (reloads.length >= MAX_RELOADS) return false;
  try { store.setItem(KEY, JSON.stringify({ resume: playing, reloads: [...reloads, now] })); } catch { return false; }
  return true;
}

/** The page loads again because the player changed the time of day: back into the match if there is one. */
export function planSwitch(store: Store, playing: boolean): void {
  try { store.setItem(KEY, JSON.stringify({ ...read(store), resume: playing })); } catch { /* Not allowed: he starts at the lobby. */ }
}

/** Whether this page load should go straight back into the match (asked once). */
export function takeResume(store: Store): boolean {
  const r = read(store);
  if (r.resume) try { store.setItem(KEY, JSON.stringify({ ...r, resume: false })); } catch { /* Not allowed. */ }
  return r.resume;
}

/** Keeps the screen on while the player bats, bowls or stands in front of the camera. */
export class ScreenAwake {
  private lock: { release(): Promise<void>; released?: boolean } | null = null;
  private wanted = false;
  private asking = false;
  constructor(private readonly nav: Pick<Navigator, 'wakeLock'> | { wakeLock?: undefined } = navigator) {}

  /** Call again when the page is visible again: browsers let go of the screen while it is hidden. */
  async set(on: boolean): Promise<void> {
    this.wanted = on;
    if (!on) { const lock = this.lock; this.lock = null; await lock?.release().catch(() => undefined); return; }
    if (this.asking || (this.lock && !this.lock.released) || !this.nav.wakeLock) return;
    this.asking = true;
    // Refused with a low battery or in the background: the screen then follows the phone's own setting.
    const lock = await this.nav.wakeLock.request('screen').catch(() => null);
    this.asking = false;
    if (this.wanted) this.lock = lock; else await lock?.release().catch(() => undefined);
  }
}

export const restart = () => location.reload();

/** In place of a blank page. */
export function CrashScreen({ title = 'The game stopped.', text }: { title?: string; text: string }) {
  return <main className="crash"><section className="menu-card" role="alert">
    <div className="eyebrow">BAD LIGHT</div><h2>{title}</h2><p>{text}</p>
    <button className="primary" autoFocus onClick={restart}>Restart <span>↻</span></button>
  </section></main>;
}

export class CrashGuard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <CrashScreen text="Something went wrong in the game. Your match is saved up to the last ball." /> : this.props.children; }
}
