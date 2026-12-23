/**
 * The pictures of the television director: what the camera shows while the third umpire looks, while a batter walks off and the next
 * one comes in, and in the pauses of the match. Every shot is a formula of the time since it began; nothing here changes the match.
 */
import { stepAt, type Appeal, type Review } from '../../../../packages/cricket/review';
import { BOWLER_CREASE_Z, STRIKER_CREASE_Z } from '../../../../packages/cricket/config';

type V3 = readonly [x: number, y: number, z: number];
/** `id`: another one is a cut. `focus`: a close-up, with the stands behind out of focus. */
export interface Shot { id: string; pos: V3; look: V3; fov: number; focus?: boolean }

const mix = (a: number, b: number, k: number) => a + (b - a) * k, mix3 = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const ease = (k: number) => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };

export interface ReviewPicture {
  shot: Shot;
  /** The moment of the ball that is shown (world time, s); null: the ground as it is now. */
  at: number | null;
  /** The ball's path: how much of it up to the pad, and how much of the way to the stumps. No players in this picture. */
  path: { seen: number; going: number } | null;
  /** The crease is drawn as a line of light. */
  crease: 'striker' | 'bowler' | null;
  /** The wicket is down. */
  broken?: boolean;
}
export interface ReviewSetting {
  hand: 1 | -1; bowlerSide: 1 | -1;
  /** World times: the ball leaves the hand, and reaches the bat. */
  release: number; arrive: number;
  umpire: { x: number; z: number };
  batter: { x: number; z: number };
  /** The share of the path up to the pad at which the ball pitched. */
  pitched: number;
}

/** The man who decided. */
const umpire = (id: string, u: { x: number; z: number }, t: number): Shot => ({ id, pos: [u.x + .95, 1.72, u.z + 4.1 - Math.min(.5, t * .12)], look: [u.x, 1.42, u.z], fov: 31, focus: true });

export function reviewPicture(r: Pick<Review, 'stage' | 'clock'> & { appeal: Pick<Appeal, 'kind' | 'bat' | 't' | 'end' | 'onField'> }, o: ReviewSetting): ReviewPicture {
  const a = r.appeal, t = r.clock, live = (shot: Shot): ReviewPicture => ({ shot, at: null, path: null, crease: null });
  if (r.stage === 'done') return live(umpire('umpire-answer', o.umpire, t));
  if (r.stage === 'offer') {
    if (t < 1.9) return live(umpire('umpire-call', o.umpire, t));
    const w = .5 * o.hand + (t - 1.9) * .05;
    return live({ id: 'batter-thinks', pos: [o.batter.x + Math.sin(w) * 4.6, 1.62, o.batter.z - Math.cos(w) * 4.6], look: [o.batter.x, 1.32, o.batter.z], fov: 27, focus: true });
  }
  const { step, k } = stepAt(a, t);
  switch (step) {
    case 'no-ball': // along the bowler's popping crease, at grass height
      return { shot: { id: 'front-foot', pos: [o.bowlerSide * 3.5, .5, BOWLER_CREASE_Z + .15], look: [0, .28, BOWLER_CREASE_Z + .1], fov: mix(34, 29, ease(k)) }, at: o.release - .2 + .23 * Math.min(1, k * 1.25), path: null, crease: 'bowler' };
    case 'edge': { // from the bowler's side: bat, ball and pad
      const about = a.kind === 'stumped' ? o.arrive : a.t, from = a.kind === 'lbw' ? -.16 : -.12;
      return { shot: { id: 'edge', pos: [1.15 * o.hand, 1.15, 5.9], look: [.02 * o.hand, .62, 9.1], fov: mix(25, 21, ease(k)) }, at: about + from + (.11 - from) * Math.min(1, k * 1.06), path: null, crease: null };
    }
    case 'pitching': case 'impact': case 'wickets': {
      // One long move down the line, from behind the bowler to just in front of the stumps.
      const way = step === 'pitching' ? .55 * ease(k) : step === 'impact' ? .55 + .2 * ease(k) : .75 + .25 * ease(k * 1.4);
      const pos = mix3([0, 3.1, -14.2], [0, 1.35, 3.4], way), look = mix3([0, .7, 2.5], [0, .42, 10], Math.min(1, way * 1.25));
      const seen = step === 'pitching' ? o.pitched * ease(k * 1.25) : step === 'impact' ? mix(o.pitched, 1, ease(k * 1.4)) : 1;
      return { shot: { id: 'tracking', pos, look, fov: mix(24, 22, way) }, at: null, path: { seen, going: step === 'wickets' ? ease((k - .12) * 1.7) : 0 }, crease: null };
    }
    case 'line': {
      const z = a.end === 'striker' ? STRIKER_CREASE_Z : BOWLER_CREASE_Z, side = Math.sign(o.batter.x) || 1, stop = .6, near = ease((k - stop) / .25), field = a.end === 'striker' ? -1 : 1;
      return { shot: { id: 'crease', pos: [side * 5.4, .62, z], look: [side * .25, mix(.5, .32, near), z + field * .36], fov: mix(27, 17, near) }, at: a.t - .62 * (1 - Math.min(1, k / stop)), path: null, crease: a.end, broken: k >= stop - .02 };
    }
  }
}

/** The way to the pavilion, behind the striker's end. */
export const WALK = { off: 4.6, on: 4.8 } as const;
export const WALK_SECONDS = WALK.off + WALK.on;
export interface WalkPicture { shot: Shot; who: 'out' | 'new'; /** Where he is, and how fast he goes (m/s, below 0 towards the bowler's end). */ x: number; z: number; v: number; /** The way he goes. */ dx: number; dz: number; k: number }
export function walkPicture(t: number, hand: 1 | -1): WalkPicture {
  const path = (from: readonly [number, number], to: readonly [number, number], speed: number, s: number) => {
    const dx = to[0] - from[0], dz = to[1] - from[1], l = Math.hypot(dx, dz), u = [dx / l, dz / l] as const;
    return { x: from[0] + u[0] * speed * s, z: from[1] + u[1] * speed * s, u };
  };
  if (t < WALK.off) {
    // On the leg side: slips and keeper stand on the other. He comes towards us with his head down; behind him the others are still celebrating.
    const speed = 1.35, p = path([-5.6 * hand, 14.5], [-9 * hand, 60], speed, t), ahead = 5.4 - .22 * t;
    return { who: 'out', x: p.x, z: p.z, v: speed, dx: p.u[0], dz: p.u[1], k: t / WALK.off, shot: { id: 'walk-off', pos: [p.x + p.u[0] * ahead - 1.25 * hand, 1.5, p.z + p.u[1] * ahead], look: [p.x + .25 * hand, 1.28, p.z], fov: 31, focus: true } };
  }
  const s = t - WALK.off, speed = 2.5, p = path([-6.4 * hand, 29], [-2.6 * hand, 8], speed, s), ahead = 5.2 - .3 * s;
  return { who: 'new', x: p.x, z: p.z, v: -speed, dx: p.u[0], dz: p.u[1], k: Math.min(1, s / WALK.on), shot: { id: 'walk-in', pos: [p.x + p.u[0] * ahead + 1.5 * hand, 1.05, p.z + p.u[1] * ahead], look: [p.x - .2 * hand, 1.3, p.z], fov: 33, focus: true } };
}

/** Short pictures from round the ground while the bowler walks back, in turn. Whoever touches the controls is back at the crease at once. */
export type Cutaway = 'bowler' | 'stumps' | 'crane' | 'guard' | 'crowd';
const TURNS: readonly Cutaway[] = ['bowler', 'crane', 'stumps', 'guard', 'crowd'];
/** After which balls there is one: every third; not after a boundary or a wicket, which have their own pictures. `spare`: seconds until the
 * next ball. The batter is back in his view a good while before the bowler runs in. */
export function cutawayAfter(ball: number, last: { runs: number; wicket: boolean } | null | undefined, spare: number, swapped: boolean): { kind: Cutaway; seconds: number } | null {
  const seconds = Math.min(2.6, spare - .7);
  if (seconds < 1.5 || !last || last.wicket || last.runs >= 4 || ball % 3) return null;
  const kind = TURNS[ball / 3 % TURNS.length];
  return { kind: kind === 'guard' && swapped ? 'bowler' : kind, seconds };
}
export function cutaway(kind: Cutaway, t: number, o: { hand: 1 | -1; ball: number; bowler: { x: number; z: number }; batter: { x: number; z: number } }): Shot {
  const id = `cutaway-${kind}-${o.ball}`, side = o.ball % 2 ? 1 : -1;
  switch (kind) {
    case 'bowler': return { id, pos: [o.bowler.x + 1.35 * side, 1.5, o.bowler.z - 4.7 + .12 * t], look: [o.bowler.x, 1.42, o.bowler.z], fov: 30 - .5 * t, focus: true };
    case 'stumps': return { id, pos: [(.58 - .08 * t) * side, .42, 11.15], look: [-.1 * side, .7, -9], fov: 44 - .6 * t }; // in front of the keeper
    case 'guard': return { id, pos: [o.batter.x + 1.05 * o.hand, 1.02, o.batter.z - 5.4 + .16 * t], look: [o.batter.x, 1.2, o.batter.z], fov: 27, focus: true };
    case 'crowd': { const a = o.ball * 2.4 + t * .035 * side; return { id, pos: [Math.cos(a) * 46, 4.6, Math.sin(a) * 49], look: [Math.cos(a) * 78, 9.4, Math.sin(a) * 83], fov: 32 }; }
    case 'crane': { const a = o.ball * 1.7 + t * .055 * side; return { id, pos: [Math.cos(a) * 54, 22 - 1.1 * t, Math.sin(a) * 58], look: [0, .5, 0], fov: 41 }; }
  }
}

/** Fifty, a hundred: he raises his bat, and the camera goes slowly round him. */
export const MILESTONE_SECONDS = 3.6;
/** The milestone (50, 100, 150 …) that was passed with this ball; 0 for none. */
export const milestone = (before: number, now: number) => { const m = Math.floor(now / 50) * 50; return m >= 50 && before < m ? m : 0; };
export function milestoneShot(t: number, hand: 1 | -1, at: { x: number; z: number }): Shot {
  const a = (.55 + t * .1) * hand;
  return { id: 'milestone', pos: [at.x + Math.sin(a) * 5.6, 1.35, at.z - Math.cos(a) * 5.6], look: [at.x, 1.45, at.z], fov: 34, focus: true };
}

/** Where a replay is seen from until the ball is away: square leg, down the pitch, behind the stumps, from the wire above. */
export type ReplayAngle = 'square' | 'front' | 'stumps' | 'wire';
export const REPLAY_ANGLES: readonly ReplayAngle[] = ['square', 'front', 'stumps', 'wire'];
export function replayShot(angle: ReplayAngle, hand: 1 | -1, b: { x: number; z: number }): Omit<Shot, 'id'> {
  switch (angle) {
    case 'square': return { pos: [b.x - 8.5 * hand, 2.3, b.z - .6], look: [b.x + .3 * hand, .95, b.z - .4], fov: 30, focus: true };
    case 'front': return { pos: [1.5 * hand, 1.7, b.z - 10.5], look: [b.x * .6, .95, b.z - .3], fov: 25, focus: true };
    case 'stumps': return { pos: [.75 * hand, .75, b.z + 4.4], look: [-.1 * hand, .95, b.z - 4], fov: 40 };
    case 'wire': return { pos: [.4 * hand, 8.4, b.z + 1.9], look: [-.1 * hand, .4, b.z - .9], fov: 36 };
  }
}
