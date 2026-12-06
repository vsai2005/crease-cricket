import { describe, expect, it } from 'vitest';
import { aimLabel, aimShape, NO_AIM } from '../apps/web/src/keyAim';
import { CricketGame } from '../packages/cricket';

describe('directional keyboard batting', () => {
  it('no arrows = preset shot; down alone = block; up lofts; screen right is off side for a right-hander', () => {
    expect(aimShape(NO_AIM, 1)).toBeUndefined();
    expect(aimShape({ ...NO_AIM, down: true }, 1)!.speed).toBeLessThan(5);
    expect(aimShape({ ...NO_AIM, up: true }, 1)!.elevDeg).toBeGreaterThan(15);
    expect(aimShape({ ...NO_AIM, right: true }, 1)!.angleDeg).toBeGreaterThan(30);
    expect(aimShape({ ...NO_AIM, right: true }, -1)!.angleDeg).toBeLessThan(-30); // left-hander: screen right = leg
    expect(aimLabel({ ...NO_AIM, left: true, up: true }, 1)).toBe('Lofted · leg side');
  });
  it('the aimed shot goes where it was aimed (keyboard / classic engine)', () => {
    const fly = (k: typeof NO_AIM) => {
      const g = new CricketGame({ seed: 11, difficulty: 'practice' }); g.start();
      let s = g.getSnapshot();
      while (s.time < s.contactTime - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 240, s.contactTime - s.time)); s = g.getSnapshot(); }
      g.swing('straight', 0.8, 0, aimShape(k, 1));
      const a = { ...g.getSnapshot().ball }; for (let i = 0; i < 30; i++) g.update(1 / 120); const b = g.getSnapshot().ball;
      return Math.atan2(b.x - a.x, -(b.z - a.z)) * 180 / Math.PI;
    };
    expect(fly({ ...NO_AIM, right: true })).toBeGreaterThan(10);
    expect(fly({ ...NO_AIM, left: true })).toBeLessThan(-10);
  });
});
