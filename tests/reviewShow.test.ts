import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraDirector } from '../apps/web/src/cameraDirector';
import { frameAt, type ReplayFrame } from '../apps/web/src/replay';
import { reviewRows, wave } from '../apps/web/src/ReviewPanel';
import { FAR_THINGS } from '../apps/web/src/render/farBlur';
import { pitchedAt, ReviewScene } from '../apps/web/src/render/reviewScene';
import { cutaway, cutawayAfter, milestone, milestoneShot, REPLAY_ANGLES, replayShot, reviewPicture, WALK, walkPicture, WALK_SECONDS, type ReviewSetting } from '../apps/web/src/render/scenes';
import { BOWLER_CREASE_Z, STRIKER_CREASE_Z } from '../packages/cricket/config';
import { checkSeconds, type Appeal } from '../packages/cricket/review';
import { insideRope } from '../packages/cricket';

const appeal = (over: Partial<Appeal> = {}): Appeal => ({ kind: 'lbw', onField: true, bat: false, tracking: { pitching: 'in line', impact: "umpire's call", wickets: 'missing', at: null }, strokeAttempted: true, margin: 0, runner: 0, end: 'striker', reason: '', t: 3, close: true, ...over });
const set: ReviewSetting = { hand: 1, bowlerSide: 1, release: 2.5, arrive: 3, umpire: { x: -.45, z: -12.2 }, batter: { x: -.55, z: 9.6 }, pitched: .6 };
const at = (a: Appeal, clock: number, stage: 'offer' | 'check' | 'done' = 'check') => reviewPicture({ stage, clock, appeal: a }, set);

describe('the pictures of a review', () => {
  it('come in the order of the checks, each from its own camera', () => {
    const a = appeal(), ids: string[] = []; for (let t = 0; t < checkSeconds(a); t += .1) { const id = at(a, t).shot.id; if (ids.at(-1) !== id) ids.push(id); }
    expect(ids).toEqual(['front-foot', 'edge', 'tracking']);
    expect(at(a, 1, 'offer').shot.id).toBe('umpire-call'); expect(at(a, 4, 'offer').shot.id).toBe('batter-thinks'); expect(at(a, 1, 'done').shot.id).toBe('umpire-answer');
  });
  it('show the front foot as the ball is let go, and the bat as the ball comes past', () => {
    const a = appeal(); expect(Math.abs(at(a, 1.55).at! - set.release)).toBeLessThan(.06);
    const from = at(a, 1.65).at!, to = at(a, 4.95).at!; expect(from).toBeLessThan(a.t - .1); expect(to).toBeGreaterThan(a.t); expect(to - from).toBeLessThan(.4); // in slow motion
  });
  it('draw the path only as far as the check has come', () => {
    const a = appeal(), start = at(a, 5.1).path!, pitching = at(a, 7.15).path!, impact = at(a, 8.65).path!, end = at(a, checkSeconds(a) - .01).path!;
    expect(start.seen).toBeLessThan(.05); expect(pitching.seen).toBeCloseTo(.6, 2); expect(impact).toMatchObject({ seen: 1, going: 0 }); expect(end).toMatchObject({ seen: 1, going: 1 });
  });
  it('stop a run-out at the moment the wicket is broken, level with the right crease', () => {
    for (const [end, z] of [['striker', STRIKER_CREASE_Z], ['bowler', BOWLER_CREASE_Z]] as const) { const p = at(appeal({ kind: 'run-out', onField: null, end }), 5.9); expect(p.at).toBeCloseTo(3); expect(p.shot.pos[2]).toBe(z); expect(Math.abs(p.shot.look[2] - z)).toBeLessThan(.5); expect(p.crease).toBe(end); expect(p.broken).toBe(true); expect(at(appeal({ kind: 'run-out', onField: null, end }), 1).broken).toBe(false); }
  });
});

describe('the board of the third umpire', () => {
  const rows = (a: Appeal, clock: number, stage: 'check' | 'done' = 'check') => reviewRows({ stage, clock, appeal: a } as never).map(r => [r.label, r.value, r.tone]);
  it('tells nothing before its time', () => {
    const a = appeal(); expect(rows(a, 0).every(r => r[1] === '')).toBe(true);
    expect(rows(a, 5.2).filter(r => r[1]).map(r => r[1])).toEqual(['FAIR BALL', 'NO BAT']);
    expect(rows(a, 0, 'done')).toEqual([['FRONT FOOT', 'FAIR BALL', 'plain'], ['EDGE DETECTOR', 'NO BAT', 'red'], ['PITCHING', 'IN LINE', 'red'], ['IMPACT', "UMPIRE'S CALL", 'amber'], ['WICKETS', 'MISSING', 'green']]);
  });
  it('is red for out: a bat saves him from an LBW and is his end when he is caught behind', () => {
    expect(rows(appeal({ bat: true }), 0, 'done').at(-1)).toEqual(['EDGE DETECTOR', 'BAT INVOLVED', 'green']);
    expect(rows(appeal({ kind: 'caught', bat: true, tracking: null }), 0, 'done').at(-1)).toEqual(['EDGE DETECTOR', 'BAT INVOLVED', 'red']);
    expect(rows(appeal({ kind: 'run-out', margin: -.124, tracking: null }), 0, 'done')).toEqual([['AT THE CREASE', 'SHORT BY 12 cm', 'red']]);
    expect(rows(appeal({ kind: 'run-out', margin: .002, tracking: null }), 0, 'done')[0][1]).toBe('HOME BY 1 cm');
  });
  it('shows a spike only for a bat', () => {
    const top = (bat: boolean, pad: boolean, from: number, to: number) => { let m = 0; for (let x = from; x < to; x += .0005) m = Math.max(m, Math.abs(wave(x, bat, pad))); return m; };
    expect(top(false, false, 0, 1)).toBeLessThan(.08); expect(top(true, false, .5, .62)).toBeGreaterThan(.7); expect(top(false, true, .5, .75)).toBeLessThan(.6);
  });
});

it('the recorded ball can be looked up at any moment of it', () => {
  const clip = [9.9, 10, 0, .1, .2, .3].map((time, i) => ({ t: i, snap: { time, phase: 'flight', stage: 'in-play', ball: { x: time, y: 1, z: 0 }, events: [] }, bat: null })) as unknown as ReplayFrame[];
  expect(frameAt(clip, .15)!.snap.ball.x).toBeCloseTo(.15); expect(frameAt(clip, 5)!.snap.time).toBe(.3); expect(frameAt(clip, -1)!.snap.time).toBe(0); expect(frameAt([], 1)).toBeNull();
});

describe('one goes, one comes', () => {
  it('he walks towards the pavilion, the next one comes the other way, both inside the rope and facing where they go', () => {
    for (const hand of [1, -1] as const) for (let t = 0; t < WALK_SECONDS; t += .2) {
      const p = walkPicture(t, hand), q = walkPicture(t + .1, hand), v = { x: p.shot.pos[0], y: 0, z: p.shot.pos[2] };
      if (p.who === q.who) expect(Math.sign(q.z - p.z)).toBe(p.who === 'out' ? 1 : -1);
      expect(p.who).toBe(t < WALK.off ? 'out' : 'new'); expect(Math.hypot(p.dx, p.dz)).toBeCloseTo(1);
      const before = { ...v }; insideRope(v, 1); expect(v).toEqual(before);
      // The camera is in front of him: he comes towards it.
      expect((p.shot.pos[0] - p.x) * p.dx + (p.shot.pos[2] - p.z) * p.dz).toBeGreaterThan(2.5);
    }
  });
  it('a shot is exactly where it says, and the match camera comes back with a cut', () => {
    const d = new CameraDirector(), s = { phase: 'ready', stage: 'between', ball: { x: 0, y: 0, z: 0 }, events: [], runners: [], history: [] } as never, o = { lobby: false, hand: 'right' as const, aspect: 2 };
    d.update(s, 1 / 60, o); const shot = walkPicture(1, 1).shot, v = d.update(s, 1 / 60, { ...o, shot });
    expect(v.position.toArray()).toEqual([...shot.pos]); expect(v.fov).toBe(shot.fov); expect(d.justCut).toBe(true); expect(d.closeUp).toBeGreaterThan(2);
    d.update(s, 1 / 60, { ...o, shot }); expect(d.justCut).toBe(false);
    d.update(s, 1 / 60, o); expect(d.justCut).toBe(true);
  });
});

describe('the path of the ball', () => {
  const track = Array.from({ length: 21 }, (_, i) => ({ x: -.3 + i * .015, y: i < 12 ? 2 - i * .16 : .08 + (i - 12) * .05, z: -9 + i * .9 }));
  it('knows where it pitched', () => { expect(pitchedAt(track, track[12])).toBeCloseTo(.6); expect(pitchedAt(track, null)).toBeGreaterThan(.3); });
  it('is drawn bit by bit, with the ball at its end, and put away again', () => {
    const scene = new ReviewScene(); scene.begin(track, [track[20], { x: 0, y: .6, z: 10.06 }], track[12]);
    const tubes = () => scene.group.children.filter(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.TubeGeometry) as THREE.Mesh<THREE.TubeGeometry>[];
    scene.path({ seen: .5, going: 0 }); expect(tubes()[0].geometry.drawRange.count).toBeGreaterThan(0); expect(tubes()[1].visible).toBe(false); expect(scene.ball.position.z).toBeCloseTo(0, 0);
    scene.path({ seen: 1, going: 1 }); expect(scene.ball.position.z).toBeCloseTo(10.06, 1);
    scene.path(null); expect(tubes().some(t => t.visible)).toBe(false); expect(scene.ball.visible).toBe(false);
    scene.begin([], [], null); expect(tubes()).toHaveLength(0); scene.dispose();
  });
});
it('all that stands round the ground is blurred together: no sharp signs on a soft stand', () => { for (const name of ['StandSigns', 'PhoneTorches', 'CrowdFlags', 'Ribbon', 'BigScreen']) expect(FAR_THINGS.test(name)).toBe(true); });

describe('cinematic angles', () => {
  const o = { hand: 1 as const, ball: 3, bowler: { x: .6, z: -24 }, batter: { x: -.55, z: 9.5 } }, kinds = ['bowler', 'stumps', 'guard', 'crowd', 'crane'] as const;
  it('come after every third ball, in turn, and only when there is time', () => {
    const quiet = { runs: 0, wicket: false }, at = (n: number, spare = 5) => cutawayAfter(n, quiet, spare, false)?.kind;
    expect([1, 2, 3, 4, 5, 6].map(n => !!at(n))).toEqual([false, false, true, false, false, true]);
    expect(new Set([3, 6, 9, 12, 15].map(n => at(n))).size).toBe(5);
    expect(at(3, 2)).toBeUndefined(); expect(cutawayAfter(3, { runs: 4, wicket: false }, 5, false)).toBeNull(); expect(cutawayAfter(3, { runs: 0, wicket: true }, 5, false)).toBeNull();
    expect(cutawayAfter(3, quiet, 9, false)!.seconds).toBeLessThan(2.7);
    for (const n of [3, 6, 9, 12, 15]) expect(cutawayAfter(n, quiet, 5, true)!.kind).not.toBe('guard'); // the other batter is on strike now
  });
  it('move gently, inside the ground and above the grass', () => {
    for (const kind of kinds) for (let t = 0; t < 2.6; t += .1) {
      const a = cutaway(kind, t, o), b = cutaway(kind, t + .1, o); expect(a.id).toBe(b.id); expect(a.pos[1]).toBeGreaterThan(.35); expect(Math.hypot(a.pos[0], a.pos[2])).toBeLessThan(62);
      expect(Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1], b.pos[2] - a.pos[2])).toBeLessThan(.5);
    }
  });
  it('replays are seen from another camera every time, each looking at the batter', () => {
    const seen = REPLAY_ANGLES.map(angle => replayShot(angle, 1, { x: -.6, z: 9.5 }));
    expect(new Set(seen.map(s => s.pos.join())).size).toBe(4);
    for (const s of seen) { const look = [s.look[0] - s.pos[0], s.look[1] - s.pos[1], s.look[2] - s.pos[2]], him = [-.6 - s.pos[0], 1 - s.pos[1], 9.5 - s.pos[2]], l = Math.hypot(...look) * Math.hypot(...him); expect((look[0] * him[0] + look[1] * him[1] + look[2] * him[2]) / l).toBeGreaterThan(.93); }
  });
  it('fifty and a hundred are noticed once', () => {
    expect([milestone(48, 52), milestone(50, 51), milestone(0, 6), milestone(97, 101), milestone(49, 49), milestone(44, 50)]).toEqual([50, 0, 0, 100, 0, 50]);
    expect(milestoneShot(0, 1, { x: 0, z: 9 }).id).toBe(milestoneShot(3, 1, { x: 0, z: 9 }).id);
  });
});
