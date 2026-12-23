import { describe, expect, it } from 'vitest';
import { skipFoot } from '../apps/web/src/render/skipDown';
import { CHARGE_M, CricketGame } from '../packages/cricket';
import { mapStroke } from '../packages/cricket/manualStroke';
import { restZ } from '../packages/cricket/running';
import { MANUAL_WIND_UP_MS } from '../packages/cricket/timing';

const ways = Array.from({ length: 201 }, (_, i) => i / 200);

describe('coming down the pitch to the ball', () => {
  it('starts and ends with both feet under him', () => {
    for (const front of [true, false]) {
      expect(skipFoot(front, 0)).toEqual({ at: 0, up: 0 });
      expect(skipFoot(front, 1).at).toBeCloseTo(1, 6); expect(skipFoot(front, 1).up).toBeCloseTo(0, 6);
    }
  });
  it('keeps the front foot in front, and each foot within a step of the body', () => {
    for (const w of ways) {
      const f = skipFoot(true, w).at, b = skipFoot(false, w).at;
      expect(f).toBeGreaterThanOrEqual(b - 1e-9);
      expect(Math.max(Math.abs(f - w), Math.abs(b - w)) * CHARGE_M).toBeLessThan(.4);
    }
  });
  it('moves a foot only while it is off the turf', () => {
    for (const front of [true, false]) for (let i = 1; i < ways.length; i++) {
      const was = skipFoot(front, ways[i - 1]), is = skipFoot(front, ways[i]);
      if (!was.up && !is.up) expect(is.at).toBeCloseTo(was.at, 9);
    }
  });
});

describe('after advancing and hitting the ball', () => {
  it('finishes the stroke where he is, and then goes back to his ground or runs', () => {
    let tried = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = new CricketGame({ seed, difficulty: 'club', overs: 5, manualBatting: {} }); g.start();
      let out = false, hitAt = -1, swung = false;
      for (let i = 0; i < 60 * 12; i++) {
        g.update(1 / 60); const s = g.getSnapshot(), arrival = s.manualBatting?.arrival;
        if (s.phase === 'result') break;
        if (!out && s.stage === 'delivery') out = g.charge();
        if (arrival && !swung && s.time >= arrival.contact - MANUAL_WIND_UP_MS / 1000) {
          const m = mapStroke({ sector: 'straight', angle: 0 }, 'front', false); swung = g.swingManual(m.shot, m.clip, m.angle, arrival.contact - MANUAL_WIND_UP_MS / 1000);
        }
        const hit = s.events?.find(e => e.type === 'bat'); if (hit && hitAt < 0) hitAt = hit.t;
        if (out && hitAt > 0 && s.time < hitAt + .85 && s.runners![0].state === 'set') { tried++; expect(restZ('striker') - s.runners![0].z).toBeCloseTo(CHARGE_M, 6); }
      }
    }
    expect(tried).toBeGreaterThan(100);
  });
});
