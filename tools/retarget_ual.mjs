// Retarget Quaternius Universal Animation Library clips (CC0) onto the game's player rig.
// The library skeleton has the game's bone names but not its rest pose (neck 17 deg, spine_03 14 deg, hips 5 cm wider),
// so tracks cannot be copied. Per frame: delta = W_src(t) * W_src_rest^-1 (each bone's turn away from its rest, in
// world space); W_tgt(t) = delta * W_tgt_rest; local = W_tgt(parent, t)^-1 * W_tgt(t). The pelvis translation is the
// source's offset from rest scaled by the pelvis-height ratio. Also reports each loop's stride (how far a planted foot
// travels per cycle), which the game's foot-locked locomotion needs.
// Usage: node tools/retarget_ual.mjs <target rig .glb> <out.json> <src.glb>:<Clip>=<Name>[,<Clip>=<Name>] ...
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';

function readGlb(file) {
  const b = readFileSync(file);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8'));
  const binStart = 20 + jsonLength + 8;
  const bin = binStart < b.length ? b.subarray(binStart, binStart + b.readUInt32LE(20 + jsonLength)) : null;
  return { json, bin };
}

function accessor({ json, bin }, index) {
  const a = json.accessors[index], view = json.bufferViews[a.bufferView];
  if (a.componentType !== 5126) throw new Error(`accessor ${index}: componentType ${a.componentType} (float only)`);
  if (view.extensions?.EXT_meshopt_compression) throw new Error('meshopt-compressed animation data is not supported');
  const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  const stride = view.byteStride ?? n * 4, out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++)
    out[i * n + k] = bin.readFloatLE((view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride + k * 4);
  return out;
}

/** Rest skeleton from glTF node TRS (JSON only, so a compressed game asset works): parent links and world matrices. */
function skeleton(glb) {
  const nodes = glb.json.nodes, parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach(c => { parent[c] = i; }));
  const local = nodes.map(n => ({
    t: new THREE.Vector3(...(n.translation ?? [0, 0, 0])),
    r: new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
    s: new THREE.Vector3(...(n.scale ?? [1, 1, 1])),
  }));
  const byName = new Map(nodes.map((n, i) => [n.name, i]));
  return { nodes, parent, local, byName };
}

/** World matrices for one pose; `pose` overrides local rotation / translation per node index. */
function world(sk, pose = new Map()) {
  const m = new Array(sk.nodes.length);
  const visit = i => {
    if (m[i]) return m[i];
    const l = sk.local[i], p = pose.get(i);
    const mat = new THREE.Matrix4().compose(p?.t ?? l.t, p?.r ?? l.r, l.s);
    m[i] = sk.parent[i] >= 0 ? visit(sk.parent[i]).clone().multiply(mat) : mat;
    return m[i];
  };
  sk.nodes.forEach((_, i) => visit(i));
  return m;
}
const rotOf = m => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));

function sampleTrack(times, values, n, t, out) {
  let i = 0;
  while (i < times.length - 2 && times[i + 1] < t) i++;
  const span = times[i + 1] - times[i], k = span > 0 ? THREE.MathUtils.clamp((t - times[i]) / span, 0, 1) : 0;
  if (n === 4) {
    const a = new THREE.Quaternion().fromArray(values, i * 4), b = new THREE.Quaternion().fromArray(values, Math.min(i + 1, times.length - 1) * 4);
    return out.copy(a.slerp(b, k));
  }
  const a = new THREE.Vector3().fromArray(values, i * 3), b = new THREE.Vector3().fromArray(values, Math.min(i + 1, times.length - 1) * 3);
  return out.copy(a.lerp(b, k));
}

const [targetFile, outFile, ...specs] = process.argv.slice(2);
const target = skeleton(readGlb(targetFile));
const targetRest = world(target);
const clips = [], report = {};
for (const spec of specs) {
  const [file, list] = spec.split(/:(?=[^:\\/]+=)/);
  const glb = readGlb(file), src = skeleton(glb), srcRest = world(src);
  for (const pair of list.split(',')) {
    const [clipName, outName] = pair.split('=');
    const anim = glb.json.animations.find(a => a.name === clipName || a.name.endsWith('|' + clipName));
    if (!anim) throw new Error(`${file}: no clip ${clipName}`);
    const channels = anim.channels.map(c => {
      const s = anim.samplers[c.sampler];
      return { node: c.target.node, path: c.target.path, times: accessor(glb, s.input), values: accessor(glb, s.output) };
    }).filter(c => c.path === 'rotation' || c.path === 'translation');
    const times = [...new Set(channels.flatMap(c => [...c.times]))].sort((a, b) => a - b);
    // Bones both rigs have, in parent-first order (target hierarchy).
    const shared = target.nodes.map((n, i) => i).filter(i => src.byName.has(target.nodes[i].name));
    const srcPelvis = src.byName.get('pelvis'), tgtPelvis = target.byName.get('pelvis');
    const srcPelvisY = new THREE.Vector3().setFromMatrixPosition(srcRest[srcPelvis]).y;
    const tgtPelvisY = new THREE.Vector3().setFromMatrixPosition(targetRest[tgtPelvis]).y;
    const scale = tgtPelvisY / srcPelvisY;
    const qTracks = new Map(shared.map(i => [i, []])), pelvisT = [];
    const feet = { l: [], r: [] }, handR = [];
    for (const t of times) {
      const pose = new Map();
      for (const c of channels) {
        const e = pose.get(c.node) ?? {};
        if (c.path === 'rotation') e.r = sampleTrack(c.times, c.values, 4, t, new THREE.Quaternion());
        else e.t = sampleTrack(c.times, c.values, 3, t, new THREE.Vector3());
        pose.set(c.node, e);
      }
      const srcWorld = world(src, pose);
      // Target world rotation per shared bone; non-shared bones keep their rest local rotation.
      const tgtPose = new Map(), tgtWorldRot = new Map();
      const worldRotTarget = i => {
        if (tgtWorldRot.has(i)) return tgtWorldRot.get(i);
        const name = target.nodes[i].name, si = src.byName.get(name);
        const parentRot = target.parent[i] >= 0 ? worldRotTarget(target.parent[i]) : new THREE.Quaternion();
        let w;
        if (si !== undefined && shared.includes(i)) {
          const delta = rotOf(srcWorld[si]).multiply(rotOf(srcRest[si]).invert());
          w = delta.multiply(rotOf(targetRest[i]));
          tgtPose.set(i, { r: parentRot.clone().invert().multiply(w) });
        } else w = parentRot.clone().multiply(target.local[i].r);
        tgtWorldRot.set(i, w);
        return w;
      };
      for (const i of shared) worldRotTarget(i);
      for (const i of shared) qTracks.get(i).push(...tgtPose.get(i).r.normalize().toArray());
      // Pelvis: source offset from rest (in the pelvis parent's frame), scaled to the target's pelvis height.
      const sp = src.parent[srcPelvis], srcLocal = pose.get(srcPelvis)?.t ?? src.local[srcPelvis].t;
      const offset = srcLocal.clone().sub(src.local[srcPelvis].t).multiplyScalar(scale);
      // Express the offset in the target pelvis parent's frame (parents differ in rest rotation).
      const toWorldSrc = rotOf(srcRest[sp] ?? new THREE.Matrix4()), toTgt = rotOf(targetRest[target.parent[tgtPelvis]] ?? new THREE.Matrix4()).invert();
      offset.applyQuaternion(toWorldSrc).applyQuaternion(toTgt);
      const tp = target.local[tgtPelvis].t.clone().add(offset);
      pelvisT.push(tp.x, tp.y, tp.z);
      tgtPose.set(tgtPelvis, { ...tgtPose.get(tgtPelvis), t: tp });
      const tw = world(target, tgtPose);
      for (const side of ['l', 'r']) feet[side].push(new THREE.Vector3().setFromMatrixPosition(tw[target.byName.get('foot_' + side)]));
      handR.push(new THREE.Vector3().setFromMatrixPosition(tw[target.byName.get('hand_r')]));
    }
    const tracks = [...qTracks].map(([i, v]) => new THREE.QuaternionKeyframeTrack(`${target.nodes[i].name}.quaternion`, times, v));
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pelvisT));
    const clip = new THREE.AnimationClip(outName, times[times.length - 1], tracks);
    clips.push(THREE.AnimationClip.toJSON(clip));
    // Stride: in an in-place loop a planted foot slides backward at the walking speed. Take the lowest-third frames of
    // each foot and its mean backward (z) speed there.
    const strides = ['l', 'r'].map(side => {
      const f = feet[side], minY = Math.min(...f.map(p => p.y)), low = [];
      for (let k = 1; k < f.length; k++) if (f[k].y < minY + .03 && f[k - 1].y < minY + .03) low.push((f[k].z - f[k - 1].z) / (times[k] - times[k - 1]));
      return low.length ? -low.reduce((a, b) => a + b, 0) / low.length : 0;
    });
    const speed = (strides[0] + strides[1]) / 2;
    // Step length: the widest fore-aft spread of the feet; a gait cycle is two steps.
    const step = Math.max(...feet.l.map((p, k) => Math.abs(p.z - feet.r[k].z)));
    // Release (throws): the frame where the right hand moves fastest.
    let release = 0, best = 0;
    for (let k = 1; k < handR.length; k++) { const v = handR[k].distanceTo(handR[k - 1]) / (times[k] - times[k - 1]); if (v > best) { best = v; release = times[k]; } }
    report[outName] = { duration: +clip.duration.toFixed(3), frames: times.length, bones: shared.length, pelvisScale: +scale.toFixed(3),
      plantedFootSpeed: +speed.toFixed(2), stepLength: +step.toFixed(2), cycleFromSteps: +(2 * step).toFixed(2), handPeakTime: +release.toFixed(3), handPeakSpeed: +best.toFixed(1) };
  }
}
// Round to 5 decimals: the JSON is ~3x smaller and the error is far below a visible angle.
writeFileSync(outFile, JSON.stringify({ source: 'Quaternius Universal Animation Library 1 and 2 (CC0), retargeted by tools/retarget_ual.mjs', clips },
  (k, v) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v));
console.log(JSON.stringify(report, null, 1));
