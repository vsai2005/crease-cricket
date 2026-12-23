import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CLOTH_GLSL, CLOTH_PIXEL, ClothMotion, LOOSE } from '../apps/web/src/render/clothMotion';
import { FOLDS_GLSL, packFolds } from '../apps/web/src/render/clothFolds';
import { badge } from '../apps/web/src/render/onePiece';

/** A figure in the pose it was modelled in: arms out along x, feet at 0. */
function figure(thighs = false) {
  const root = new THREE.Bone(), bones: THREE.Bone[] = [root];
  const add = (name: string, x: number, y: number) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, 0); root.add(b); bones.push(b); };
  add('spine_01', 0, 1.05); add('spine_03', 0, 1.3);
  for (const [side, k] of [['_l', 1], ['_r', -1]] as const) {
    add('upperarm' + side, .18 * k, 1.42); add('lowerarm' + side, .45 * k, 1.42); add('calf' + side, .1 * k, .5); add('foot' + side, .1 * k, .08);
  }
  if (thighs) { add('thigh_l', .1, .95); add('thigh_r', -.1, .95); }
  while (bones.length < 70) { const b = new THREE.Bone(); root.add(b); bones.push(b); }
  root.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  const cloth = new ClothMotion(mesh);
  const pixel = (i: number) => Array.from((mesh.skeleton.boneMatrices as Float32Array).slice((70 * 4 + CLOTH_PIXEL + i) * 4, (70 * 4 + CLOTH_PIXEL + i + 1) * 4));
  const frame = (dt = 1 / 60, reach = 1) => { root.updateMatrixWorld(true); cloth.step(dt, reach); };
  return { root, mesh, cloth, pixel, frame };
}
const long = (v: number[]) => Math.hypot(v[0], v[1], v[2]);

describe('loose cloth', () => {
  it('tells the folds how far each knee and the hips are bent, and nothing of a player too far away', () => {
    const { mesh, pixel, frame } = figure(true), bone = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
    frame();
    expect(pixel(5).slice(1).map(v => Math.round(v * 100))).toEqual([0, 0, 0]);
    bone('foot_l').position.set(.1, .5, -.42); // the knee at +x at a right angle, the other leg straight
    frame();
    const [, near, other, hips] = pixel(5);
    expect(near).toBeGreaterThan(.95); expect(other).toBeLessThan(.02); expect(hips).toBeLessThan(.02);
    bone('spine_03').position.set(0, 1.17, .22); // and he bends down
    frame();
    expect(pixel(5)[3]).toBeGreaterThan(.3);
    frame(1 / 60, 0);
    expect(pixel(5)).toEqual([0, 0, 0, 0]);
  });

  it('hardly moves on a player who stands, and still ripples', () => {
    const { pixel, frame } = figure();
    for (let i = 0; i < 120; i++) frame();
    for (let i = 0; i < 5; i++) { expect(long(pixel(i))).toBeLessThan(.015); expect(pixel(i)[3]).toBeGreaterThan(.001); }
  });

  it('trails behind a runner, swings past him when he stops, and comes to rest', () => {
    const { root, pixel, frame } = figure();
    for (let i = 0; i < 120; i++) { root.position.z += 7 / 60; frame(); }
    for (let i = 0; i < 5; i++) expect(pixel(i)[2]).toBeLessThan(-.02);
    let forward = -1;
    for (let i = 0; i < 40; i++) { frame(); forward = Math.max(forward, pixel(0)[2]); }
    expect(forward).toBeGreaterThan(.012);
    for (let i = 0; i < 120; i++) frame();
    expect(Math.abs(pixel(0)[2])).toBeLessThan(.006);
  });

  it('is given in the frame the body was modelled in, so a runner who turns still trails cloth behind his back', () => {
    const { root, pixel, frame } = figure();
    root.rotation.y = Math.PI / 2; // his front (+z) now faces +x
    for (let i = 0; i < 120; i++) { root.position.x += 7 / 60; frame(); }
    expect(pixel(0)[2]).toBeLessThan(-.02);
    expect(Math.abs(pixel(0)[0])).toBeLessThan(.01);
  });

  it('never leaves the body by more than its slack, whatever the frame rate', () => {
    for (const dt of [1 / 120, 1 / 30, 1 / 10]) {
      const { root, pixel, frame } = figure();
      for (let i = 0; i < 300; i++) {
        root.position.x = 1.2 * Math.sin(i * dt * 9); frame(dt);
        for (let k = 0; k < 5; k++) { expect(long(pixel(k))).toBeLessThanOrEqual(LOOSE + 1e-6); expect(pixel(k).every(Number.isFinite)).toBe(true); }
      }
    }
  });

  it('is not thrown about by a cut to another place', () => {
    const { root, pixel, frame } = figure();
    for (let i = 0; i < 60; i++) frame();
    const before = pixel(0);
    root.position.set(30, 0, -20); frame();
    expect(Math.hypot(...pixel(0).slice(0, 3).map((v, i) => v - before[i]))).toBeLessThan(.004);
  });

  it('leaves the number on the shirt alone, and is wiped out of reach', () => {
    const { mesh, pixel, frame } = figure();
    badge(mesh.skeleton, undefined); frame();
    expect(Array.from((mesh.skeleton.boneMatrices as Float32Array).slice(70 * 16, 70 * 16 + 4))).toEqual([0, 0, 1, 0]);
    frame(1 / 60, 0);
    for (let i = 0; i < 6; i++) expect(pixel(i)).toEqual([0, 0, 0, 0]);
    const version = mesh.skeleton.boneTexture!.version;
    frame(1 / 60, 0);
    expect(mesh.skeleton.boneTexture!.version).toBe(version); // nothing to send again
  });

  it('hooks into parts of three.js that exist', () => {
    const shader = THREE.ShaderLib.physical.vertexShader;
    for (const chunk of ['skinning_pars_vertex', 'beginnormal_vertex', 'begin_vertex']) expect(shader).toContain(`#include <${chunk}>`);
    expect(shader.indexOf('#include <beginnormal_vertex>')).toBeLessThan(shader.indexOf('#include <begin_vertex>'));
    expect(THREE.ShaderChunk.skinning_pars_vertex).toContain('boneTexture');
    expect(CLOTH_GLSL).toContain('vec3 clothMove(');
  });
});

describe('folds in the cloth', () => {
  it('takes the four grey pictures as the four channels of one', () => {
    const n = 512 * 512, grey = new Uint8Array(n * 4 * 4);
    for (let i = 0; i < n * 4; i++) grey[i * 4] = Math.floor(i / n) * 10 + i % 7;
    const out = packFolds(grey, 4);
    for (const i of [0, 5, n - 1]) expect(Array.from(out.slice(i * 4, i * 4 + 4))).toEqual([0, 1, 2, 3].map(c => c * 10 + (c * n + i) % 7));
  });
  it('asks nothing of the shader it is put into but the picture', () => {
    expect(FOLDS_GLSL).toContain('vec3 foldedCloth(');
    expect(FOLDS_GLSL).not.toContain('vViewPosition'); // declared later in some of three's shaders: the players vanished
  });
});
