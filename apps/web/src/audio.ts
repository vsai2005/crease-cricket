/**
 * Optional game audio driven by authoritative events. Runs on the Web Audio thread; scheduling a sound never blocks the
 * simulation. The crowd and the bat are CC0 field recordings (tools/sounds.mjs, docs/ASSET_MANIFEST.md): a cricket crowd
 * between balls, a full stadium at boundaries and wickets, and a cricket ball knocked on a bat. Until they have loaded, or
 * where they cannot be decoded, the synthesized sounds below take their place; the smaller sounds are always synthesized.
 *
 * Sound pass (2026-12-12):
 * - Crowd bed: a continuous murmur (two band-passed noise layers with slow, independent swells) with sparse distant
 *   claps and calls, rising a little with tension while the ball is live. Reactions on top: a roar (boundaries,
 *   wickets), rolling applause (boundaries), an "oooh" groan (edges, near misses, drops).
 * - Bat on ball: modal willow synthesis (a sharp contact click plus decaying blade partials), scaled by the measured
 *   exit speed from the 'bat' event and shaped by the verdict (clean ring, dull mistime, thin edge, dead defence).
 * All voices go through one master gain and a compressor, so stacked reactions never clip.
 */
import type { GameEvent } from '../../../packages/cricket';
import { assetUrl } from './assetUrl';
import { BAT_KNOCKS, CROWD_SOUNDS, type CrowdSound } from './soundSprite';

/** One decaying partial of the bat's ring: frequency (Hz), peak gain, decay time (s). */
export interface Partial { f: number; g: number; decay: number }
export interface BatSound { click: { gain: number; lowpass: number; highpass: number; dur: number }; partials: Partial[] }

/** Willow modes (Hz) of a struck blade: the low "tock" and the brighter rings above it. */
const BLADE_MODES = [1150, 1900, 2750, 3900];

/**
 * The bat-ball sound for a verdict and exit speed (m/s; 0 when unknown). Louder and brighter with exit speed; a
 * middled hit rings longest, a mistime is duller and shorter, an edge is a thin high click, a defence a dead thud.
 */
export function batSound(verdict: string, exitSpeed: number): BatSound | null {
  const k = Math.max(0.35, Math.min(1.25, (exitSpeed || 22) / 28)); // ~22 m/s typical; capped
  switch (verdict) {
    case 'perfect': return { click: { gain: 0.34 * k, lowpass: 7500, highpass: 500, dur: 0.05 },
      partials: BLADE_MODES.map((f, i) => ({ f, g: [0.17, 0.11, 0.06, 0.035][i] * k, decay: [0.16, 0.12, 0.08, 0.05][i] })) };
    case 'clean': return { click: { gain: 0.27 * k, lowpass: 5200, highpass: 300, dur: 0.06 },
      partials: BLADE_MODES.slice(0, 3).map((f, i) => ({ f: f * 0.92, g: [0.14, 0.08, 0.04][i] * k, decay: [0.12, 0.09, 0.06][i] })) };
    case 'early': case 'late': return { click: { gain: 0.18 * k, lowpass: 2600, highpass: 180, dur: 0.07 },
      partials: [{ f: 620, g: 0.1 * k, decay: 0.08 }, { f: 1050, g: 0.05 * k, decay: 0.05 }] };
    case 'edge': return { click: { gain: 0.08, lowpass: 8000, highpass: 2400, dur: 0.03 },
      partials: [{ f: 2900, g: 0.08, decay: 0.045 }, { f: 4300, g: 0.04, decay: 0.03 }] };
    case 'defended': return { click: { gain: 0.15, lowpass: 1200, highpass: 120, dur: 0.08 },
      partials: [{ f: 360, g: 0.08, decay: 0.07 }, { f: 760, g: 0.03, decay: 0.04 }] };
    default: return null;
  }
}

/** Which recorded knock a contact plays: harder hits take a harder knock, a little higher and brighter. */
export function batKnock(verdict: string, exitSpeed: number): { index: number; rate: number; gain: number; lowpass: number; highpass: number } | null {
  const k = Math.max(0, Math.min(1, ((exitSpeed || 22) - 6) / 30)), last = BAT_KNOCKS.count - 1;
  switch (verdict) {
    case 'perfect': return { index: last - (k < 0.6 ? 1 : 0), rate: 1.02 + 0.22 * k, gain: 0.5 + 0.35 * k, lowpass: 14000, highpass: 90 };
    case 'clean': return { index: Math.round(1 + 3 * k), rate: 0.98 + 0.2 * k, gain: 0.4 + 0.3 * k, lowpass: 9000, highpass: 90 };
    case 'early': case 'late': return { index: Math.round(2 * k), rate: 0.84 + 0.1 * k, gain: 0.3 + 0.2 * k, lowpass: 2600, highpass: 90 };
    case 'edge': return { index: 1, rate: 1.75, gain: 0.4, lowpass: 14000, highpass: 1400 };
    case 'defended': return { index: 0, rate: 0.86, gain: 0.26, lowpass: 1500, highpass: 90 };
    default: return null;
  }
}

/** Crowd bed level (linear gain) for the moment: quiet between balls, a little louder while the ball is live. */
export function crowdBedLevel(live: boolean, excitement: number): number {
  return (live ? 0.034 : 0.024) * (1 + 0.8 * Math.max(0, Math.min(1, excitement)));
}

/** The recorded murmur is quieter in itself than the synthesized one it replaces. */
const RECORDED_BED = 6;

export class GameAudio {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private bed: { gain: GainNode; stop: () => void } | null = null;
  private bedWanted = false;
  private live = false;
  private excitement = 0;
  private lastBat: { t: number; speed: number } | null = null;
  private clapTimer: ReturnType<typeof setTimeout> | null = null;
  private crowd: AudioBuffer | null = null;
  private knocks: AudioBuffer | null = null;
  private echo: AudioNode | null = null;
  private loading = false;
  private turn = 0;
  private _enabled = true;

  get enabled() { return this._enabled; }
  set enabled(v: boolean) {
    this._enabled = v;
    if (!v) { this.stopBed(); void this.ctx?.suspend(); } else if (this.bedWanted) this.setAmbience(true);
  }

  private context(): AudioContext | null {
    if (!this._enabled) return null;
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
        const out = ctx.createGain(); out.gain.value = 0.9;
        out.connect(comp).connect(ctx.destination);
        this.ctx = ctx; this.out = out;
        // The stands send the crack of the bat back a moment later, duller each time.
        const send = ctx.createGain(), delay = ctx.createDelay(0.5), dull = ctx.createBiquadFilter(), again = ctx.createGain();
        send.gain.value = 0.17; delay.delayTime.value = 0.19; dull.type = 'lowpass'; dull.frequency.value = 1700; again.gain.value = 0.3;
        send.connect(delay).connect(dull).connect(out); dull.connect(again).connect(delay);
        this.echo = send;
        void this.load(ctx);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (!this.noise) {
        const n = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
        const d = n.getChannelData(0);
        let s = 12345;
        for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
        this.noise = n;
      }
      return this.ctx;
    } catch { return null; }
  }

  private async load(ctx: AudioContext) {
    if (this.loading) return;
    this.loading = true;
    const get = async (file: string) => {
      const response = await fetch(assetUrl(file));
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      return ctx.decodeAudioData(await response.arrayBuffer());
    };
    // Each on its own: a browser that cannot read one of them still plays the other.
    await Promise.all([
      get('/assets/sound/bat.wav').then(b => { this.knocks = b; }, () => {}),
      get('/assets/sound/crowd.m4a').then(b => {
        this.crowd = b;
        if (this.bed) { this.stopBed(); this.setAmbience(this.bedWanted); } // from the synthesized murmur to the real one
      }, () => {}),
    ]);
  }

  /** One stretch of the crowd recordings. False until they have loaded. */
  private people(name: CrowdSound, gain: number, at = 0, rate = 1): boolean {
    const ctx = this.context(); if (!ctx || !this.out || !this.crowd) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain(), s = CROWD_SOUNDS[name];
    src.buffer = this.crowd; src.playbackRate.value = rate; g.gain.value = gain;
    src.connect(g).connect(this.out); src.start(ctx.currentTime + at, s.at, s.length);
    return true;
  }

  /** One knock of ball on willow (also the clatter of the stumps, higher). */
  private knock(k: { index: number; rate: number; gain: number; lowpass: number; highpass: number }, at = 0, echo = true): boolean {
    const ctx = this.context(); if (!ctx || !this.out || !this.knocks) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter();
    src.buffer = this.knocks; src.playbackRate.value = k.rate; g.gain.value = k.gain;
    lp.type = 'lowpass'; lp.frequency.value = k.lowpass; hp.type = 'highpass'; hp.frequency.value = k.highpass;
    src.connect(hp).connect(lp).connect(g).connect(this.out); if (echo && this.echo) g.connect(this.echo);
    src.start(ctx.currentTime + at, k.index * BAT_KNOCKS.length, BAT_KNOCKS.length);
    return true;
  }

  private tone(freq: number, end: number, dur: number, gain: number, type: OscillatorType = 'sine', at = 0) {
    const ctx = this.context(); if (!ctx || !this.out) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02);
  }

  private burst(dur: number, gain: number, lowpass: number, highpass = 40, at = 0) {
    const ctx = this.context(); if (!ctx || !this.noise || !this.out) return;
    const t = ctx.currentTime + at, src = ctx.createBufferSource(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter();
    src.buffer = this.noise; lp.type = 'lowpass'; lp.frequency.value = lowpass; hp.type = 'highpass'; hp.frequency.value = highpass;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(hp).connect(lp).connect(g).connect(this.out); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.02);
  }

  /** Crowd ambience on (match screens) or off (menus). Needs a prior user gesture to be audible (autoplay policy). */
  setAmbience(on: boolean) {
    this.bedWanted = on;
    if (!on) { this.stopBed(); return; }
    if (this.bed) return;
    const ctx = this.context(); if (!ctx || !this.noise || !this.out) return;
    const gain = ctx.createGain(); gain.gain.value = 0.0005; gain.connect(this.out);
    const stops: Array<() => void> = [];
    if (this.crowd) {
      const src = ctx.createBufferSource(), level = ctx.createGain(), s = CROWD_SOUNDS.bed;
      src.buffer = this.crowd; src.loop = true; src.loopStart = s.at; src.loopEnd = s.at + s.length; level.gain.value = RECORDED_BED;
      src.connect(level).connect(gain); src.start(0, s.at + Math.random() * s.length);
      stops.push(() => { try { src.stop(); } catch { /* already stopped */ } });
    }
    // Two layers: a low rumble of voices and a brighter chatter, each swelling slowly on its own.
    else for (const [f, q, depth, rate] of [[420, 0.7, 0.35, 0.09], [1500, 0.9, 0.45, 0.13]] as const) {
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
      src.buffer = this.noise; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      g.gain.value = 1 - depth; lfo.frequency.value = rate; lfoGain.gain.value = depth;
      lfo.connect(lfoGain).connect(g.gain);
      src.connect(bp).connect(g).connect(gain); src.start(0, Math.random() * 1.9); lfo.start();
      stops.push(() => { try { src.stop(); lfo.stop(); } catch { /* already stopped */ } });
    }
    gain.gain.setTargetAtTime(crowdBedLevel(this.live, this.excitement), ctx.currentTime, 0.8);
    this.bed = { gain, stop: () => { stops.forEach(s => s()); gain.disconnect(); } };
    this.scheduleDistant();
  }

  private stopBed() {
    if (this.clapTimer) { clearTimeout(this.clapTimer); this.clapTimer = null; }
    if (!this.bed || !this.ctx) { this.bed = null; return; }
    const bed = this.bed; this.bed = null;
    bed.gain.gain.setTargetAtTime(0.0005, this.ctx.currentTime, 0.25);
    setTimeout(bed.stop, 1200);
  }

  /** Sparse distant claps and calls over the bed (every few seconds). */
  private scheduleDistant() {
    this.clapTimer = setTimeout(() => {
      if (!this.bed) return;
      if (Math.random() < 0.6) this.applause(0.6 + Math.random() * 0.8, 0.12);
      else this.tone(700 + Math.random() * 500, 500 + Math.random() * 200, 0.35, 0.006, 'triangle'); // a far-off shout
      this.scheduleDistant();
    }, 2500 + Math.random() * 5000);
  }

  private setBed(live: boolean) {
    this.live = live;
    if (this.bed && this.ctx) this.bed.gain.gain.setTargetAtTime(crowdBedLevel(this.live, this.excitement), this.ctx.currentTime, 0.6);
  }

  /** A swell of the whole crowd: brighter and louder with intensity, then it settles back into the bed. */
  private roar(intensity: number, dur: number) {
    this.excite(intensity, dur);
    const name = intensity >= 1.25 ? 'six' : intensity >= 1.1 ? 'wicket' : this.turn++ % 2 ? 'fourB' : 'four';
    if (this.people(name, 0.42 * intensity)) return;
    const ctx = this.context(); if (!ctx || !this.noise || !this.out) return;
    const t = ctx.currentTime;
    for (const [f, q, share] of [[650, 0.6, 1], [1700, 0.8, 0.7], [3200, 1.2, 0.3]] as const) {
      const src = ctx.createBufferSource(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
      src.buffer = this.noise; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = f * (0.9 + 0.2 * intensity); bp.Q.value = q;
      g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(0.075 * intensity * share, t + 0.3);
      g.gain.setTargetAtTime(0.03 * intensity * share, t + 0.6, dur * 0.25); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      src.connect(bp).connect(g).connect(this.out); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    }
  }

  /** The murmur of the crowd rises for a while. */
  private excite(level: number, seconds: number) {
    this.excitement = Math.min(1, this.excitement + 0.5 * level);
    this.setBed(this.live);
    setTimeout(() => { this.excitement *= 0.4; this.setBed(this.live); }, seconds * 1000);
  }

  /** Rolling applause: many short hand claps, dense at first and thinning out. */
  leanCrowd=false;
  private applause(dur: number, level: number) {
    const ctx = this.context(); if (!ctx) return;
    if (this.crowd) { this.people('applause', dur < 2 ? 0.05 + 0.05 * Math.random() : 2.2 * level, dur < 2 ? 0 : 0.5); return; }
    const n = Math.round(dur * (this.leanCrowd ? 10 : 60) * Math.min(1, level * 4 + 0.2));
    for (let i = 0; i < n; i++) {
      const at = Math.pow(Math.random(), 1.6) * dur;
      const fade = 1 - at / dur;
      this.burst(0.012 + Math.random() * 0.01, level * (0.25 + 0.75 * Math.random()) * fade, 2600 + Math.random() * 1500, 900 + Math.random() * 500, at);
    }
  }

  /** The crowd's "oooh": voices through two vowel formants, pitch and level sagging away. */
  private groan(intensity: number) {
    if (this.people(intensity >= 1 ? 'aah' : this.turn++ % 2 ? 'oohB' : 'ooh', 0.4 * intensity)) return;
    const ctx = this.context(); if (!ctx || !this.noise || !this.out) return;
    const t = ctx.currentTime, dur = 1.4;
    for (const [f, share] of [[320, 1], [780, 0.55]] as const) {
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.noise; src.loop = true; bp.type = 'bandpass'; bp.Q.value = 5;
      bp.frequency.setValueAtTime(f * 1.15, t); bp.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur);
      g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(0.11 * intensity * share, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      src.connect(bp).connect(g).connect(this.out); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    }
  }

  private bat(verdict: string, exitSpeed: number) {
    const s = batSound(verdict, exitSpeed), k = batKnock(verdict, exitSpeed);
    if (!s || !k) return;
    if (this.knock(k)) { this.burst(0.02, s.click.gain * 0.35, s.click.lowpass, 900); return; } // the click of the leather
    this.burst(s.click.dur, s.click.gain, s.click.lowpass, s.click.highpass);
    for (const p of s.partials) this.tone(p.f, p.f * 0.985, p.decay, p.g, 'sine');
  }

  /** Distinct, short impact sounds per verified batting verdict. */
  private verdict(e: GameEvent) {
    const kind = e.detail ?? '';
    const speed = this.lastBat && Math.abs(this.lastBat.t - e.t) < 0.1 ? this.lastBat.speed : 0;
    switch (kind) {
      case 'perfect': case 'clean': case 'early': case 'late': case 'defended': this.bat(kind, speed); break;
      case 'edge': this.bat('edge', speed); this.groan(0.5); break;
      case 'miss': this.whoosh(); break;
      case 'tracking-lost': // UI cue, deliberately unlike any cricket sound
        this.tone(440, 440, 0.09, 0.05, 'sine'); this.tone(330, 330, 0.12, 0.05, 'sine', 0.11); break;
      default: break;
    }
  }

  /** Wood on wood: the stumps go and the bails fall. */
  private stumps() {
    let at = 0;
    for (const [index, rate, gain] of [[5, 1.5, 0.6], [3, 1.95, 0.42], [2, 2.3, 0.3], [1, 1.8, 0.2], [0, 2.6, 0.14]] as const) {
      if (!this.knock({ index, rate, gain, lowpass: 12000, highpass: 250 }, at)) { this.tone(1500, 900, 0.12, 0.08, 'square'); break; }
      at += 0.035 + 0.05 * Math.random();
    }
    this.burst(0.12, 0.09, 5000, 800);
  }

  private whoosh() {
    const ctx = this.context(); if (!ctx || !this.noise || !this.out) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
    src.buffer = this.noise; bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2200, t + 0.16);
    g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.07); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
    src.connect(bp).connect(g).connect(this.out); src.start(t); src.stop(t + 0.22);
  }

  /** Play the sound for one new authoritative event. */
  play(e: GameEvent) {
    switch (e.type) {
      // The bat-ball sound plays with the verdict (same tick as the contact), using this event's exit speed.
      case 'bat': this.lastBat = { t: e.t, speed: e.value ?? 0 }; if ((e.value ?? 0) > 24) this.excite(1, 2.5); break; // heads turn to follow it
      case 'verdict': this.verdict(e); break;
      // Playability V4 timing cues: a clear tick at release and a firmer pitch thud: "tick ... thud ... swing".
      case 'release': this.tone(1250, 1250, 0.05, 0.05, 'square'); this.setBed(true); break;
      case 'bounce': this.burst(0.05, 0.08, 700); this.tone(95, 60, 0.07, 0.09); break;
      case 'pad': this.burst(0.07, 0.09, 900, 120); this.groan(0.35); break;
      case 'wicket-broken': this.stumps(); break;
      case 'collect': this.burst(0.04, 0.06, 1800, 300); break;
      // The dismissal that follows brings the roar.
      case 'catch': this.burst(0.05, 0.12, 1500, 200); this.tone(140, 90, 0.06, 0.08); if (!this.crowd) this.roar(0.8, 1.8); break;
      case 'boundary': this.roar(e.value === 6 ? 1.3 : 1, 2.6); this.applause(e.value === 6 ? 3.5 : 2.8, e.value === 6 ? 0.2 : 0.16); break;
      case 'dismissal': this.roar(1.15, 2.4); this.tone(880, 880, 0.25, 0.04, 'sine'); break;
      case 'drop': this.groan(1); break;
      case 'review': this.tone(660, 660, 0.16, 0.05, 'sine'); this.tone(990, 990, 0.3, 0.04, 'sine'); break;
      // Out brings its own roar with the dismissal.
      case 'decision': if (!e.value) { this.roar(0.8, 1.8); this.applause(2, 0.12); } break;
      case 'wide': case 'no-ball': this.tone(520, 520, 0.18, 0.04, 'sine'); break;
      case 'dead': this.setBed(false); break;
      default: break;
    }
  }
}
