import { afterEach, describe, expect, it, vi } from 'vitest';
import { batSound, crowdBedLevel, GameAudio } from '../apps/web/src/audio';

describe('bat-ball sound (sound pass)', () => {
  it('rings longest and loudest when middled, and grows with exit speed', () => {
    const perfect = batSound('perfect', 30)!, late = batSound('late', 30)!, edge = batSound('edge', 30)!;
    const ring = (s: typeof perfect) => Math.max(...s.partials.map(p => p.decay));
    expect(ring(perfect)).toBeGreaterThan(ring(late));
    expect(perfect.click.gain).toBeGreaterThan(late.click.gain);
    expect(Math.min(...edge.partials.map(p => p.f))).toBeGreaterThan(2000); // thin, high
    expect(batSound('perfect', 38)!.click.gain).toBeGreaterThan(batSound('perfect', 18)!.click.gain);
    expect(batSound('perfect', 400)!.click.gain).toBeLessThan(0.5); // capped
    expect(batSound('miss', 20)).toBeNull();
  });

  it('keeps the crowd bed quiet between balls and a little louder while the ball is live', () => {
    expect(crowdBedLevel(true, 0)).toBeGreaterThan(crowdBedLevel(false, 0));
    expect(crowdBedLevel(true, 1)).toBeGreaterThan(crowdBedLevel(true, 0));
    expect(crowdBedLevel(true, 5)).toBe(crowdBedLevel(true, 1));
  });
});

/** Minimal Web Audio stand-in: every node accepts the calls GameAudio makes. */
function fakeAudio() {
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ connect(n: unknown) { return n; }, disconnect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), type: '', buffer: null, loop: false });
  return class {
    state = 'running'; currentTime = 0; sampleRate = 8000; destination = node();
    static created = 0;
    constructor() { (this.constructor as unknown as { created: number }).created++; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); }
    createBuffer(_c: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
    createGain = node; createOscillator = node; createBiquadFilter = node; createBufferSource = node; createDynamicsCompressor = node;
  };
}

describe('GameAudio event handling', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('plays every event type without throwing and makes no sound when disabled', () => {
    vi.useFakeTimers();
    const Fake = fakeAudio();
    vi.stubGlobal('AudioContext', Fake);
    const a = new GameAudio();
    a.setAmbience(true);
    for (const type of ['release', 'bounce', 'bat', 'verdict', 'pad', 'wicket-broken', 'collect', 'catch', 'boundary', 'dismissal', 'drop', 'wide', 'dead'] as const)
      a.play({ t: 1, type, value: type === 'boundary' ? 6 : 31, detail: type === 'verdict' ? 'perfect' : undefined });
    vi.advanceTimersByTime(20_000); // distant claps keep scheduling while the bed is on
    a.setAmbience(false);
    expect((Fake as unknown as { created: number }).created).toBe(1);
    const quiet = new GameAudio(); quiet.enabled = false;
    quiet.play({ t: 1, type: 'boundary', value: 4 });
    expect((Fake as unknown as { created: number }).created).toBe(1);
  });
});
