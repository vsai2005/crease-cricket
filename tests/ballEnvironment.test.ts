import { describe, expect, it } from 'vitest';
import { advanceBall, ballAt } from '../packages/cricket/physics';
import { PITCHES } from '../packages/cricket/surfaces';
import { CricketGame } from '../packages/cricket';

/** One ball model for bowling, batting and fielding: wind (air-relative aerodynamics) and pitch conditions. */
function carry(wind: { x: number; z: number }) {
  const b = ballAt({ x: 0, y: 1, z: 0 }, { x: 0, y: 20, z: -25 }); b.wind.x = wind.x; b.wind.z = wind.z;
  for (let i = 0; i < 2400 && b.bounces === 0; i++) advanceBall(b, 1 / 240, true);
  return { x: b.position.x, z: -b.position.z };
}

describe('ball environment', () => {
  it('a following wind carries a lofted hit further, a head wind shortens it, a cross wind drifts it; calm is unchanged', () => {
    const calm = carry({ x: 0, z: 0 }), tail = carry({ x: 0, z: -6 }), head = carry({ x: 0, z: 6 }), cross = carry({ x: 6, z: 0 });
    expect(tail.z).toBeGreaterThan(calm.z + 2);
    expect(head.z).toBeLessThan(calm.z - 2);
    expect(cross.x).toBeGreaterThan(1);
    expect(Math.abs(calm.x)).toBeLessThan(1e-9);
  });
  it('the bowler aims with the wind: deliveries still pitch on the planned spot in a cross wind', () => {
    for (const wind of [{ x: 0, z: 0 }, { x: 5, z: 0 }]) {
      const g = new CricketGame({ seed: 9, difficulty: 'club', wind });
      g.start();
      for (let i = 0; i < 900 && !g.getSnapshot().delivery?.pitch; i++) g.update(1 / 120);
      const s = g.getSnapshot();
      expect(s.pitchPrediction && s.delivery?.pitch && Math.hypot(s.pitchPrediction.x - s.delivery.pitch.x, s.pitchPrediction.z - s.delivery.pitch.z)).toBeLessThan(0.05);
    }
  });
  it('a damp pitch keeps the ball lower and seams more than a hard one', () => {
    expect(PITCHES.damp.restitution).toBeLessThan(PITCHES.hard.restitution);
    expect(PITCHES.damp.seamResponse).toBeGreaterThan(PITCHES.hard.seamResponse);
  });
});
