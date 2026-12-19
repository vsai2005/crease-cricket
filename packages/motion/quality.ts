import type { PoseFrame } from '../motion-sdk/index.ts';

// Local diagnostics only. Keep timing and visibility counts, never images or joint positions.
export class SampleTiming {
  count = 0;
  private recent: { at: number; age: number | null }[] = [];
  add(at: number, age: number | null) {
    this.count++;
    this.recent.push({ at, age });
    if (this.recent.length > 600) this.recent.shift();
  }
  summary(now: number) {
    const ages = this.recent.flatMap(s => s.age === null ? [] : [s.age]).sort((a,b) => a-b);
    const last = this.recent.at(-1);
    return {
      count: this.count,
      perSecond: this.recent.filter(s => s.at > now - 2000 && s.at <= now).length / 2,
      silenceMs: last ? Math.round(now - last.at) : null,
      medianMs: ages[Math.floor(ages.length / 2)] ?? null,
      p95Ms: ages[Math.ceil(ages.length * .95)-1] ?? null,
    };
  }
}

export class CameraQuality {
  fresh = 0;
  missing = 0;
  uncertain = 0;
  confidence = 0;
  readonly trusted = new SampleTiming();
  private visible = new Uint32Array(33);

  record(frame: PoseFrame, now: number, pose: { trusted: boolean; confidence: number } | null) {
    this.fresh++;
    for (let i = 0; i < 33; i++) {
      if (frame.landmarks[4*i+3] >= .5) this.visible[i]++;
    }
    this.confidence = pose?.confidence ?? 0;
    if (!pose) this.missing++;
    else if (!pose.trusted) this.uncertain++;
    else this.trusted.add(now, now - frame.timestamp);
  }
  summary(now: number) {
    return { fresh: this.fresh, missing: this.missing, uncertain: this.uncertain,
      trusted: this.trusted.summary(now), confidence: this.confidence,
      visibleFramesByLandmark: Array.from(this.visible) };
  }
}
