import { MathUtils, Vector3 } from 'three';
import { poseBowler, pinBowlerAnkle } from '../apps/web/src/poses';
import { characterRig } from './characterRigFixture';
import { describe, expect, it } from 'vitest';
import { BOWLERS, BOWL_CLIP_RELEASE, bowlerApproach, bowlingPlantTime, bowlingTimeline, bowlerSideX, chooseDelivery, releasePoint, RELEASE_BEHIND_FOOT, type BowlerProfile } from '../packages/cricket/bowling';
import { BOWLER_CREASE_Z } from '../packages/cricket/config';
import { makeRunners } from '../packages/cricket/running';
import { makeField } from '../packages/cricket/fielding';
import { CricketGame } from '../packages/cricket';

// Playability V4 regression: right-arm over released on the leg side (x -0.20), the drawn bowler ran through the
// non-striker's stumps, and the hand 0.35 m ahead of the crease put the drawn front foot 0.6 m over the line.
const variants: BowlerProfile[] = [];
for (const b of Object.values(BOWLERS)) for (const arm of ['right', 'left'] as const) for (const side of ['over', 'around'] as const) variants.push({ ...b, arm, side });

describe('bowler geometry', () => {
  it('right-arm over runs in and releases on the off side (+x), around on the leg side; left-arm mirrors', () => {
    expect(bowlerSideX({ arm: 'right', side: 'over' })).toBe(1);
    expect(bowlerSideX({ arm: 'right', side: 'around' })).toBe(-1);
    expect(bowlerSideX({ arm: 'left', side: 'over' })).toBe(-1);
    expect(bowlerSideX({ arm: 'left', side: 'around' })).toBe(1);
    for (const b of variants) for (const crease of ['close', 'normal', 'wide'] as const) for (const j of [-1, 0, 1]) {
      const r = releasePoint(b, crease, j, j), side = bowlerSideX(b), armX = b.arm === 'right' ? 1 : -1;
      expect(Math.sign(r.x)).toBe(side); // the hand is on the bowler's side of the stumps
      const bodyX = r.x + 0.25 * armX; // the body is 0.25 m to the bowling hand's left (right-armer)
      expect(bodyX * side).toBeGreaterThanOrEqual(0.4); // clear of the stumps (half-width 0.114 m + the body)
      expect(Math.abs(r.x)).toBeLessThanOrEqual(1.32); // inside the return crease
      if (b.side === 'over') expect(Math.abs(r.x)).toBeLessThan(Math.abs(bodyX)); // over: arm next to the stumps
    }
  });
  it('the front foot lands legally unless the bowler oversteps, and the hand stays consistent with it', () => {
    let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let legal = 0, noBalls = 0;
    for (let i = 0; i < 4000; i++) {
      const b = variants[i % variants.length];
      const d = chooseDelivery({ hand: i % 2 ? 'left' : 'right', difficulty: 'club', bowler: b, history: [], score: 0, wickets: 0, ballsRemaining: 6, target: 18, wear: 0, pitchKind: 'hard' }, random);
      expect(d.release.z).toBeCloseTo(d.frontFootZ - RELEASE_BEHIND_FOOT, 9);
      const heel = d.frontFootZ - 0.15;
      if (heel <= BOWLER_CREASE_Z) legal++; else noBalls++;
      // Either clearly legal (heel at least 5 cm behind the line) or a clear overstep: nothing on the line by accident.
      const past = d.frontFootZ - BOWLER_CREASE_Z;
      expect(past <= 0.1 + 1e-9 || past >= 0.17 - 1e-9).toBe(true);
    }
    // Oversteps still happen (profiles have overstep 0-2 %), but rarely.
    expect(noBalls / (legal + noBalls)).toBeGreaterThan(0.002);
    expect(noBalls / (legal + noBalls)).toBeLessThan(0.03);
  });
  it('keeps the planted front foot within 1 cm through release for each approach profile', () => {
    for (const bowler of Object.values(BOWLERS)) {
      const timeline = bowlingTimeline(bowler);
      const plant = timeline.runup + timeline.action * bowlingPlantTime(bowler.style) / BOWL_CLIP_RELEASE;
      const { z: releaseZ } = releasePoint(bowler);
      // The clip holds the ankle in character space from FFC, and calibration anchors it to the engine landing point.
      const frontFootZ = (t: number) => releaseZ + RELEASE_BEHIND_FOOT + bowlerApproach(timeline, t).offset;
      for (let i = 0; i <= 30; i++) {
        const t = plant + (timeline.release - plant) * i / 30;
        expect(Math.abs(frontFootZ(t) - frontFootZ(plant))).toBeLessThan(0.01);
      }
      expect(frontFootZ(timeline.release)).toBeCloseTo(releaseZ + RELEASE_BEHIND_FOOT, 9);
      expect(bowlerApproach(timeline, timeline.runup).speed).toBeCloseTo(timeline.topSpeed, 9);
    }
  });

  it('pins the procedural rig at the release-relative crease position for pace and spin', () => {
    const rig = characterRig('bowler');
    const p = (name: string) => rig.b(name).getWorldPosition(new Vector3());
    const elbow = () => MathUtils.radToDeg(p('upperarm_r').sub(p('lowerarm_r')).angleTo(p('hand_r').sub(p('lowerarm_r'))));
    for (const profile of Object.values(BOWLERS)) {
      const timeline = bowlingTimeline(profile);
      const { style } = profile, release = releasePoint(profile);
      rig.root.position.set(0, 0, 0);
      rig.root.scale.setScalar(1);
      poseBowler(rig, BOWL_CLIP_RELEASE, style);
      const scale = MathUtils.clamp(release.y / p('middle_01_r').y, .95, 1.12);
      rig.root.scale.setScalar(scale);
      poseBowler(rig, BOWL_CLIP_RELEASE, style);
      const hand = p('middle_01_r');
      const root = new Vector3(release.x - hand.x, 0, release.z - hand.z);
      const plant = p('foot_l').add(root);
      plant.z = release.z + RELEASE_BEHIND_FOOT;
      const start = bowlingPlantTime(style);
      const releaseElbow = elbow();
      let drift = 0, peakTime = start;
      for (let i = 0; i <= 30; i++) {
        const t = start + (BOWL_CLIP_RELEASE - start) * i / 30;
        rig.root.position.copy(root);
        rig.root.position.z += bowlerApproach(timeline, timeline.runup + timeline.action * t / BOWL_CLIP_RELEASE).offset;
        poseBowler(rig, t, style);
        pinBowlerAnkle(rig, plant, 1);
        const f = p('foot_l');
        const error = Math.hypot(f.x - plant.x, f.z - plant.z);
        if (error > drift) { drift = error; peakTime = t; }
      }
      expect(drift, `${profile.name} at ${peakTime.toFixed(3)} s`).toBeLessThan(.01);
      expect(releaseElbow, style).toBeGreaterThan(168);
      expect(Math.abs(p('middle_01_r').y - release.y), style).toBeLessThan(.03);
      expect(p('middle_01_r').z, style).toBeCloseTo(release.z, 6);
    }
  });

  it('the non-striker stands on the other side of the stumps from the bowler, clear of the striker\'s lane', () => {
    for (const hand of ['right', 'left'] as const) for (const side of [1, -1] as const) {
      const [striker, non] = makeRunners(hand, side);
      expect(Math.sign(non.x)).toBe(-side);
      expect(Math.abs(non.x)).toBeGreaterThanOrEqual(1);
      if (Math.sign(striker.x) === Math.sign(non.x)) expect(Math.abs(non.x - striker.x)).toBeGreaterThanOrEqual(0.8);
    }
  });
  it("the bowler's home and follow-through are on his own side, away from the pitch (over and around)", () => {
    for (const side of [1, -1] as const) {
      const bowler = makeField('pace-attack', 'right', 1.5, side).find(f => f.role === 'bowler')!;
      expect(Math.sign(bowler.x)).toBe(side);
    }
    (BOWLERS as Record<string, BowlerProfile>).__around = { ...BOWLERS.swing, side: 'around' };
    try {
      for (const name of ['swing', '__around']) {
        const g = new CricketGame({ seed: 3, difficulty: 'club', bowler: name, target: 18 });
        const side = bowlerSideX(BOWLERS[name]);
        g.start(); let rel: number | null = null, maxAway = -Infinity;
        for (let i = 0; i < 60 * 8 && g.getSnapshot().phase !== 'result'; i++) {
          g.update(1 / 60); const s = g.getSnapshot();
          if (s.stage === 'delivery' && rel === null) rel = s.delivery!.release.x;
          const b = s.fielders?.find(f => f.role === 'bowler');
          if (rel !== null && b) maxAway = Math.max(maxAway, (b.x - rel) * side);
          if (b && s.stage !== 'runup') expect(Math.abs(b.x) + Math.abs(b.z + 10.06)).toBeGreaterThan(0.35); // never at the stumps
        }
        expect(rel).not.toBeNull(); expect(maxAway).toBeGreaterThan(0.3); // veers away on his own side
      }
    } finally { delete (BOWLERS as Record<string, BowlerProfile>).__around; }
  });
});
