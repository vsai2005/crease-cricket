// Puts recorded human movement (BVH, the Carnegie Mellon motion capture database) on the game's player skeleton.
//
// Data: mocap.cs.cmu.edu, "free for use in research and commercial projects worldwide"; created with funding from NSF EIA-0196217. The BVH
// conversion is Bruce Hahne's (cgspeed.com), taken from github.com/una-dinosauria/cmu-mocap.
// Per frame, for every bone: the recorded turn away from the recording's rest pose, put on the game's rest pose. The two rest poses differ
// (the recording's legs stand 20 degrees apart), so each limb of the game's is first laid along the recording's.
// Usage: node tools/retarget_bvh.mjs <rig .glb> <out.json> <file.bvh>:<from>-<to>:<Name>[:upper][:loop][:cycle[=frame]][:level][:hang] ...
// frames are at 120 a second; level: he looks straight ahead on the whole (in some recordings the head hangs because of how the markers sat);
// cycle: one whole stride, which closes on itself; it begins at `frame` (the left foot coming down) and he goes straight ahead
// hang: the hands hang from the arms, thumbs ahead, palms to the thighs; hang=<0..1>: so much of the way the forearms hang straight down too
// close=<metres>: how far apart his ankles are on the whole (people in a laboratory stand with their feet wide)
import fs from 'node:fs';
import * as THREE from 'three';

const FPS = 24;
const MAP = { pelvis: 'Hips', spine_01: 'LowerBack', spine_02: 'Spine', spine_03: 'Spine1', neck_01: 'Neck1', Head: 'Head',
  clavicle_l: 'LeftShoulder', upperarm_l: 'LeftArm', lowerarm_l: 'LeftForeArm', hand_l: 'LeftHand', clavicle_r: 'RightShoulder', upperarm_r: 'RightArm', lowerarm_r: 'RightForeArm', hand_r: 'RightHand',
  thigh_l: 'LeftUpLeg', calf_l: 'LeftLeg', foot_l: 'LeftFoot', ball_l: 'LeftToeBase', thigh_r: 'RightUpLeg', calf_r: 'RightLeg', foot_r: 'RightFoot', ball_r: 'RightToeBase' };
/** The next joint along a limb: the way the bone points. */
const NEXT = { upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', thigh_l: 'calf_l', calf_l: 'foot_l', thigh_r: 'calf_r', calf_r: 'foot_r' };
const UPPER = /^(spine|neck|Head|clavicle|upperarm|lowerarm)/;
/** Two markers say little about a wrist, and nothing about how high a shoulder sits: standing, both stay as the skeleton has them. */
const DOUBTFUL = /^(hand|clavicle)/, HANDS = /^hand/;
/** The skeleton was built with its arms out. Where they hang, the shoulders come down by this much (radians: 3 cm at the joint). */
const DROP = .17;

function readBvh(file) {
  const t = fs.readFileSync(file, 'latin1').split(/\s+/), joints = [], stack = []; let i = 0, width = 0;
  for (; t[i] !== 'MOTION'; i++) {
    if (t[i] === 'ROOT' || t[i] === 'JOINT' || t[i] === 'End') { joints.push({ name: t[i] === 'End' ? '' : t[i + 1], parent: stack.at(-1) ?? -1, offset: new THREE.Vector3(), channels: [], at: 0 }); i++; }
    else if (t[i] === '{') stack.push(joints.length - 1);
    else if (t[i] === '}') stack.pop();
    else if (t[i] === 'OFFSET') { joints.at(-1).offset.set(+t[i + 1], +t[i + 2], +t[i + 3]); i += 3; }
    else if (t[i] === 'CHANNELS') { const n = +t[i + 1], j = joints.at(-1); j.channels = t.slice(i + 2, i + 2 + n); j.at = width; width += n; i += 1 + n; }
  }
  const count = +t[i + 2], data = Float64Array.from(t.slice(i + 6, i + 6 + count * width), Number), AXIS = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
  const pose = f => { const turn = [], at = []; joints.forEach((j, k) => {
    const q = new THREE.Quaternion(), p = j.offset.clone();
    j.channels.forEach((c, n) => { const v = data[f * width + j.at + n]; if (c.endsWith('position')) p[c[0].toLowerCase()] = v; else q.multiply(new THREE.Quaternion().setFromAxisAngle(AXIS[c[0]], v * Math.PI / 180)); });
    turn.push(j.parent < 0 ? q : turn[j.parent].clone().multiply(q)); at.push(j.parent < 0 ? p : p.applyQuaternion(turn[j.parent]).add(at[j.parent])); }); return { turn, at }; };
  const rest = []; joints.forEach(j => rest.push(j.parent < 0 ? new THREE.Vector3() : j.offset.clone().add(rest[j.parent])));
  return { count, pose, rest, byName: new Map(joints.map((j, k) => [j.name, k])) };
}

function readRig(file) {
  const b = fs.readFileSync(file), nodes = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')).nodes, parent = nodes.map(() => -1);
  nodes.forEach((n, i) => n.children?.forEach(c => { parent[c] = i; }));
  const local = nodes.map(n => ({ p: new THREE.Vector3(...(n.translation ?? [0, 0, 0])), q: new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), s: new THREE.Vector3(...(n.scale ?? [1, 1, 1])) })), world = [];
  const visit = i => world[i] ??= (parent[i] < 0 ? new THREE.Matrix4() : visit(parent[i]).clone()).multiply(new THREE.Matrix4().compose(local[i].p, local[i].q, local[i].s));
  nodes.forEach((_, i) => visit(i));
  const place = world.map(m => new THREE.Vector3().setFromMatrixPosition(m)), turn = world.map(m => { const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; });
  return { nodes, parent, local, place, turn, byName: new Map(nodes.map((n, i) => [n.name, i])) };
}

/** The way the fingers point and the palm faces in the rest pose; and the turn that lays x along the one and z along the other. */
const palmOf = side => { const at = n => rig.place[rig.byName.get(`${n}_${side}`)], fingers = at('middle_01').clone().sub(at('hand')), across = at('index_01').clone().sub(at('pinky_01')); return [fingers, fingers.clone().cross(across).multiplyScalar(side === 'l' ? 1 : -1)]; };
const frame = (fingers, palm) => { const x = fingers.clone().normalize(), z = palm.clone().addScaledVector(x, -palm.dot(x)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z)); };

const [rigFile, outFile, ...specs] = process.argv.slice(2), rig = readRig(rigFile), clips = [], report = {};
for (const spec of specs) {
  const [file, range, name, ...how] = spec.split(':'), [from, to] = range.split('-').map(Number), src = readBvh(file), upper = how.includes('upper'), loop = how.includes('loop'), level = how.includes('level'), hang = how.some(h => h.startsWith('hang')), plumb = Number(how.find(h => h.startsWith('hang='))?.slice(5) ?? 0), close_ = Number(how.find(h => h.startsWith('close='))?.slice(6) ?? 0), cycle = how.find(h => h.startsWith('cycle')), first = Number(cycle?.split('=')[1] ?? from);
  const bones = Object.keys(MAP).filter(b => rig.byName.has(b) && src.byName.has(MAP[b]) && !(upper ? HANDS : DOUBTFUL).test(b)), lay = {};
  for (const [bone, next] of Object.entries(NEXT)) {
    const way = (p, a, b) => p[b].clone().sub(p[a]).normalize();
    lay[bone] = new THREE.Quaternion().setFromUnitVectors(way(rig.place, rig.byName.get(bone), rig.byName.get(next)), way(src.rest, src.byName.get(MAP[bone]), src.byName.get(MAP[next])));
  }
  // Which way he faces on the whole: that is taken out, the turning of the body while he moves stays.
  const facing = new THREE.Vector3(); if (cycle) facing.copy(src.pose(to).at[src.byName.get('Hips')]).sub(src.pose(from).at[src.byName.get('Hips')]).setY(0); else for (let f = from; f <= to; f += 4) facing.add(new THREE.Vector3(0, 0, 1).applyQuaternion(src.pose(f).turn[src.byName.get('Hips')]));
  const straight = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(facing.x, facing.z));
  const nod = new THREE.Quaternion(), half = new THREE.Quaternion();
  if (level) { const ahead = new THREE.Vector3(); for (let f = from; f <= to; f += 4) ahead.add(new THREE.Vector3(0, 0, 1).applyQuaternion(src.pose(f).turn[src.byName.get('Head')]).applyQuaternion(straight)); const down = Math.atan2(-ahead.y, Math.hypot(ahead.x, ahead.z)); nod.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -down); half.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -down / 2); console.log(name, 'head', (down * 180 / Math.PI).toFixed(0), 'degrees down'); }
  const frames = Math.max(2, Math.round((to - from) / 120 * FPS) + 1), tracks = new Map(bones.map(b => [b, []])), hips = [];
  const thigh = src.byName.get('LeftUpLeg'), calf = src.byName.get('LeftLeg'), foot = src.byName.get('LeftFoot'), leg = src.rest[calf].distanceTo(src.rest[thigh]) + src.rest[foot].distanceTo(src.rest[calf]);
  const g = n => rig.place[rig.byName.get(n)], size = (g('calf_l').distanceTo(g('thigh_l')) + g('foot_l').distanceTo(g('calf_l'))) / leg;
  // The soles, as far below the ankle and the ball of the foot as in the rest pose: the lowest of them stands on the ground.
  const chain = i => { const list = []; for (; i >= 0; i = rig.parent[i]) list.unshift(i); return list; }, soles = ['foot_l', 'ball_l', 'foot_r', 'ball_r'].map(n => ({ list: chain(rig.byName.get(n)), rest: rig.place[rig.byName.get(n)].y }));
  // Both legs swing in from the hips by the same angle all the time, so feet that stood still go on standing still.
  let inwards = 0;
  if (close_) { let apart = 0, n = 0; for (let f = from; f <= to; f += 4, n++) { const at = src.pose(f).at, across = at[src.byName.get('LeftFoot')].clone().sub(at[src.byName.get('RightFoot')]).applyQuaternion(straight); apart += across.x * size; } apart /= n; inwards = Math.asin((apart - close_) / 2 / (leg * size)); console.log(name, 'ankles', apart.toFixed(2), 'm apart, legs in by', (inwards * 180 / Math.PI).toFixed(1), 'degrees'); }
  const swing = side => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), side === 'l' ? -inwards : inwards);
  const sunk = [], off = []; // off: how high the lower foot was in the recording: a runner is in the air twice a stride
  if (hang) for (const side of ['l', 'r']) tracks.set(`hand_${side}`, []);
  if (!upper) for (const side of ['l', 'r']) tracks.set(`clavicle_${side}`, []);
  for (let k = 0; k < frames; k++) {
    const { turn, at } = src.pose(Math.min(src.count - 1, Math.round(from + (to - from) * k / (frames - 1)))), done = new Map();
    const world = i => { if (done.has(i)) return done.get(i);
      const n = rig.nodes[i].name, above = rig.parent[i] < 0 ? new THREE.Quaternion() : world(rig.parent[i]);
      const q = !upper && n.startsWith('clavicle') ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), n.endsWith('l') ? -DROP : DROP).multiply(above).multiply(rig.local[i].q) : tracks.has(n) ? (n === 'Head' ? nod : n === 'neck_01' ? half : /^(thigh|calf)/.test(n) ? swing(n.at(-1)) : new THREE.Quaternion()).clone().multiply(straight).multiply(turn[src.byName.get(MAP[n])]).multiply(lay[n] ?? new THREE.Quaternion()).multiply(rig.turn[i]) : above.clone().multiply(rig.local[i].q);
      done.set(i, q); return q; };
    if (hang) for (const side of ['l', 'r']) {
      const fore = rig.byName.get(`lowerarm_${side}`), hand = rig.byName.get(`hand_${side}`), was = world(fore).clone(), along = rig.local[hand].p.clone().applyQuaternion(was).normalize(), inward = side === 'l' ? -1 : 1;
      if (plumb) { const down = along.clone().lerp(new THREE.Vector3(-inward * .05, -1, .10), plumb).normalize(); was.premultiply(new THREE.Quaternion().setFromUnitVectors(along, down)); along.copy(down); }
      const want = frame(along.clone().add(new THREE.Vector3(inward * .1, 0, .12)), new THREE.Vector3(inward, 0, -.3)).multiply(frame(...palmOf(side)).invert()).multiply(rig.turn[hand]);
      // The forearm takes half of the roll, the wrist the other half.
      const turned = want.clone().multiply(was.clone().multiply(rig.local[hand].q).invert()), roll = 2 * Math.atan2(along.dot(new THREE.Vector3(turned.x, turned.y, turned.z)), turned.w);
      done.set(fore, new THREE.Quaternion().setFromAxisAngle(along, Math.atan2(Math.sin(roll), Math.cos(roll)) / 2).multiply(was)); done.set(hand, want);
    }
    for (const b of tracks.keys()) { const i = rig.byName.get(b), q = world(rig.parent[i]).clone().invert().multiply(world(i)).normalize(), v = tracks.get(b), n = v.length; if (n && v[n - 4] * q.x + v[n - 3] * q.y + v[n - 2] * q.z + v[n - 1] * q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); v.push(q.x, q.y, q.z, q.w); }
    off.push(Math.min(...['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'].map(n => at[src.byName.get(n)].y - src.rest[src.byName.get(n)].y)) * size);
    hips.push(at[src.byName.get('Hips')].clone().applyQuaternion(straight).multiplyScalar(size));
    // How far the feet of this pose stand off the ground with the hips where the rest pose has them.
    sunk.push(Math.min(...soles.map(({ list, rest }) => { const m = new THREE.Matrix4(); for (const i of list) m.multiply(new THREE.Matrix4().compose(rig.local[i].p, tracks.has(rig.nodes[i].name) ? new THREE.Quaternion().fromArray(tracks.get(rig.nodes[i].name), k * 4) : rig.local[i].q, rig.local[i].s)); return new THREE.Vector3().setFromMatrixPosition(m).y - rest; })));
  }
  // In place: the way he covers is the game's business. Up and down, and the shift of his weight about it, stay.
  const pelvis = rig.byName.get('pelvis'), up = rig.parent[pelvis], home = rig.place[pelvis], a = hips[0], z = hips.at(-1), toLocal = rig.turn[up].clone().invert(), base = rig.place[up], ground = Math.min(...off), air = off.map(v => cycle ? Math.max(0, v - ground - .02) : 0);
  const places = hips.flatMap((p, k) => { const s = k / (hips.length - 1); return new THREE.Vector3(home.x + p.x - a.x - (z.x - a.x) * s, home.y - sunk[k] + air[k], home.z + p.z - a.z - (z.z - a.z) * s).sub(base).applyQuaternion(toLocal).toArray(); });
  if (cycle) { // what is left between the last pose and the first is spread over the whole stride; then it is turned to its beginning
    const n = frames - 1, shift = Math.round((first - from) / (to - from) * n) % n;
    const close = (v, size_, quat) => { const z_ = v.slice(n * size_), a_ = v.slice(0, size_), out = [];
      const gap = quat ? new THREE.Quaternion().fromArray(z_).invert().multiply(new THREE.Quaternion().fromArray(a_)) : null; if (gap && gap.w < 0) gap.set(-gap.x, -gap.y, -gap.z, -gap.w);
      for (let k = 0; k <= n; k++) { const i = (k + shift) % n, s = i / n; out.push(...(quat ? new THREE.Quaternion().fromArray(v, i * 4).multiply(new THREE.Quaternion().slerp(gap, s)).toArray() : a_.map((x, c) => v[i * size_ + c] + (x - z_[c]) * s))); }
      if (quat) for (let k = 1; k <= n; k++) if (out[k * 4] * out[k * 4 - 4] + out[k * 4 + 1] * out[k * 4 - 3] + out[k * 4 + 2] * out[k * 4 - 2] + out[k * 4 + 3] * out[k * 4 - 1] < 0) for (let c = 0; c < 4; c++) out[k * 4 + c] *= -1;
      out.forEach((x, i) => { v[i] = x; }); };
    for (const v of tracks.values()) close(v, 4, true); close(places, 3, false);
  }
  if (loop) { // the last half second melts into the first
    const n = Math.min(FPS / 2, frames >> 2), blend = (v, size_, quat) => { for (let k = 0; k < n; k++) { const s = (k + 1) / n, w = s * s * (3 - 2 * s), at_ = (frames - n + k) * size_; if (quat) { const q = new THREE.Quaternion().fromArray(v, at_).slerp(new THREE.Quaternion().fromArray(v, 0), w); q.toArray(v, at_); } else for (let c = 0; c < size_; c++) v[at_ + c] += (v[c] - v[at_ + c]) * w; } };
    for (const v of tracks.values()) blend(v, 4, true); blend(places, 3, false);
  }
  const times = Array.from({ length: frames }, (_, k) => k / FPS), list = [...tracks].filter(([b]) => !upper || UPPER.test(b) || hang && HANDS.test(b)).map(([b, v]) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, v));
  if (!upper) list.push(new THREE.VectorKeyframeTrack('pelvis.position', times, places));
  clips.push(THREE.AnimationClip.toJSON(new THREE.AnimationClip(name, times.at(-1), list)));
  report[name] = { seconds: +times.at(-1).toFixed(2), frames, bones: list.length, size: +size.toFixed(4), ...(cycle && { metres: +hips.at(-1).clone().sub(hips[0]).setY(0).length().toFixed(3), air: +Math.max(...air).toFixed(3) }) };
}
fs.writeFileSync(outFile, JSON.stringify({ source: 'Carnegie Mellon University motion capture database (mocap.cs.cmu.edu, NSF EIA-0196217), free for research and commercial use; retargeted by tools/retarget_bvh.mjs', clips }, (k, v) => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));
console.log(JSON.stringify(report));
