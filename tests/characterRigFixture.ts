import { readFileSync } from 'node:fs';
import { Bone, Group, Matrix4, Object3D } from 'three';
import { HumanRig } from '../apps/web/src/rig';

/** Read the delivered rig's rest nodes. Geometry, textures and a renderer are unnecessary for IK. */
export function characterRig(asset: 'batter' | 'bowler' | 'umpire' | 'fielder') {
  const bytes = readFileSync(`public/assets/${asset}.glb`);
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const joints = new Set<number>(gltf.skins.flatMap((skin: { joints: number[] }) => skin.joints));
  const nodes: Object3D[] = gltf.nodes.map((data: {
    name: string; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[];
  }, i: number) => {
    const o = joints.has(i) ? new Bone() : new Object3D();
    o.name = data.name;
    if (data.matrix) new Matrix4().fromArray(data.matrix).decompose(o.position, o.quaternion, o.scale);
    if (data.translation) o.position.fromArray(data.translation);
    if (data.rotation) o.quaternion.fromArray(data.rotation);
    if (data.scale) o.scale.fromArray(data.scale);
    return o;
  });
  gltf.nodes.forEach((data: { children?: number[] }, i: number) => data.children?.forEach(c => nodes[i].add(nodes[c])));
  const root = new Group();
  gltf.scenes[gltf.scene ?? 0].nodes.forEach((i: number) => root.add(nodes[i]));
  return new HumanRig(root);
}

