/**
 * Lightweight spoken commentary from confirmed engine events (never from shot labels). Uses the browser's own speech
 * synthesis (on device, no network, no paid API). One line at a time: a more important line interrupts a less important
 * one, an equal or lesser line is dropped while one is playing, stale events are skipped, and the same phrase is never
 * said twice in a row.
 */
import type { GameEvent, GameSnapshot } from '../../../packages/cricket';

export type Speak = (text: string, onEnd: () => void) => void;
export type Cancel = () => void;

/** Higher wins. */
const PRIORITY = { verdict: 1, fielding: 2, boundary: 3, catch: 4, dismissal: 5 } as const;
type Kind = keyof typeof PRIORITY;

export const LINES: Record<string, readonly string[]> = {
  perfect: ['Beautifully timed!', 'Right off the middle!', 'Sweetly struck!'],
  clean: ['Nicely played.', 'Good contact.', 'Well hit.'],
  early: ['Through the shot a touch early.', 'Early on that one.'],
  late: ['A little late on it.', 'Played that one late.'],
  edge: ["That's a fine edge.", 'Off the edge!', 'Thick edge, that.'],
  defended: ['Solid defensive shot.', 'Well blocked.', 'Dead bat, nicely done.'],
  miss: ['Beaten by the delivery.', 'Swing and a miss!', 'Beaten all ends up.'],
  left: ['Left alone.', 'Watchful leave.'],
  fielder: ['Straight to the fielder.', 'Fielded well.', 'Right at the fielder.'],
  four: ["That's four!", 'Races away to the boundary!', 'Four runs!'],
  six: ["That's six!", 'Into the stands!', 'Huge! Six runs!'],
  caught: ['What a catch!', 'Taken! Great catch!', 'Caught! Well held.'],
  drop: ['Put down! A chance goes begging.', 'Dropped him!'],
  bowled: ['Clean bowled!', 'Timber! Bowled him!', 'Through the gate, bowled!'],
  lbw: ["That's plumb. Out, leg before!", 'Trapped in front! LBW.'],
  'run-out': ['Run out!', 'Short of the crease, run out!'],
  stumped: ['Stumped! Quick work by the keeper.'],
  'hit-wicket': ['Oh dear, hit wicket!'],
};

/** Events older than this (s of game time) are not spoken: the moment has passed. */
const STALE = 1.5;

export class Commentator {
  enabled = true;
  private speaking: Kind | null = null;
  private lastLine = '';
  private lastKey = '';
  private used = new Map<string, number>();
  private token = 0;

  constructor(private readonly speak: Speak, private readonly cancel: Cancel) {}

  /** Browser speech synthesis, or null when the browser has none. */
  static browser(): Commentator | null {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return null;
    let voice: SpeechSynthesisVoice | null = null;
    const pick = () => { const vs = synth.getVoices(); voice = vs.find(v => /en[-_](GB|AU|IN)/i.test(v.lang) && v.localService) ?? vs.find(v => /^en/i.test(v.lang) && v.localService) ?? vs.find(v => /^en/i.test(v.lang)) ?? null; };
    pick(); synth.addEventListener?.('voiceschanged', pick);
    return new Commentator((text, onEnd) => {
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.rate = 1.08; u.pitch = 1; u.volume = 0.9;
      u.onend = onEnd; u.onerror = onEnd;
      synth.speak(u);
    }, () => synth.cancel());
  }

  /** Feed one new authoritative event with the current snapshot. */
  onEvent(e: GameEvent, s: GameSnapshot): void {
    if (!this.enabled || s.time - e.t > STALE) return;
    switch (e.type) {
      case 'verdict': if (e.detail && e.detail !== 'tracking-lost') this.say('verdict', e.detail); break;
      case 'boundary': this.say('boundary', e.value === 6 ? 'six' : 'four'); break;
      case 'catch': break; // spoken with the dismissal (a catch is only a wicket once it is confirmed)
      case 'drop': this.say('catch', 'drop'); break;
      case 'dismissal': if (e.detail && LINES[e.detail]) this.say('dismissal', e.detail); break;
      case 'collect': {
        // A struck ball fielded cleanly soon after it left the bat, with the batters not running.
        const bat = [...(s.events ?? [])].reverse().find(x => x.type === 'bat');
        const fielder = s.fielders?.find(f => f.id === e.fielder);
        const running = (s.runners ?? []).some(r => r.state === 'running' || r.state === 'turning');
        if (bat && fielder && fielder.role === 'fielder' && e.t - bat.t < 2.5 && !running) this.say('fielding', 'fielder');
        break;
      }
      default: break;
    }
  }

  stop(): void { this.token++; this.speaking = null; try { this.cancel(); } catch { /* speech unavailable */ } }

  private say(kind: Kind, key: string): void {
    const lines = LINES[key];
    if (!lines?.length) return;
    // Leaves are routine: mention one, then stay quiet until something else has been said.
    if (key === 'left' && this.lastKey === 'left') return;
    if (this.speaking !== null) {
      if (PRIORITY[kind] <= PRIORITY[this.speaking]) return;
      this.stop();
    }
    // Rotate through the variants; never the same phrase twice in a row.
    const n = this.used.get(key) ?? 0;
    let line = lines[n % lines.length];
    if (line === this.lastLine && lines.length > 1) line = lines[(n + 1) % lines.length];
    this.used.set(key, n + 1);
    this.lastLine = line;
    this.lastKey = key;
    this.speaking = kind;
    const token = ++this.token;
    const done = () => { if (token === this.token) this.speaking = null; };
    try { this.speak(line, done); } catch { this.speaking = null; return; }
    // Some speech engines never report the end (no voice installed, background tab): free the slot after the
    // line's expected length so commentary cannot fall silent for the rest of the session.
    setTimeout(done, Math.min(5000, 900 + line.length * 75));
  }
}
