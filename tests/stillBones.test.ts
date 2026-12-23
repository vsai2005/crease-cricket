import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stillBones } from '../apps/web/src/render/stillBones';

/** A small skinned figure: a root, a frame, a branching chain of bones, a skinned mesh and a ball in one hand. */
function figure() {
  const root = new THREE.Group(), frame = new THREE.Object3D(), bones: THREE.Bone[] = [];
  frame.scale.setScalar(.93); frame.rotation.x = .3;
  root.add(frame);
  for (let i = 0; i < 14; i++) {
    const bone = new THREE.Bone();
    bone.name = `b${i}`; bone.position.set(.1 * i, .4, -.05 * i); bone.rotation.set(.1 * i, -.2, .07 * i);
    (i ? bones[Math.floor((i - 1) / 2)] : frame).add(bone);
    bones.push(bone);
  }
  root.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  frame.add(mesh);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.skeleton.computeBoneTexture();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.1, 4, 3), new THREE.MeshBasicMaterial());
  ball.position.set(.2, .1, 0);
  bones[13].add(ball);
  const scene = new THREE.Scene();
  scene.add(root);
  return { scene, root, bones, mesh, ball };
}
type Figure = ReturnType<typeof figure>;
const nodes = (f: Figure) => { const all: THREE.Object3D[] = []; f.root.traverse(o => all.push(o)); return all; };

describe('players who stand still', () => {
  it('gives the very same numbers as three, whatever moves and whoever asks in between', () => {
    const plain = figure(), quiet = figure();
    stillBones(quiet.root);
    let seed = 7;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let step = 0; step < 400; step++) {
      const both = (act: (f: Figure) => void) => { act(plain); act(quiet); };
      const i = Math.floor(rnd() * 14), j = Math.floor(rnd() * 14), a = rnd(), b = rnd(), what = Math.floor(rnd() * 9);
      const was = quiet.bones[i].quaternion.clone();
      if (what === 0) both(f => f.root.position.set(a * 9, 0, b * 9));
      if (what === 1) both(f => { f.root.scale.x = -f.root.scale.x; });
      if (what === 2) both(f => f.bones[i].quaternion.setFromAxisAngle(new THREE.Vector3(a, b, 1).normalize(), a * 3));
      if (what === 3) both(f => f.bones[i].position.x += a - .5);
      // A pose tried out, looked at and taken back again (as the feet and the gaze do) must not leave its numbers behind.
      if (what === 4) both(f => { f.bones[i].rotation.y += a; f.bones[j].getWorldPosition(new THREE.Vector3()); f.bones[i].quaternion.copy(was); });
      if (what === 5) both(f => f.bones[i].updateMatrixWorld(true));
      if (what === 6) both(f => f.bones[i].updateWorldMatrix(false, true));
      if (what === 7) both(f => { f.root.removeFromParent(); f.root.position.z = a; if (b > .3) f.scene.add(f.root); });
      if (what === 8) both(f => { f.scene.position.x = a; if (!f.root.parent) f.scene.add(f.root); });
      expect(quiet.bones[j].getWorldPosition(new THREE.Vector3()).toArray()).toEqual(plain.bones[j].getWorldPosition(new THREE.Vector3()).toArray());
      expect(quiet.bones[j].getWorldQuaternion(new THREE.Quaternion()).toArray()).toEqual(plain.bones[j].getWorldQuaternion(new THREE.Quaternion()).toArray());
      expect(quiet.bones[i].rotation.toArray()).toEqual(plain.bones[i].rotation.toArray());
      if (step % 3) continue;
      both(f => { if (!f.root.parent) f.scene.add(f.root); f.scene.updateMatrixWorld(); f.mesh.skeleton.update(); });
      const left = nodes(plain), right = nodes(quiet);
      left.forEach((o, k) => expect(right[k].matrixWorld.elements, `${step} ${o.name || o.type}`).toEqual(o.matrixWorld.elements));
      const from = plain.mesh.skeleton.boneMatrices!, to = quiet.mesh.skeleton.boneMatrices!;
      expect(Math.max(...Array.from(from, (v, k) => Math.abs(v - to[k])))).toBeLessThan(1e-5); // a hundredth of a millimetre
    }
  });

  it('sends the bones to the graphics chip only when one has moved', () => {
    const f = figure();
    stillBones(f.root);
    const draw = () => { f.scene.updateMatrixWorld(); f.mesh.skeleton.update(); return f.mesh.skeleton.boneTexture!.version; };
    const first = draw();
    expect(draw()).toBe(first);
    f.bones[5].getWorldPosition(new THREE.Vector3());
    expect(draw()).toBe(first);
    f.bones[5].rotation.x += .1;
    expect(draw()).toBe(first + 1);
    expect(draw()).toBe(first + 1);
    f.root.position.x += 1;
    expect(draw()).toBe(first + 2);
  });

  it('fills a new bone texture completely', () => {
    const f = figure();
    stillBones(f.root);
    f.scene.updateMatrixWorld(); f.mesh.skeleton.update();
    const before = Array.from(f.mesh.skeleton.boneMatrices!);
    f.mesh.skeleton.dispose();
    f.mesh.skeleton.boneMatrices!.fill(0);
    f.mesh.skeleton.computeBoneTexture();
    f.mesh.skeleton.update();
    expect(Array.from(f.mesh.skeleton.boneMatrices!).slice(0, 14 * 16)).toEqual(before.slice(0, 14 * 16));
  });
});
