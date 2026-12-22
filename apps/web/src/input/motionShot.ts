import { battingDirection, type BattingDirection } from '../../../../packages/cricket/manualStroke';
import type { Handedness } from '../../../../packages/cricket/shots';
import type { Strike } from '../../../../packages/bat-tracking/strike';
import type { PhoneStroke } from '../../../../packages/phone-link/stroke';

/** An arm is less exact than a thumb on a button, and a camera less exact than a phone: this much of an error is forgiven. */
const FORGIVEN = .3, FORGIVEN_CAMERA = .5;
/** A push counts only when the ball is there (s); a swing long before the ball is a practice swing (s). */
const PUSH_WITHIN = .15, PRACTICE_SWING = .35;
/** A lowered bat may be there a little before the ball, and a swing this late (s) was at nothing. */
const BLOCK_WITHIN = .3, TOO_LATE = .5;

export interface MotionShot { direction: BattingDirection; loft: boolean; defend: boolean; power: number; /** Seconds on the delivery's clock. */ press: number }

/**
 * The buttons' stroke for a swing of the phone: played toward where the bat was swung, harder for a faster swing, in the
 * air while the thumb is held on the phone. `press` is when a button would have been pressed for it and `ideal` when it
 * should have been, both on the delivery's clock (s). Null when the swing was not at this ball.
 */
export function phoneShot(stroke: PhoneStroke, hold: boolean, hand: Handedness, press: number, ideal: number): MotionShot | null {
  const early = ideal - press;
  if (stroke.soft ? Math.abs(early) > PUSH_WITHIN : early > PRACTICE_SWING) return null;
  const a = stroke.angleDeg * Math.PI / 180;
  return {
    direction: battingDirection(Math.sin(a), Math.cos(a), hand), loft: hold && !stroke.soft, defend: stroke.soft,
    power: Math.max(.45, Math.min(1, (stroke.dps - 150) / 650)), press: ideal - early * (1 - FORGIVEN),
  };
}

/**
 * The buttons' stroke for a swing that the camera saw. Hands lifted above the shoulders before a hard swing send the ball
 * in the air; hands lowered gently defend. `strike` is when the bat would have met the ball and `contact` when the ball is
 * there, `ideal` when a button should have been pressed for it, all on the delivery's clock (s) as the player saw it run.
 * Null when the swing was not at this ball.
 */
export function cameraShot(e: Strike, strike: number, contact: number, ideal: number): MotionShot | null {
  const late = strike - contact;
  if (e.soft ? Math.abs(late) > BLOCK_WITHIN : late < -PRACTICE_SWING || late > TOO_LATE) return null;
  const a = e.angleDeg * Math.PI / 180;
  return {
    // The camera's angle is already positive on the off side for either hand.
    direction: battingDirection(Math.sin(a), Math.cos(a), 'right'), loft: e.high, defend: e.soft,
    power: Math.max(.5, Math.min(1, (e.speed - 1.5) / 7)), press: ideal + late * (1 - FORGIVEN_CAMERA),
  };
}
