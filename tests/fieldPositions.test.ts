import { describe, expect, it } from 'vitest';
import {
  countOutsideCircle, DEEP_INSIDE_ROPE, FIELD_POSITIONS, FIELD_PRESETS, mirrorX, positionToWorld,
  presetPositions, satisfiesRestriction, type FieldPositionName, type FieldPreset,
} from '../packages/cricket/fieldPositions';
import { ropeDistance } from '../packages/cricket/config';

const STRIKER_Z = 10.06;
const presets = Object.keys(FIELD_PRESETS) as FieldPreset[];
const positionNames = Object.keys(FIELD_POSITIONS) as FieldPositionName[];
const hands = ['right', 'left'] as const;

describe('field presets', () => {
  it.each(presets)('%s has eleven distinct players including the bowler and keeper', preset => {
    const names = FIELD_PRESETS[preset];
    expect(names).toHaveLength(11);
    expect(new Set(names).size).toBe(11);
    expect(names).toEqual(expect.arrayContaining(['bowler', 'wicketkeeper']));
  });

  it.each(presets)('%s keeps outfielders within the rope and clear of the striker', preset => {
    for (const hand of hands) {
      for (const { name, x, z } of presetPositions(preset, hand)) {
        if (name === 'bowler' || name === 'wicketkeeper') continue;
        expect(Math.hypot(x, z), name).toBeLessThan(ropeDistance(x, z) - 2); // inside the boundary rope
        expect(Math.hypot(x, z - STRIKER_Z), name).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('puts two slips and a gully in the attacking pace field', () => {
    expect(FIELD_PRESETS['pace-attack']).toEqual(expect.arrayContaining(['first-slip', 'second-slip', 'gully']));
  });

  it.each(['spin-attack', 'spin-defend'] as const)('%s uses a keeper standing up and a close catcher', preset => {
    expect(FIELD_PRESETS[preset].some(name => name === 'short-leg' || name === 'silly-point')).toBe(true);
    for (const hand of hands) {
      const keeper = presetPositions(preset, hand).find(({ name }) => name === 'wicketkeeper');
      expect(keeper).toMatchObject({ x: 0 });
      expect(keeper?.z).toBeCloseTo(STRIKER_Z + 0.7);
    }
  });
});

describe('field position geometry', () => {
  const offSide: FieldPositionName[] = [
    'point', 'cover', 'gully', 'third-man', 'first-slip', 'mid-off',
    'long-off', 'deep-cover', 'deep-point', 'silly-point',
  ];
  const legSide: FieldPositionName[] = [
    'midwicket', 'square-leg', 'fine-leg', 'mid-on', 'long-on', 'deep-midwicket',
    'deep-square-leg', 'short-leg', 'leg-slip', 'cow-corner', 'long-leg',
  ];

  it.each(offSide)('%s is on the off side for either hand', name => {
    expect(positionToWorld(name, 'right').x).toBeGreaterThan(0);
    expect(positionToWorld(name, 'left').x).toBeLessThan(0);
  });

  it.each(legSide)('%s is on the leg side for either hand', name => {
    expect(positionToWorld(name, 'right').x).toBeLessThan(0);
    expect(positionToWorld(name, 'left').x).toBeGreaterThan(0);
  });

  it.each(['long-off', 'long-on'] as const)('%s is down the ground beyond the bowler', name => {
    expect(positionToWorld(name, 'right').z).toBeLessThan(-20);
  });

  it.each(['fine-leg', 'third-man', 'first-slip'] as const)('%s is behind the striker', name => {
    expect(positionToWorld(name, 'right').z).toBeGreaterThan(STRIKER_Z);
  });

  it('places the bowler and pace keeper on the pitch centreline', () => {
    const bowler = positionToWorld('bowler', 'right');
    expect(bowler.x).toBe(0);
    expect(bowler.z).toBeCloseTo(-8);
    const keeper = positionToWorld('wicketkeeper', 'right');
    expect(keeper.x).toBe(0);
    expect(keeper.z - STRIKER_Z).toBeGreaterThanOrEqual(2.5);
    expect(keeper.z - STRIKER_Z).toBeLessThanOrEqual(3.5);
  });

  it.each(positionNames)('%s sits in its declared ring', name => {
    const { x, z } = positionToWorld(name, 'right');
    const ring = FIELD_POSITIONS[name].ring;
    if (ring === 'outer') {
      // Deep fielders stand a few metres inside the boundary rope along their bearing (the rope is the stadium's oval).
      const inside = ropeDistance(x, z) - Math.hypot(x, z);
      expect(inside).toBeGreaterThanOrEqual(3);
      expect(inside).toBeLessThanOrEqual(DEEP_INSIDE_ROPE + 0.5);
      return;
    }
    const distance = Math.hypot(x, z - STRIKER_Z);
    const [min, max] = { close: [2, 12], inner: [15, 26] }[ring];
    expect(distance).toBeGreaterThanOrEqual(min);
    expect(distance).toBeLessThanOrEqual(max);
  });

  it.each(positionNames)('%s mirrors across the pitch centreline', name => {
    const right = positionToWorld(name, 'right');
    expect(positionToWorld(name, 'left')).toEqual(mirrorX(right));
    expect(mirrorX(mirrorX(right))).toEqual(right);
  });
});

describe('fielding restrictions', () => {
  it('counts every supplied position strictly beyond the circle', () => {
    expect(countOutsideCircle([{ x: 27.43, z: 0 }, { x: 0, z: -28 }, { x: 12, z: 13 }])).toBe(1);
    expect(countOutsideCircle([{ x: 3, z: 4 }, { x: -4, z: -4 }], 5)).toBe(1);
  });

  it('allows the attacking pace field with five outside and rejects the death field with two', () => {
    expect(satisfiesRestriction('pace-attack', 'right', 5)).toBe(true);
    expect(satisfiesRestriction('death-overs', 'right', 2)).toBe(false);
  });

  it('accepts a custom radius and excludes the bowler and keeper', () => {
    expect(countOutsideCircle(presetPositions('pace-attack', 'left'), 0)).toBe(11);
    expect(satisfiesRestriction('pace-attack', 'left', 9, 0)).toBe(true);
    expect(satisfiesRestriction('pace-attack', 'left', 8, 0)).toBe(false);
  });
});
