import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bodySticks, shadeBody } from '../apps/web/src/render/bodyShade';
import { layerPose, samplePose } from '../apps/web/src/render/samplePose';
import { partyCamera, WicketParty } from '../apps/web/src/render/wicketParty';
import { CricketGame } from '../packages/cricket';
import { characterRig } from './characterRigFixture';

const clips = new Map((JSON.parse(readFileSync('public/assets/anim/match_moves.json', 'utf8')) as { clips: object[] }).clips.map(c => THREE.AnimationClip.parse(c as never)).map(c => [c.name, c]));
const at = (rig: ReturnType<typeof characterRig>, bone: string) => rig.root.worldToLocal(rig.b(bone).getWorldPosition(new THREE.Vector3()));
const posed = (name: string, k: number) => { const rig = characterRig('fielder'), clip = clips.get(name)!; samplePose(rig, clip, clip.duration * k, true); rig.root.updateMatrixWorld(true); return rig; };

describe('movement recorded from people', () => {
  it('is all there, and turns only bones the players have', () => {
    expect([...clips.keys()].sort()).toEqual(['Cel_ArmsUp', 'Cel_Fist', 'Cel_FiveHigh', 'Cel_Glad', 'Cel_Wings', 'Go_Jog', 'Go_Run', 'Go_Walk', 'Stand_Easy', 'Stand_Hips', 'Walk_Sad']);
    const rig = characterRig('fielder');
    for (const c of clips.values()) for (const t of c.tracks) { expect(() => rig.b(t.name.split('.')[0]), t.name).not.toThrow(); expect(t.values.every(Number.isFinite)).toBe(true); }
  });
  it('stands on the ground with the knees nearly straight and the hands beside the thighs, thumbs ahead', () => {
    const rest = characterRig('fielder'); rest.root.updateMatrixWorld(true); const sole = at(rest, 'ball_l').y;
    for (let k = 0; k < 1; k += .1) {
      const rig = posed('Stand_Easy', k), low = Math.min(at(rig, 'ball_l').y, at(rig, 'ball_r').y);
      expect(Math.abs(low - sole)).toBeLessThan(.03);
      expect(at(rig, 'Head').y).toBeGreaterThan(at(rest, 'Head').y - .1);
      for (const [side, x] of [['l', 1], ['r', -1]] as const) {
        const hand = at(rig, `hand_${side}`), hip = at(rig, `thigh_${side}`), palm = rig.palmNormal(side).transformDirection(rig.root.matrixWorld.clone().invert());
        expect(hand.y).toBeLessThan(hip.y + .08); expect(Math.abs(hand.x - hip.x)).toBeLessThan(.35);
        expect(palm.x * x).toBeLessThan(-.7); // to the thigh
        expect(at(rig, `thumb_02_${side}`).z).toBeGreaterThan(at(rig, `pinky_02_${side}`).z);
      }
    }
  });
  it('runs round without a jump where it starts again', () => {
    for (const name of ['Stand_Easy', 'Stand_Hips']) { const end = posed(name, .9999), start = posed(name, 0); for (const b of ['hand_l', 'hand_r', 'Head', 'foot_l']) expect(at(end, b).distanceTo(at(start, b)), name + b).toBeLessThan(.03); }
  });
  it('lays only the asked share of an upper body over the legs of another movement', () => {
    const rig = characterRig('fielder'), wings = clips.get('Cel_Wings')!, was = rig.b('upperarm_l').quaternion.clone(), leg = rig.b('thigh_l').quaternion.clone();
    layerPose(rig, wings, .6, 0); expect(rig.b('upperarm_l').quaternion.angleTo(was)).toBeLessThan(1e-3);
    layerPose(rig, wings, .6, 1); const all = rig.b('upperarm_l').quaternion.angleTo(was); expect(all).toBeGreaterThan(.3);
    rig.b('upperarm_l').quaternion.copy(was); layerPose(rig, wings, .6, .5); expect(rig.b('upperarm_l').quaternion.angleTo(was)).toBeCloseTo(all / 2, 2);
    layerPose(rig, wings, .6, 1, /^Head$/); expect(rig.b('upperarm_l').quaternion.angleTo(was)).toBeCloseTo(all / 2, 2);
    expect(rig.b('thigh_l').quaternion.angleTo(leg)).toBeLessThan(1e-3);
  });
  it('closes a hand towards its palm, not sideways', () => {
    for (const side of ['l', 'r'] as const) {
      const rig = characterRig('fielder'); rig.root.updateMatrixWorld(true);
      const tip = (f: string) => rig.b(`${f}_03_${side}`).getWorldPosition(new THREE.Vector3()), palm = rig.palmNormal(side).normalize(), across = tip('index').sub(tip('pinky')).normalize();
      for (const f of ['index', 'middle', 'ring', 'pinky']) {
        rig.grip(side, 0); rig.root.updateMatrixWorld(true); const open = tip(f); rig.grip(side, .5); rig.root.updateMatrixWorld(true); const way = tip(f).sub(open);
        expect(way.dot(palm), f + side).toBeGreaterThan(.03); expect(Math.abs(way.dot(across)), f + side).toBeLessThan(.015);
      }
    }
  });
  it('closes a resting hand: the thumb lies by the forefinger', () => {
    const rig = characterRig('fielder'), gap = () => { rig.root.updateMatrixWorld(true); return at(rig, 'thumb_03_l').distanceTo(at(rig, 'index_02_l')); }, open = gap();
    rig.relax('l'); expect(gap()).toBeLessThan(open * .8);
  });
});

describe('the soft shade of a body on itself', () => {
  const skeletonOf = (rig: ReturnType<typeof characterRig>) => { const bones: THREE.Bone[] = []; rig.root.traverse(o => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); }); return new THREE.Skeleton(bones); };
  it('sends where the limbs are to the graphics card, beside the bones, and nothing for a man far away', () => {
    const rig = posed('Stand_Easy', .2), skeleton = skeletonOf(rig); skeleton.update(); const bones = Float32Array.from(skeleton.boneMatrices!.subarray(0, skeleton.bones.length * 16));
    bodySticks(rig, skeleton, true);
    const sent = (skeleton.boneMatrices as Float32Array).subarray(skeleton.bones.length * 16), spine = [...sent].findIndex((v, i) => i % 4 === 3 && Math.abs(v - .135) < 1e-6);
    expect(spine).toBeGreaterThan(0);
    expect(new THREE.Vector3().fromArray(sent, spine - 3).distanceTo(rig.b('pelvis').getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-4);
    expect(Float32Array.from(skeleton.boneMatrices!.subarray(0, skeleton.bones.length * 16))).toEqual(bones);
    bodySticks(rig, skeleton, false); expect(sent[spine]).toBe(0);
  });
  it('goes on a material once and keeps what its shader already did', () => {
    const m = new THREE.MeshLambertMaterial(); let own = 0; m.onBeforeCompile = () => { own++; };
    shadeBody(m, 70); const once = m.onBeforeCompile; shadeBody(m, 70); expect(m.onBeforeCompile).toBe(once);
    const shader = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} };
    m.onBeforeCompile(shader as never, null as never);
    expect(own).toBe(1); expect(shader.vertexShader).toContain('bodyOpen('); expect(shader.fragmentShader).toContain('indirectDiffuse *= vBodyOpen'); expect(m.customProgramCacheKey()).toContain('-body70');
  });
});

it('nobody runs through the lens of the celebration', () => {
  for (let seed = 1; seed < 9; seed++) for (const side of [1, -1] as const) {
    const g = new CricketGame({ seed, difficulty: 'club' }); g.start(); g.update(1 / 60); const fs = g.getSnapshot().fielders!, p = new WicketParty(), star = fs.find(f => f.role === 'bowler')!, from = { x: star.x, z: star.z };
    p.start(fs, star.id, side); expect(p.size).toBeGreaterThanOrEqual(4);
    for (let t = 0; t < 3.6; t += 1 / 60) { p.step(1 / 60, fs); const c = partyCamera(from, p.centre!, side, t); for (const f of fs) if (p.mood(f.id) === 'mate' && f.role === 'fielder') { const v = p.view(f); expect(Math.hypot(v.x - c.x, v.z - c.z), `seed ${seed} side ${side} t ${t.toFixed(1)}`).toBeGreaterThan(1.4); } }
  }
});
