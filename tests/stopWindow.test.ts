import { describe, expect, it } from 'vitest';
import { GestureRecognizer } from '../packages/gestures';
import { SHOT_PATHS, shotFrames } from '../packages/bat-tracking/synthetic';

// Stage 5.1 made the stop-bowler window ~7x longer (whole run-up until 0.25 s before release). A batter's natural
// backlift and early swing during the bowler's last strides must never read as "stop" (or any command).
// Synthetic swings only: NOT real-human gesture accuracy.
describe('stop-bowler window vs batting movement', () => {
  it('no gesture command from backlifts / swings in the pre-delivery state (12 shots x 2 hands x 3 body angles x 2 sizes)', () => {
    const fired: string[] = [];
    for (const hand of ['right', 'left'] as const) for (const yawDeg of [70, 0, 90]) for (const shot of Object.keys(SHOT_PATHS) as (keyof typeof SHOT_PATHS)[]) for (const amplitude of [1, 1.3]) {
      const g = new GestureRecognizer({ handedness: hand });
      for (const f of shotFrames(shot, { cx: 0.5, cy: 0.35, torso: 0.24, yawDeg, hand, noise: 0.003 }, { amplitude, fps: 15 })) {
        const c = g.update(f, 'pre-delivery');
        if (c) fired.push(`${hand} yaw${yawDeg} ${shot} x${amplitude}: ${c.type}`);
      }
    }
    expect(fired).toEqual([]);
  });
});
