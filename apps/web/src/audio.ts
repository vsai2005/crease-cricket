/**
 * Procedural, optional game audio driven by authoritative events (no recorded broadcast audio, no assets). Runs on the
 * Web Audio thread; scheduling a sound never blocks the simulation. Every sound is a short synthesized envelope.
 */
import type { GameEvent } from '../../../packages/cricket';

export class GameAudio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;

  private context(): AudioContext | null {
    if (!this.enabled) return null;
    try {
      this.ctx ??= new AudioContext();
      void this.ctx.resume();
      if (!this.noise) {
        const n = this.ctx.createBuffer(1, this.ctx.sampleRate * 1.5, this.ctx.sampleRate);
        const d = n.getChannelData(0);
        let s = 12345;
        for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
        this.noise = n;
      }
      return this.ctx;
    } catch { return null; }
  }

  private tone(freq: number, end: number, dur: number, gain: number, type: OscillatorType = 'sine') {
    const ctx = this.context(); if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
  }

  private burst(dur: number, gain: number, lowpass: number, highpass = 40) {
    const ctx = this.context(); if (!ctx || !this.noise) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter();
    src.buffer = this.noise; lp.type = 'lowpass'; lp.frequency.value = lowpass; hp.type = 'highpass'; hp.frequency.value = highpass;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(hp).connect(lp).connect(g).connect(ctx.destination); src.start(t); src.stop(t + dur + 0.02);
  }

  private crowd(intensity: number, dur: number) {
    const ctx = this.context(); if (!ctx || !this.noise) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
    src.buffer = this.noise; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(0.06 * intensity, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(bp).connect(g).connect(ctx.destination); src.start(t); src.stop(t + dur + 0.05);
  }

  /** Play the sound for one new authoritative event. */
  play(e: GameEvent) {
    switch (e.type) {
      case 'bat': {
        const q = e.detail ?? 'good';
        if (q === 'edge') { this.tone(2400, 1600, 0.05, 0.08, 'triangle'); this.burst(0.04, 0.05, 6000, 1500); }
        else { const strong = Math.min(1, (e.value ?? 10) / 35); this.burst(0.08, 0.12 + 0.18 * strong, 3800, 200); this.tone(700 + 300 * strong, 320, 0.09, 0.08 + 0.08 * strong, 'triangle'); }
        break;
      }
      case 'bounce': this.burst(0.05, 0.05, 700); break;
      case 'pad': this.burst(0.07, 0.09, 900, 120); break;
      case 'wicket-broken': this.tone(1500, 900, 0.12, 0.08, 'square'); this.burst(0.15, 0.1, 5000, 800); break;
      case 'collect': case 'catch': this.burst(0.04, 0.06, 1800, 300); if (e.type === 'catch') this.crowd(1, 1.8); break;
      case 'boundary': this.crowd(e.value === 6 ? 1.4 : 1, 2.4); break;
      case 'dismissal': this.crowd(1.2, 2.2); this.tone(880, 880, 0.25, 0.04, 'sine'); break;
      case 'wide': case 'no-ball': this.tone(520, 520, 0.18, 0.04, 'sine'); break;
      case 'drop': this.crowd(0.6, 1); break;
      default: break;
    }
  }
}
