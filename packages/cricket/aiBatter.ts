/**
 * Round 3 (player bowling): the AI batter. Reads the delivery the way a batter does (length, line and height at the
 * crease, variation, the match situation) and decides to leave, defend or attack, with a skill-dependent timing error.
 * Deception: a slower ball is played early, a googly / arm ball is misread more often. The swing then goes through the
 * same stroke and impact physics as the player's own batting, so edges, catches, LBWs and boundaries come from physics.
 */
import type { LengthKind, Variation } from './bowling';
import type { Shot } from './shots';
import type { SwingShape } from './stroke';

export type AiBatterLevel = 'club' | 'good' | 'pro';
/** placement: how many gaps in the field he weighs up before he picks one. */
export interface AiBatterSkill { timingSd: number; leaveSkill: number; aggression: number; placement: number }
/** Timing sd (s): club batters ~55 ms, pros ~30 ms. leaveSkill: chance of leaving a ball they should leave. */
export const AI_BATTERS: Record<AiBatterLevel, AiBatterSkill> = {
  // Tuned in round 3 against tests/lab_playerbowl: at 55 ms a club batter lost a wicket to 20 % of good-length balls
  // on off stump and 23-40 % of yorkers (real club rates are well below that).
  club: { timingSd: 0.036, leaveSkill: 0.6, aggression: 0.38, placement: 4 },
  good: { timingSd: 0.031, leaveSkill: 0.72, aggression: 0.45, placement: 5 },
  pro: { timingSd: 0.022, leaveSkill: 0.85, aggression: 0.55, placement: 8 },
};

export interface AiBatterInput {
  length: LengthKind; variation: Variation;
  /** Ball at the batting crease: x (m, + = off side for this batter) and height (m). */
  offX: number; height: number;
  /** Runs needed per ball (0 when not chasing). */
  needRate: number;
  /** How much the format hurries him, 0 (time to settle) to 1 (hit everything): short innings are not played for a draw. */
  tempo?: number;
  /** Bearings of the fielders in the ring (deg, 0 = back at the bowler, + = off side), for placing the ball between them. */
  ring?: readonly number[];
}
export type AiDecision = { action: 'leave' } | { action: 'swing'; shot: Shot; power: number; timingError: number; shape: SwingShape };

const gauss = (rnd: () => number) => { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

export function aiBat(i: AiBatterInput, skill: AiBatterSkill, rnd: () => number): AiDecision {
  const threat = Math.abs(i.offX) < 0.17 && i.height < 0.78; // would hit the stumps / pads in line
  const chase = Math.max(0, Math.min(1, (i.needRate - 1) / 1.5)); // 0 relaxed .. 1 must hit out
  const tempo = Math.max(chase, Math.min(1, i.tempo ?? 0));
  // Above 0.9 there is no tomorrow (a match of one over): he goes for his shots.
  const slog = Math.max(0, (i.tempo ?? 0) - 0.9) * 3;
  const aggression = Math.min(0.95, skill.aggression + chase * 0.4 + (i.tempo ?? 0) * 0.12 + slog);
  // Of a few places he could play it, the one furthest from a fielder.
  const gap = (from: number, to: number) => {
    let best = from + rnd() * (to - from), room = -1;
    if (i.ring?.length) for (let k = 0, a = best; k < skill.placement; k++, a = from + rnd() * (to - from)) {
      const free = Math.min(...i.ring.map(f => Math.abs(f - a)));
      if (free > room) { room = free; best = a; }
    }
    return best;
  };
  // Leave: outside off and not threatening, or a bouncer over the shoulder.
  if (!threat && i.offX > 0.22 && i.length !== 'full-toss' && rnd() < skill.leaveSkill * (1 - (i.offX < 0.75 ? Math.min(0.92, tempo * (i.length === 'full' ? 2 : 1.5)) : chase * 0.6))) return { action: 'leave' };
  if (i.length === 'bouncer' && i.height > 1.3 && rnd() < skill.leaveSkill) return { action: 'leave' };
  let sd = skill.timingSd, bias = 0;
  if (i.variation === 'slower-ball') { bias = -0.05; sd *= 1.2; } // through the shot too early
  if (i.variation === 'googly' || i.variation === 'arm-ball' || i.variation === 'inswinger') sd *= 1.35; // misread
  if (i.length === 'yorker') sd *= 1.25; // hard to dig out (x1.5 bowled club batters 25 % of the time)
  // Good length is attacked far less often than a half-volley or a short ball.
  const attack = rnd() < aggression * (i.length === 'good' ? 0.6 : 1);
  let shot: Shot, shape: SwingShape, worked = false;
  const side = i.offX > 0.15 ? 'off' : i.offX < -0.08 ? 'leg' : 'straight';
  if (i.length === 'short' || i.length === 'bouncer') {
    if (attack || i.height < 1.2) { shot = 'pull'; shape = { angleDeg: -85 - rnd() * 20, elevDeg: attack ? 14 : 6, speed: attack ? 26 : 21 }; }
    else { shot = 'defend'; shape = { angleDeg: 5, elevDeg: -4, speed: 2 }; }
  } else if ((i.length === 'good' || i.length === 'full') && !attack && tempo > 0 && rnd() < (threat && i.length === 'good' ? 0.45 : 0.6) + 0.4 * tempo) {
    // Working the ball around: soft hands, into a gap, and run. Most runs in limited-overs cricket that are not
    // boundaries come this way.
    // The bat hardly moves, so the ball keeps its own pace and comes off about twice as square as the bat faces.
    const goes = side === 'off' ? gap(15, 115) : side === 'leg' ? gap(-115, -20) : gap(-95, 60);
    shot = goes > 30 ? 'cover' : 'straight';
    shape = { angleDeg: goes * 0.52, elevDeg: -4 + rnd() * 2, speed: 9 + rnd() * 7 };
    sd *= 0.7; worked = true;
  } else if (i.length === 'good' && !attack && (threat || i.offX > 0.05)) {
    // A good-length ball on or outside off is respected: pushed for a single at most unless the batter chooses to attack
    // (round 3: pros drove it for ~2 runs a ball).
    shot = 'defend'; shape = { angleDeg: side === 'leg' ? -15 : 10 + rnd() * 25, elevDeg: -4, speed: threat ? 2.5 : 6 };
  } else if (i.length === 'yorker' && !attack) {
    shot = 'straight'; shape = { angleDeg: (rnd() - 0.5) * 20, elevDeg: -2, speed: 14 };
  } else {
    const loft = attack && (i.length === 'full' || i.length === 'full-toss' || slog > 0) && rnd() < 0.5;
    const angle = side === 'off' ? gap(25, 60) : side === 'leg' ? gap(-70, -35) : gap(-12, 12);
    shot = loft ? 'loft' : side === 'off' ? 'cover' : side === 'leg' ? 'pull' : 'straight';
    // A good-length ball cannot be hit with the arms free (it is still rising at the crease): less bat speed.
    const cramp = i.length === 'good' ? 0.78 : 1;
    shape = { angleDeg: angle, elevDeg: loft ? 22 + rnd() * 8 : 2 + rnd() * 4, speed: ((loft ? 26 : 19) + rnd() * 5) * cramp };
  }
  // A defensive push is played with soft hands under the eyes: far more forgiving of timing than a drive.
  if (shot === 'defend') sd *= 0.55;
  // Driving a good-length ball on the up is the riskiest stroke in cricket: it finds edges far more than the rope
  // (round 3: a good batter hit boundaries off 35 % of good-length balls on off stump).
  if (i.length === 'good' && shot !== 'defend' && shot !== 'pull' && !worked) sd *= 1.6;
  return { action: 'swing', shot, power: Math.min(1, shape.speed / 28), timingError: bias + gauss(rnd) * sd, shape };
}
