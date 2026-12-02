export interface InferenceTiming {
  inferenceMs: number;
  frameAgeMs: number;
  droppedFrames: number;
}

interface SampleSummary {
  samples: number;
  averageMs: number | null;
  p95Ms: number | null;
}

export interface TelemetrySnapshot {
  fps: number | null;
  frame: SampleSummary;
  inference: SampleSummary;
  frameAge: SampleSummary;
  droppedFrames: number;
}

class RollingTimes {
  private readonly samples = new Float64Array(120);
  private count = 0;
  private index = 0;
  private sum = 0;

  push(value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    this.sum += value - this.samples[this.index];
    this.samples[this.index] = value;
    this.index = (this.index + 1) % this.samples.length;
    this.count = Math.min(this.samples.length, this.count + 1);
  }

  summary(): SampleSummary {
    if (!this.count) return { samples: 0, averageMs: null, p95Ms: null };
    const ordered = this.samples.slice(0, this.count).sort();
    return { samples: this.count, averageMs: this.sum / this.count, p95Ms: ordered[Math.ceil(this.count * 0.95) - 1] };
  }
}

export function createLocalTelemetry() {
  const frames = new RollingTimes();
  const inference = new RollingTimes();
  const ages = new RollingTimes();
  let droppedFrames = 0;

  return {
    recordFrame(frameMs: number): void {
      if (frameMs > 0) frames.push(frameMs);
    },
    recordInference(timing: InferenceTiming): void {
      inference.push(timing.inferenceMs);
      ages.push(timing.frameAgeMs);
      if (Number.isSafeInteger(timing.droppedFrames) && timing.droppedFrames >= 0) droppedFrames = timing.droppedFrames;
    },
    snapshot(): TelemetrySnapshot {
      const frame = frames.summary();
      return { fps: frame.averageMs ? 1000 / frame.averageMs : null, frame, inference: inference.summary(), frameAge: ages.summary(), droppedFrames };
    },
  };
}
