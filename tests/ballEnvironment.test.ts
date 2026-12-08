import { describe, expect, it } from 'vitest';
import { advanceBall, ballAt } from '../packages/cricket/physics';
import { OUTFIELDS, PITCHES } from '../packages/cricket/surfaces';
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

describe('outfield sliding and rolling', () => {
  it('outfield roll: a 25 m/s rolling ball stops after 65-85 m on a standard outfield (provisional), further on fast', () => {
    const dist = (of: keyof typeof OUTFIELDS, v: number) => { const b = ballAt({ x: 0, y: 0.036, z: 0 }, { x: 0, y: 0, z: v }); b.grounded = true; b.spin.x = v / 0.036; b.outfield = OUTFIELDS[of]; for (let i = 0; i < 120 * 60 && !b.stopped; i++) advanceBall(b, 1 / 120, true); return b.position.z; };
    const std = dist('standard', 25);
    expect(std).toBeGreaterThan(65); expect(std).toBeLessThan(85);
    expect(dist('fast', 25)).toBeGreaterThan(std); expect(dist('slow', 25)).toBeLessThan(std);
  });
  it('a ball landing without spin skids, then rolls at ~5/7 of its speed (solid sphere); a rolling ball does not skid', () => {
    const skid = ballAt({ x: 0, y: 0.036, z: 0 }, { x: 0, y: 0, z: 20 }); skid.grounded = true; skid.outfield = { ...OUTFIELDS.standard, grassDrag: 0 }; // solid-sphere physics only (the skid runs onto the outfield)
    let rolledAt = -1;
    for (let i = 0; i < 1200 && rolledAt < 0; i++) { advanceBall(skid, 1 / 120, true); if (Math.abs(skid.velocity.z - skid.spin.x * 0.036) < 0.06) rolledAt = skid.velocity.z; }
    expect(rolledAt).toBeGreaterThan(20 * 5 / 7 * 0.85); expect(rolledAt).toBeLessThan(20 * 5 / 7 * 1.02);
    const rolling = ballAt({ x: 0, y: 0.036, z: 0 }, { x: 0, y: 0, z: 20 }); rolling.grounded = true; rolling.spin.x = 20 / 0.036;
    advanceBall(rolling, 1 / 120, true);
    expect(rolling.velocity.z).toBeGreaterThan(19.9);
  });
});
