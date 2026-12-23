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
  perfect: ['Beautifully timed!', 'Right off the middle!', 'Sweetly struck!', 'Pure timing, that.', 'Out of the screws!'],
  clean: ['Nicely played.', 'Good contact.', 'Well hit.', 'Placed into the gap.', 'Tidy stroke.'],
  early: ['Through the shot a touch early.', 'Early on that one.'],
  late: ['A little late on it.', 'Played that one late.'],
  edge: ["That's a fine edge.", 'Off the edge!', 'Thick edge, that.', 'Squirted away off the edge.', 'Nicked it!'],
  defended: ['Solid defensive shot.', 'Well blocked.', 'Dead bat, nicely done.', 'Watchful defence.', 'Played with soft hands.'],
  miss: ['Beaten by the delivery.', 'Swing and a miss!', 'Beaten all ends up.', 'Past the outside edge!', 'Lovely delivery, beaten.'],
  left: ['Left alone.', 'Watchful leave.'],
  fielder: ['Straight to the fielder.', 'Fielded well.', 'Right at the fielder.'],
  four: ["That's four!", 'Races away to the boundary!', 'Four runs!', 'Too quick for the fielder, four!', 'Pierced the field, four!'],
  six: ["That's six!", 'Into the stands!', 'Huge! Six runs!', 'Out of the ground!', 'All the way, six!'],
  caught: ['What a catch!', 'Taken! Great catch!', 'Caught! Well held.', 'In the air... and taken!', 'Gone! Caught!'],
  drop: ['Put down! A chance goes begging.', 'Dropped him!'],
  bowled: ['Clean bowled!', 'Timber! Bowled him!', 'Through the gate, bowled!', 'Stumps shattered!', 'Knocked him over!'],
  lbw: ["That's plumb. Out, leg before!", 'Trapped in front! LBW.', 'Up goes the finger, LBW!'],
  'run-out': ['Run out!', 'Short of the crease, run out!', 'Caught short! Run out!'],
  stumped: ['Stumped! Quick work by the keeper.'],
  'hit-wicket': ['Oh dear, hit wicket!'],
  // Round 3: about the ball, the fielding and the chase (top games' commentary reacts to all three).
  yorkerDug: ['Dug out the yorker!', 'Jammed down on the yorker just in time.', 'Great yorker, kept out.'],
  slowerFooled: ['Done by the slower ball!', 'Through the shot too early, the slower one.', 'Clever change of pace.'],
  googly: ['The googly! He never read it.', 'Wrong one, and he missed it!', 'Turned the other way!'],
  bouncerDuck: ['Ducks under the bouncer.', 'Sways out of the way of that one.', 'Short, and wisely left.'],
  creaseDive: ['Dives for the crease!', 'Full stretch to make his ground!', 'Throws himself in!'],
  dive: ['Full-length dive!', 'Great effort in the field!', 'Throws himself at it!'],
  directHit: ['Direct hit! He is gone!', 'Bullseye! Run out!', 'One stump to aim at, and he hits it!'],
  skierTaken: ['Settles under it... and takes it!', 'Skied, and safely held in the deep!', 'Up, up... and taken!'],
  need: ['{n} needed off {b}.', 'They need {n} from {b}.', '{n} to win, {b} left.'],
  won: ["They've done it!", 'Target reached! What a finish!', 'Over the line!'],
  given: ['Up goes the finger! LBW.', 'Given! Leg before.', 'The umpire says out, LBW!'],
  asks: ['He is asking for the review!', 'They want another look at that.', 'Up goes the review!'],
  upstairs: ['That is going upstairs. This is close!', 'The umpire wants another look.', 'Close! Over to the third umpire.'],
  givenOut: ['Overturned! He has to go!', 'Three reds. That is out!'],
  saved: ['Overturned! He survives!', 'Not out! What a review that was.'],
  umpiresCall: ["Umpire's call. It stays with the decision on the field.", "So close. Umpire's call, and the review is kept."],
  stands: ['The decision stands, and the review is gone.', 'No change. The umpire had it right.'],
  homeOut: ['He is short! Out!', 'Just short of the line. He has to go!'],
  homeSafe: ['He is home! Not out.', 'Just in! What a close call.'],
  fifty: ['Fifty! And up goes the bat!', 'That is his half century. Well played!'],
  hundred: ['A hundred! What an innings!', 'He has his century! The whole ground is on its feet!'],
  newBowler: ['{name} into the attack, bowling {type}.', 'A change of bowling: {name}, {type}.', '{name} takes the ball, bowling {type}.'],
};

/** Events older than this (s of game time) are not spoken: the moment has passed. */
const STALE = 1.5;

/** The most telling line for a verdict, given the delivery (length / variation). */
export function contextKey(verdict: string, s: Pick<GameSnapshot, 'deliveryInfo'>): string {
  const d = s.deliveryInfo;
  if (!d) return verdict;
  if (verdict === 'defended' && d.length === 'yorker') return 'yorkerDug';
  if ((verdict === 'miss' || verdict === 'early') && d.variation === 'slower-ball') return 'slowerFooled';
  if ((verdict === 'miss' || verdict === 'edge') && d.variation === 'googly') return 'googly';
  if (verdict === 'left' && d.length === 'bouncer') return 'bouncerDuck';
  return verdict;
}

export class Commentator {
  enabled = true;
  /** Called with every line as it is spoken (on-screen caption; also when the browser has no voice). */
  onLine?: (line: string) => void;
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
      case 'verdict': if (e.detail && e.detail !== 'tracking-lost') this.say('verdict', contextKey(e.detail, s)); break;
      case 'dive': if (e.detail === 'batter') this.say('fielding', 'creaseDive'); else if (s.fielders?.find(f => f.id === e.fielder)?.role === 'fielder') this.say('fielding', 'dive'); break;
      case 'run': this.chase(s); break;
      // A winning boundary is called as the win; otherwise the boundary, then (if quiet) the equation.
      case 'boundary': if (s.target > 0 && s.score >= s.target) this.chase(s); else { this.say('boundary', e.value === 6 ? 'six' : 'four'); this.chase(s); } break;
      case 'catch': break; // spoken with the dismissal (a catch is only a wicket once it is confirmed)
      case 'drop': this.say('catch', 'drop'); break;
      case 'review': this.say('dismissal', e.detail === 'umpire' ? 'upstairs' : 'asks'); break;
      case 'decision': this.say('dismissal', s.review?.by === 'umpire' ? e.value ? 'homeOut' : 'homeSafe' : e.detail === 'overturned' ? e.value ? 'givenOut' : 'saved' : e.detail === "umpire's call" ? 'umpiresCall' : 'stands'); break;
      case 'dismissal': {
        if (!e.detail || !LINES[e.detail]) break;
        const evs = s.events ?? [];
        // A run out from a direct hit; a catch taken in the deep after settling under it.
        if (e.detail === 'run-out' && [...evs].reverse().find(x => x.type === 'throw')?.detail === 'direct') { this.say('dismissal', 'directHit'); break; }
        const c = e.detail === 'caught' ? [...evs].reverse().find(x => x.type === 'catch') : undefined;
        if (c && c.x !== undefined && c.z !== undefined && Math.hypot(c.x, c.z - 9.5) > 28) { this.say('dismissal', 'skierTaken'); break; }
        // With reviews in the match nobody knows yet whether that was plumb.
        this.say('dismissal', e.detail === 'lbw' && s.reviewsLeft && s.review?.stage !== 'done' ? 'given' : e.detail);
        break;
      }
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

  /** The batter has passed fifty, a hundred, … */
  milestone(runs: number): void { if (this.enabled) this.say('dismissal', runs % 100 ? 'fifty' : 'hundred'); }

  /** Between overs: who takes the ball next. */
  newBowler(name: string, type: string): void {
    if (this.enabled) this.say('verdict', 'newBowler', { name, type: type.toLowerCase() });
  }

  /** The chase, late on: "6 needed off 2", or the winning moment. */
  private chase(s: GameSnapshot): void {
    if (!(s.target > 0)) return;
    const need = s.target - s.score, left = (s.overs ?? 1) * 6 - s.balls;
    if (need <= 0) { this.say('dismissal', 'won'); return; }
    if (left > 0 && left <= 6 && need <= 18) this.say('verdict', 'need', { n: String(need), b: left === 1 ? 'the last ball' : `${left} balls` });
  }

  stop(): void { this.token++; this.speaking = null; try { this.cancel(); } catch { /* speech unavailable */ } }

  private say(kind: Kind, key: string, fill?: Record<string, string>): void {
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
    if (fill) line = line.replace(/\{(\w+)\}/g, (_m, k: string) => fill[k] ?? '');
    this.used.set(key, n + 1);
    this.lastLine = line;
    this.lastKey = key;
    this.speaking = kind;
    const token = ++this.token;
    const done = () => { if (token === this.token) this.speaking = null; };
    this.onLine?.(line);
    try { this.speak(line, done); } catch { this.speaking = null; return; }
    // Some speech engines never report the end (no voice installed, background tab): free the slot after the
    // line's expected length so commentary cannot fall silent for the rest of the session.
    setTimeout(done, Math.min(5000, 900 + line.length * 75));
  }
}
