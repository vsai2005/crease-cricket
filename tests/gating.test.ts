import { describe, expect, it } from 'vitest';
import { shouldAutoResume } from '../apps/web/src/gating';

describe('auto-resume after tracking pause', () => {
  it('resumes only a tracking pause, once tracking is ready again', () => {
    expect(shouldAutoResume('camera', true, 'ready', 'paused')).toBe(true);
    expect(shouldAutoResume('camera', true, 'tracking-lost', 'paused')).toBe(false);
    expect(shouldAutoResume('camera', true, 'calibrating', 'paused')).toBe(false);
  });
  it('never overrides the player pressing pause, manual mode, or a finished innings', () => {
    expect(shouldAutoResume('camera', false, 'ready', 'paused')).toBe(false);
    expect(shouldAutoResume('manual', true, 'ready', 'paused')).toBe(false);
    expect(shouldAutoResume('camera', true, 'ready', 'complete')).toBe(false);
  });
});
