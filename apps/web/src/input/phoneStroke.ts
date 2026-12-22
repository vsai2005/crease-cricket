import { battingDirection, type BattingDirection } from '../../../../packages/cricket/manualStroke';
import type { Handedness } from '../../../../packages/cricket/shots';
import type { PhoneStroke } from '../../../../packages/phone-link/stroke';

/** An arm is less exact than a thumb on a button: this much of a timing error is forgiven. */
const FORGIVEN = .3;
/** A push counts only when the ball is there (s); a swing long before the ball is a practice swing (s). */
const PUSH_WITHIN = .15, PRACTICE_SWING = .35;

export interface PhoneShot { direction: BattingDirection; loft: boolean; defend: boolean; power: number; /** Seconds on the delivery's clock. */ press: number }

/**
 * The buttons' stroke for a swing of the phone: played toward where the bat was swung, harder for a faster swing, in the
 * air while the thumb is held on the phone. `press` is when a button would have been pressed for it and `ideal` when it
 * should have been, both on the delivery's clock (s). Null when the swing was not at this ball.
 */
export function phoneShot(stroke: PhoneStroke, hold: boolean, hand: Handedness, press: number, ideal: number): PhoneShot | null {
  const early = ideal - press;
  if (stroke.soft ? Math.abs(early) > PUSH_WITHIN : early > PRACTICE_SWING) return null;
  const a = stroke.angleDeg * Math.PI / 180;
  return {
    direction: battingDirection(Math.sin(a), Math.cos(a), hand), loft: hold && !stroke.soft, defend: stroke.soft,
    power: Math.max(.45, Math.min(1, (stroke.dps - 150) / 650)), press: ideal - early * (1 - FORGIVEN),
  };
}
