import { describe, expect, it } from 'vitest';
import { phoneShot } from '../apps/web/src/input/phoneStroke';
import type { PhoneStroke } from '../packages/phone-link/stroke';

const swing = (over: Partial<PhoneStroke> = {}): PhoneStroke => ({ startTime: 0, contactTime: 110, angleDeg: 0, soft: false, dps: 700, ...over });

describe('a phone swing as a batting stroke', () => {
  it('plays toward where the bat was swung, for either hand', () => {
    expect(phoneShot(swing(), false, 'right', 1, 1)?.direction).toEqual({ angle: 0, sector: 'straight' });
    expect(phoneShot(swing({ angleDeg: 50 }), false, 'right', 1, 1)?.direction.sector).toBe('cover');
    expect(phoneShot(swing({ angleDeg: 50 }), false, 'left', 1, 1)?.direction.sector).toBe('on');
    expect(phoneShot(swing({ angleDeg: -90 }), false, 'right', 1, 1)?.direction.sector).toBe('leg');
  });

  it('goes in the air only while the thumb is held, and harder for a faster swing', () => {
    expect(phoneShot(swing(), false, 'right', 1, 1)).toMatchObject({ loft: false, defend: false });
    expect(phoneShot(swing(), true, 'right', 1, 1)?.loft).toBe(true);
    expect(phoneShot(swing({ dps: 400 }), false, 'right', 1, 1)!.power).toBeLessThan(phoneShot(swing({ dps: 700 }), false, 'right', 1, 1)!.power);
    expect(phoneShot(swing({ dps: 3000 }), false, 'right', 1, 1)!.power).toBe(1);
  });

  it('forgives part of a timing error but keeps early early and late late', () => {
    expect(phoneShot(swing(), false, 'right', 1.1, 1)!.press).toBeCloseTo(1.07);
    expect(phoneShot(swing(), false, 'right', .9, 1)!.press).toBeCloseTo(.93);
  });

  it('leaves practice swings and movements of the bat alone', () => {
    expect(phoneShot(swing(), false, 'right', .5, 1)).toBeNull();
    expect(phoneShot(swing({ soft: true, dps: 300 }), false, 'right', .7, 1)).toBeNull();
    expect(phoneShot(swing({ soft: true, dps: 300 }), true, 'right', .95, 1)).toMatchObject({ defend: true, loft: false });
  });
});
