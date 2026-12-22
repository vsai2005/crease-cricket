import { describe, expect, it } from 'vitest';
import {
  countOutsideCircle, DEEP_INSIDE_ROPE, FIELD_POSITIONS, FIELD_PRESETS, mirrorX, positionToWorld,
  presetPositions, satisfiesRestriction, type FieldPositionName, type FieldPreset,
} from '../packages/cricket/fieldPositions';
import { INNER_CIRCLE, ropeDistance, WICKET_Z } from '../packages/cricket/config';
import { makeField } from '../packages/cricket/fielding';

const STRIKER_Z = WICKET_Z;
const presets = Object.keys(FIELD_PRESETS) as FieldPreset[];
const positionNames = Object.keys(FIELD_POSITIONS) as FieldPositionName[];
const hands = ['right', 'left'] as const;

function expectDistanceBand(name: FieldPositionName, x: number, z: number) {
  const ring = FIELD_POSITIONS[name].ring;
  if (ring === 'outer') {
    const inside = ropeDistance(x, z) - Math.hypot(x, z);
    // Deliberate change (2026-12-23): 1-2 m inside the rope before. A man there cannot run in for a catch that drops short,
    // nor back to the rope; real boundary riders stand a few metres in.
    expect(inside, name).toBeGreaterThanOrEqual(3);
    expect(inside, name).toBeLessThanOrEqual(5);
    expect(inside, name).toBeCloseTo(DEEP_INSIDE_ROPE, 1);
  } else {
    const distance = Math.hypot(x, z - STRIKER_Z);
    const [min, max] = ring === 'close' ? [0.7, 13] : [18, 37];
    expect(distance, name).toBeGreaterThanOrEqual(min);
    expect(distance, name).toBeLessThanOrEqual(max);
  }
}

describe('field presets', () => {
  it.each(presets)('%s has eleven distinct players including the bowler and keeper', preset => {
    const names = FIELD_PRESETS[preset];
    expect(names).toHaveLength(11);
    expect(new Set(names).size).toBe(11);
    expect(names).toEqual(expect.arrayContaining(['bowler', 'wicketkeeper']));
  });

  it.each(presets)('%s places all players in their distance bands for both hands', preset => {
    for (const hand of hands) {
      for (const { name, x, z } of presetPositions(preset, hand)) {
        expectDistanceBand(name, x, z);
      }
      for (const f of makeField(preset, hand, preset.startsWith('spin') ? 0.75 : 10)) {
        expectDistanceBand(f.position, f.homeX, f.homeZ);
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
      expect(keeper?.x).toBeCloseTo(hand === 'left' ? 0.12 : -0.12);
      expect(keeper?.z).toBeCloseTo(STRIKER_Z + 0.7);
    }
  });

  it.each(hands)('sets %s-handed slips level with the keeper at pace and spin depths', hand => {
    for (const [preset, depth] of [['pace-attack', 8], ['spin-attack', 0.75]] as const) {
      const fielders = makeField(preset, hand, depth);
      const keeper = fielders.find(f => f.position === 'wicketkeeper')!;
      const first = fielders.find(f => f.position === 'first-slip')!;
      const offSide = hand === 'right' ? 1 : -1;
      expect(first.homeZ).toBe(keeper.homeZ);
      expect((first.homeX - keeper.homeX) * offSide).toBeCloseTo(1.75);
      const second = fielders.find(f => f.position === 'second-slip');
      if (preset === 'pace-attack') {
        expect(second!.homeZ).toBe(keeper.homeZ);
        expect((second!.homeX - first.homeX) * offSide).toBeCloseTo(1.5);
      }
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

  it('places the bowler on the pitch centreline and the keeper 12 cm off middle', () => {
    const bowler = positionToWorld('bowler', 'right');
    expect(bowler.x).toBe(0);
    expect(bowler.z).toBeCloseTo(-8);
    const keeper = positionToWorld('wicketkeeper', 'right');
    expect(keeper.x).toBe(-0.12);
    expect(keeper.z - STRIKER_Z).toBeGreaterThanOrEqual(2.5);
    expect(keeper.z - STRIKER_Z).toBeLessThanOrEqual(3.5);
  });

  it.each(positionNames)('%s sits in its declared ring', name => {
    const { x, z } = positionToWorld(name, 'right');
    expectDistanceBand(name, x, z);
  });

  it('places square leg on the 30-yard circle', () => {
    const { x, z } = positionToWorld('square-leg', 'right');
    expect(Math.hypot(x, z - STRIKER_Z)).toBeCloseTo(27.43);
  });

  it.each(positionNames)('%s mirrors across the pitch centreline', name => {
    const right = positionToWorld(name, 'right');
    expect(positionToWorld(name, 'left')).toEqual(mirrorX(right));
    expect(mirrorX(mirrorX(right))).toEqual(right);
  });
});

describe('fielding restrictions', () => {
  it('counts every supplied position strictly beyond the circle', () => {
    expect(countOutsideCircle([
      { x: INNER_CIRCLE, z: 0 },
      { x: INNER_CIRCLE + 0.01, z: 0 },
      { x: 0, z: -28 },
      { x: 0, z: WICKET_Z + INNER_CIRCLE },
      { x: 0, z: -WICKET_Z - INNER_CIRCLE - 0.01 },
    ])).toBe(2);
    expect(countOutsideCircle([{ x: 3, z: WICKET_Z + 4 }, { x: -4, z: -WICKET_Z - 4 }], 5)).toBe(1);
  });

  it.each(['pace-powerplay', 'spin-powerplay'] as const)('%s leaves two men outside the circle, as the opening overs of a T20 allow', preset => {
    for (const hand of hands) expect(satisfiesRestriction(preset, hand, 2)).toBe(true);
  });

  it.each(['pace-defend', 'spin-spread', 'death-overs'] as const)('%s has no more than five men out', preset => {
    for (const hand of hands) {
      expect(satisfiesRestriction(preset, hand, 5)).toBe(true);
      expect(satisfiesRestriction(preset, hand, 4)).toBe(false);
    }
  });

  it('allows the attacking pace field with five outside and rejects the death field with two', () => {
    expect(satisfiesRestriction('pace-attack', 'right', 5)).toBe(true);
    expect(satisfiesRestriction('death-overs', 'right', 2)).toBe(false);
  });

  it('accepts a custom radius and excludes the bowler and keeper', () => {
    expect(countOutsideCircle(presetPositions('pace-attack', 'left'), 0)).toBe(10);
    expect(satisfiesRestriction('pace-attack', 'left', 9, 0)).toBe(true);
    expect(satisfiesRestriction('pace-attack', 'left', 8, 0)).toBe(false);
  });
});
