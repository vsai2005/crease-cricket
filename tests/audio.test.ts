import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { batKnock, batSound, crowdBedLevel, GameAudio } from '../apps/web/src/audio';
import { BAT_KNOCKS, CROWD_SOUNDS } from '../apps/web/src/soundSprite';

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

  it('takes a harder, louder knock for a harder hit, and none for a miss', () => {
    const soft = batKnock('clean', 10)!, hard = batKnock('clean', 36)!, block = batKnock('defended', 8)!;
    expect(hard.index).toBeGreaterThan(soft.index);
    expect(hard.gain).toBeGreaterThan(soft.gain);
    expect(block.gain).toBeLessThan(soft.gain);
    for (const verdict of ['perfect', 'clean', 'early', 'late', 'edge', 'defended']) for (const speed of [0, 5, 20, 60]) {
      const k = batKnock(verdict, speed)!;
      expect(Number.isInteger(k.index) && k.index >= 0 && k.index < BAT_KNOCKS.count, `${verdict} ${speed}`).toBe(true);
    }
    expect(batKnock('miss', 20)).toBeNull();
  });

  it('has room for every sound in the files it names', () => {
    const wav = readFileSync('public/assets/sound/bat.wav');
    expect((wav.length - 44) / 2 / wav.readUInt32LE(24)).toBeCloseTo(BAT_KNOCKS.count * BAT_KNOCKS.length, 2);
    const spans = Object.values(CROWD_SOUNDS).sort((a, b) => a.at - b.at);
    spans.forEach((s, i) => { if (i) expect(s.at).toBeGreaterThan(spans[i - 1].at + spans[i - 1].length); });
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
  const node = () => ({ connect(n: unknown) { return n; }, disconnect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), delayTime: param(), playbackRate: param(), type: '', buffer: null, loop: false });
  return class {
    state = 'running'; currentTime = 0; sampleRate = 8000; destination = node();
    static created = 0;
    static started: number[][] = [];
    constructor() { (this.constructor as unknown as { created: number }).created++; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); }
    createBuffer(_c: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
    decodeAudioData() { return Promise.resolve({ duration: 60 }); }
    createGain = node; createOscillator = node; createBiquadFilter = node; createDynamicsCompressor = node; createDelay = node;
    createBufferSource = () => ({ ...node(), start: (...args: number[]) => { (this.constructor as unknown as { started: number[][] }).started.push(args); } });
  };
}

describe('GameAudio event handling', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('plays every event type without throwing and makes no sound when disabled', () => {
    vi.useFakeTimers();
    const Fake = fakeAudio();
    vi.stubGlobal('AudioContext', Fake);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline'))); // synthesized sounds only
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

  it('plays the recorded crowd and bat once they have loaded', async () => {
    const Fake = fakeAudio(), started = (Fake as unknown as { started: number[][] }).started;
    vi.stubGlobal('AudioContext', Fake);
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }));
    const a = new GameAudio();
    a.setAmbience(true);
    await new Promise(resolve => setTimeout(resolve, 10));
    started.length = 0;
    a.play({ t: 1, type: 'boundary', value: 6 });
    expect(started).toContainEqual([0, CROWD_SOUNDS.six.at, CROWD_SOUNDS.six.length]);
    a.play({ t: 2, type: 'bat', value: 34 });
    a.play({ t: 2, type: 'verdict', detail: 'perfect' });
    expect(started).toContainEqual([0, batKnock('perfect', 34)!.index * BAT_KNOCKS.length, BAT_KNOCKS.length]);
    a.setAmbience(false);
  });
});
