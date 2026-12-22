import { describe, expect, it } from 'vitest';
import { cameraShot, phoneShot } from '../apps/web/src/input/motionShot';
import { swingTime, swingWait, WAIT } from '../apps/web/src/assistTime';
import type { Strike } from '../packages/bat-tracking/strike';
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

const strike = (over: Partial<Strike> = {}): Strike => ({ time: 0, angleDeg: 0, speed: 7, high: false, soft: false, ...over });

describe('a swing in front of the camera as a batting stroke', () => {
  it('plays toward where the hands went, in the air only for lifted hands and a hard swing', () => {
    expect(cameraShot(strike(), 5, 5, 4.9)).toMatchObject({ direction: { angle: 0, sector: 'straight' }, loft: false, defend: false });
    expect(cameraShot(strike({ angleDeg: 50 }), 5, 5, 4.9)?.direction.sector).toBe('cover');
    expect(cameraShot(strike({ angleDeg: -90 }), 5, 5, 4.9)?.direction.sector).toBe('leg');
    expect(cameraShot(strike({ high: true }), 5, 5, 4.9)?.loft).toBe(true);
    expect(cameraShot(strike({ speed: 4 }), 5, 5, 4.9)!.power).toBeLessThan(cameraShot(strike({ speed: 7 }), 5, 5, 4.9)!.power);
  });

  it('forgives half of a timing error', () => {
    expect(cameraShot(strike(), 5.1, 5, 4.9)!.press).toBeCloseTo(4.95);
    expect(cameraShot(strike(), 4.8, 5, 4.9)!.press).toBeCloseTo(4.8);
  });

  it('leaves a practice swing, a swing long after the ball and a bat lowered too soon alone', () => {
    expect(cameraShot(strike(), 4.6, 5, 4.9)).toBeNull();
    expect(cameraShot(strike(), 5.6, 5, 4.9)).toBeNull();
    expect(cameraShot(strike({ soft: true }), 4.6, 5, 4.9)).toBeNull();
    expect(cameraShot(strike({ soft: true }), 4.8, 5, 4.9)).toMatchObject({ defend: true, loft: false });
  });
});

describe('the ball waits for a stroke that the camera shows late', () => {
  const at = (d: number) => ({ phase: 'bowling', time: 5 + d, contactTime: 5, releaseTime: 4.3 });
  it('waits only close to the bat, and longer once the hands come down', () => {
    expect(swingWait(at(-.1), 'up', 0)).toBe(true);
    expect(swingWait(at(-.1), 'still', 0)).toBe(false);
    expect(swingWait(at(-.3), 'down', 0)).toBe(false);
    expect(swingWait(at(.1), 'down', 0)).toBe(false);
    expect(swingWait(at(-.1), 'up', WAIT.upMs)).toBe(false);
    expect(swingWait(at(-.1), 'down', WAIT.upMs)).toBe(true);
    expect(swingWait(at(-.1), 'down', WAIT.downMs)).toBe(false);
    expect(swingWait({ ...at(-.1), phase: 'flight' }, 'down', 0)).toBe(false);
  });

  it('times the stroke against the ball as it ran before the wait', () => {
    const start = { wallMs: 1000, time: 4.88, speed: 1 };
    expect(swingTime(4.7, 900, start)).toBe(4.7);
    expect(swingTime(4.89, 1120, start)).toBeCloseTo(5);
    expect(swingTime(4.89, 1240, { ...start, speed: .5 })).toBeCloseTo(5);
    expect(swingTime(4.89, 1120, null)).toBe(4.89);
  });
});
