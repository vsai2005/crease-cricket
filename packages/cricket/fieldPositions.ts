import { INNER_CIRCLE, ropeDistance, WICKET_Z } from './config';

export type FieldPositionName =
  | 'wicketkeeper' | 'bowler' | 'first-slip' | 'second-slip' | 'gully'
  | 'point' | 'cover-point' | 'cover' | 'extra-cover' | 'mid-off' | 'mid-on'
  | 'midwicket' | 'square-leg' | 'fine-leg' | 'third-man' | 'long-off' | 'long-on'
  | 'deep-cover' | 'deep-midwicket' | 'deep-square-leg' | 'deep-point'
  | 'short-leg' | 'silly-point' | 'leg-slip' | 'cow-corner' | 'long-leg';

/**
 * Conventional gameplay approximations, never a source of cricket law.
 * Right-handed bearings start at the striker's stumps, with 0° straight
 * toward the bowler and +90° square on the off side. Distances are in metres.
 */
export const FIELD_POSITIONS: Record<FieldPositionName, {
  angleDeg: number;
  distance: number;
  label: string;
  ring: 'close' | 'inner' | 'outer';
}> = {
  wicketkeeper: { angleDeg: 180, distance: 3, label: 'Wicketkeeper', ring: 'close' },
  bowler: { angleDeg: 0, distance: WICKET_Z + 8, label: 'Bowler', ring: 'inner' },
  'first-slip': { angleDeg: 158, distance: 5.5, label: 'First slip', ring: 'close' },
  'second-slip': { angleDeg: 144, distance: 6.5, label: 'Second slip', ring: 'close' },
  gully: { angleDeg: 126, distance: 10, label: 'Gully', ring: 'close' },
  point: { angleDeg: 96, distance: 26.5, label: 'Point', ring: 'inner' },
  'cover-point': { angleDeg: 75, distance: 26.5, label: 'Cover point', ring: 'inner' },
  cover: { angleDeg: 57, distance: 27, label: 'Cover', ring: 'inner' },
  'extra-cover': { angleDeg: 42, distance: 27, label: 'Extra cover', ring: 'inner' },
  'mid-off': { angleDeg: 20, distance: 27.2, label: 'Mid-off', ring: 'inner' },
  'mid-on': { angleDeg: -20, distance: 27.2, label: 'Mid-on', ring: 'inner' },
  midwicket: { angleDeg: -53, distance: 27, label: 'Midwicket', ring: 'inner' },
  'square-leg': { angleDeg: -90, distance: INNER_CIRCLE, label: 'Square leg', ring: 'inner' },
  'fine-leg': { angleDeg: -150, distance: 31, label: 'Fine leg', ring: 'outer' },
  'third-man': { angleDeg: 142, distance: 32, label: 'Third man', ring: 'outer' },
  'long-off': { angleDeg: 18, distance: 48, label: 'Long-off', ring: 'outer' },
  'long-on': { angleDeg: -18, distance: 48, label: 'Long-on', ring: 'outer' },
  'deep-cover': { angleDeg: 57, distance: 43, label: 'Deep cover', ring: 'outer' },
  'deep-midwicket': { angleDeg: -55, distance: 44, label: 'Deep midwicket', ring: 'outer' },
  'deep-square-leg': { angleDeg: -90, distance: 38, label: 'Deep square leg', ring: 'outer' },
  'deep-point': { angleDeg: 96, distance: 38, label: 'Deep point', ring: 'outer' },
  'short-leg': { angleDeg: -80, distance: 4, label: 'Short leg', ring: 'close' },
  'silly-point': { angleDeg: 78, distance: 4.5, label: 'Silly point', ring: 'close' },
  'leg-slip': { angleDeg: -153, distance: 5.5, label: 'Leg slip', ring: 'close' },
  'cow-corner': { angleDeg: -36, distance: 47, label: 'Cow corner', ring: 'outer' },
  'long-leg': { angleDeg: -122, distance: 33, label: 'Long leg', ring: 'outer' },
};

type WorldPosition = { x: number; z: number };

/** Deep fielders stand this far inside the rope (m): room to run in for a catch and to stop the ball along it. */
export const DEEP_INSIDE_ROPE = 4;
const KEEPER_X = -0.12;
const SLIP_OFFSET: Partial<Record<FieldPositionName, number>> = {
  'first-slip': 1.75, 'second-slip': 3.25, 'leg-slip': -1.75,
};
/** Distance from the striker's stumps to DEEP_INSIDE_ROPE inside the boundary rope along a bearing (rope is an oval). */
function deepDistance(angle: number): number {
  const dx = Math.sin(angle), dz = -Math.cos(angle);
  let lo = 0, hi = 200;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; const x = dx * m, z = WICKET_Z + dz * m; if (ropeDistance(x, z) - Math.hypot(x, z) > DEEP_INSIDE_ROPE) lo = m; else hi = m; }
  return lo;
}
type BatterHand = 'left' | 'right';

/** Reflects a ground coordinate across the pitch centreline. */
export function mirrorX({ x, z }: WorldPosition): WorldPosition {
  return { x: x === 0 ? x : -x, z };
}

/** Places the named position in world coordinates for either batting hand. */
export function positionToWorld(
  name: FieldPositionName,
  hand: BatterHand,
  keeperStandingUp = false,
  keeperDistance = keeperStandingUp ? 0.7 : FIELD_POSITIONS.wicketkeeper.distance,
): WorldPosition {
  const slip = SLIP_OFFSET[name];
  if (name === 'wicketkeeper' || slip !== undefined) {
    const world = { x: KEEPER_X + (slip ?? 0), z: WICKET_Z + keeperDistance };
    return hand === 'left' ? mirrorX(world) : world;
  }
  const position = FIELD_POSITIONS[name];
  const angle = position.angleDeg * Math.PI / 180;
  const distance = position.ring === 'outer' ? deepDistance(angle)
    : name === 'gully' ? Math.max(position.distance, keeperDistance + 2.5) : position.distance;
  const world = {
    x: position.angleDeg % 180 === 0 ? 0 : distance * Math.sin(angle),
    z: WICKET_Z - distance * Math.cos(angle),
  };
  return hand === 'left' ? mirrorX(world) : world;
}

export type FieldPreset = 'pace-attack' | 'pace-defend' | 'spin-attack' | 'spin-defend' | 'death-overs' | 'pace-powerplay' | 'spin-powerplay' | 'spin-spread';

/** Eleven-player fields for common bowling plans. */
export const FIELD_PRESETS: Record<FieldPreset, FieldPositionName[]> = {
  'pace-attack': [
    'bowler', 'wicketkeeper', 'first-slip', 'second-slip', 'gully', 'point',
    'cover', 'mid-off', 'mid-on', 'square-leg', 'fine-leg',
  ],
  // Five on the rope and four saving one: the field most of a limited-overs innings is bowled to.
  'pace-defend': [
    'bowler', 'wicketkeeper', 'point', 'extra-cover', 'mid-on', 'square-leg',
    'third-man', 'deep-cover', 'long-off', 'deep-midwicket', 'fine-leg',
  ],
  'spin-attack': [
    'bowler', 'wicketkeeper', 'first-slip', 'silly-point', 'short-leg', 'point',
    'cover', 'mid-off', 'mid-on', 'midwicket', 'square-leg',
  ],
  'spin-defend': [
    'bowler', 'wicketkeeper', 'short-leg', 'point', 'cover', 'extra-cover',
    'midwicket', 'square-leg', 'long-off', 'long-on', 'deep-midwicket',
  ],
  'death-overs': [
    'bowler', 'wicketkeeper', 'point', 'extra-cover', 'midwicket', 'square-leg',
    'third-man', 'deep-cover', 'long-off', 'long-on', 'deep-square-leg',
  ],
  // The first overs of a limited innings: only two men may stand outside the circle.
  'pace-powerplay': [
    'bowler', 'wicketkeeper', 'first-slip', 'point', 'cover', 'mid-off',
    'mid-on', 'midwicket', 'square-leg', 'third-man', 'fine-leg',
  ],
  'spin-powerplay': [
    'bowler', 'wicketkeeper', 'first-slip', 'point', 'cover', 'mid-off',
    'mid-on', 'midwicket', 'square-leg', 'long-on', 'deep-midwicket',
  ],
  'spin-spread': [
    'bowler', 'wicketkeeper', 'cover-point', 'extra-cover', 'midwicket', 'square-leg',
    'deep-cover', 'long-off', 'long-on', 'deep-midwicket', 'deep-square-leg',
  ],
};

/** Places a preset on the ground, with the keeper standing up for spin. */
export function presetPositions(preset: FieldPreset, hand: BatterHand, keeperDistance?: number): (WorldPosition & { name: FieldPositionName })[] {
  const keeperStandingUp = preset === 'spin-attack' || preset === 'spin-defend';
  return FIELD_PRESETS[preset].map(name => ({ name, ...positionToWorld(name, hand, keeperStandingUp, keeperDistance) }));
}

/** The painted circle has straight sides and a semicircle centred on each set of stumps. */
export function countOutsideCircle(positions: WorldPosition[], circleRadius = INNER_CIRCLE): number {
  return positions.filter(({ x, z }) => Math.hypot(x, Math.max(0, Math.abs(z) - WICKET_Z)) > circleRadius).length;
}

/** Checks the format's outside-circle limit for the nine outfielders. */
export function satisfiesRestriction(preset: FieldPreset, hand: BatterHand, maxOutside: number, circleRadius = INNER_CIRCLE): boolean {
  const fielders = presetPositions(preset, hand).filter(({ name }) => name !== 'bowler' && name !== 'wicketkeeper');
  return countOutsideCircle(fielders, circleRadius) <= maxOutside;
}
