import * as THREE from 'three';

/**
 * Players who stand still cost nothing. Three rebuilds every node of a character from its position, turn and size on every
 * draw and on every question about where a hand is, multiplies all 70 bones out for the shader and sends them to the
 * graphics chip, whether or not anybody moved. Here each node remembers what it was built from, and only what changed is
 * built again. The places are the same to the last bit: nothing is estimated, and any code may move any bone as before.
 */
interface Made {
  px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number; sx: number; sy: number; sz: number;
  /** Counts up whenever the node's world matrix gets new numbers. */
  version: number;
  /** The parent, and its version, that the world matrix was built on. */
  parent: THREE.Object3D | null; on: number;
  /** The version the children were last told about. */
  told: number;
  /** The world turn worked out of the matrix, and the version it belongs to. */
  turn: THREE.Quaternion; turned: number;
}
type Node = THREE.Object3D & { made?: Made };

const world = new THREE.Matrix4();
let clock = 0;

/** Bring one node up to date on its parent's present world matrix. */
function build(node: Node, m: Made) {
  const p = node.position, q = node.quaternion, s = node.scale, parent = node.parent as Node | null;
  const own = p.x !== m.px || p.y !== m.py || p.z !== m.pz || q.x !== m.qx || q.y !== m.qy || q.z !== m.qz || q.w !== m.qw
    || s.x !== m.sx || s.y !== m.sy || s.z !== m.sz;
  if (own) {
    m.px = p.x; m.py = p.y; m.pz = p.z; m.qx = q.x; m.qy = q.y; m.qz = q.z; m.qw = q.w; m.sx = s.x; m.sy = s.y; m.sz = s.z;
    node.updateMatrix();
  }
  node.matrixWorldNeedsUpdate = false;
  const above = parent?.made;
  if (above) {
    if (!own && m.parent === parent && m.on === above.version) return;
    multiplyPlaces(parent!.matrixWorld.elements, node.matrix.elements, node.matrixWorld.elements, 0);
    m.on = above.version;
  } else {
    // The top of the character: what it stands in keeps no count, so the result is compared instead.
    if (parent) world.multiplyMatrices(parent.matrixWorld, node.matrix); else world.copy(node.matrix);
    if (m.version && world.equals(node.matrixWorld)) return;
    node.matrixWorld.copy(world);
  }
  m.parent = parent;
  m.version = ++clock;
}

function updateWorldMatrix(this: Node, parents: boolean, children: boolean) {
  if (parents && this.parent) this.parent.updateWorldMatrix(true, false);
  build(this, this.made!);
  if (children) for (const child of this.children) child.updateWorldMatrix(false, true, true);
}

function updateMatrixWorld(this: Node) {
  const m = this.made!;
  build(this, m);
  const news = m.told !== m.version;
  m.told = m.version;
  const children = this.children;
  for (let i = 0; i < children.length; i++) children[i].updateMatrixWorld(news);
}

const place = new THREE.Vector3(), size = new THREE.Vector3();
function getWorldQuaternion(this: Node, target: THREE.Quaternion) {
  const m = this.made!;
  this.updateWorldMatrix(true, false);
  if (m.turned !== m.version) { this.matrixWorld.decompose(place, m.turn, size); m.turned = m.version; }
  return target.copy(m.turn);
}

const euler = new THREE.Euler();
/**
 * Three works out a bone's three angles (`rotation`) again each time its quaternion is written: 70 bones, several times
 * a frame, for angles nobody reads. Here they are worked out when somebody asks for them. (The angles object is changed
 * and not the bone: a bone with a property of its own redefined becomes slow to read in every other way.)
 */
function lazyAngles(bone: THREE.Bone) {
  const angles = bone.rotation, now = [angles.x, angles.y, angles.z];
  let stale = false;
  const fresh = () => {
    if (!stale) return;
    stale = false;
    euler.setFromQuaternion(bone.quaternion, angles.order, false);
    now[0] = euler.x; now[1] = euler.y; now[2] = euler.z;
  };
  bone.quaternion._onChange(() => { stale = true; });
  ['_x', '_y', '_z'].forEach((name, i) => Object.defineProperty(angles, name, {
    configurable: true, enumerable: true, get() { fresh(); return now[i]; }, set(v: number) { fresh(); now[i] = v; },
  }));
}

/**
 * a x b into `out`, for matrices that place things (last row 0 0 0 1, as every bone's is): the same sums as three's own,
 * without the quarter of them that is known beforehand. (An inverted matrix can hold 1e-17 there instead of 0.)
 */
function multiplyPlaces(a: ArrayLike<number>, b: ArrayLike<number>, out: { [i: number]: number }, at: number) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a4 = a[4], a5 = a[5], a6 = a[6], a8 = a[8], a9 = a[9], a10 = a[10];
  for (let c = 0; c < 12; c += 4) {
    const x = b[c], y = b[c + 1], z = b[c + 2];
    out[at + c] = a0 * x + a4 * y + a8 * z; out[at + c + 1] = a1 * x + a5 * y + a9 * z; out[at + c + 2] = a2 * x + a6 * y + a10 * z; out[at + c + 3] = 0;
  }
  const x = b[12], y = b[13], z = b[14];
  out[at + 12] = a0 * x + a4 * y + a8 * z + a[12]; out[at + 13] = a1 * x + a5 * y + a9 * z + a[13]; out[at + 14] = a2 * x + a6 * y + a10 * z + a[14]; out[at + 15] = 1;
}

/** Bone matrices for the shader: only the bones that moved are multiplied out, and nothing is uploaded if none did. */
function quietSkeleton(skeleton: THREE.Skeleton) {
  const seen = new Float64Array(skeleton.bones.length).fill(-1);
  let filled: Float32Array | undefined;
  skeleton.update = function (this: THREE.Skeleton) {
    const out = this.boneMatrices as Float32Array, fresh = filled !== out;
    filled = out;
    let moved = fresh;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i] as Node | undefined, version = bone?.made?.version ?? -2;
      if (!fresh && version === seen[i]) continue;
      seen[i] = version === -2 ? -1 : version;
      moved = true;
      if (bone) multiplyPlaces(bone.matrixWorld.elements, this.boneInverses[i].elements, out, i * 16);
      else this.boneInverses[i].toArray(out, i * 16);
    }
    if (moved && this.boneTexture) this.boneTexture.needsUpdate = true;
  };
}

/** Prepare one character, once everything it carries is in its hands. Its meshes keep three's own update. */
export function stillBones(root: THREE.Object3D) {
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse(o => {
    if (o instanceof THREE.SkinnedMesh) skeletons.add(o.skeleton);
    const node = o as Node;
    if (o instanceof THREE.Mesh || node.made || !o.matrixAutoUpdate || o.pivot) return;
    node.made = { px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 0, sx: 0, sy: 0, sz: 0, version: 0, parent: null, on: -1, told: -1, turn: new THREE.Quaternion(), turned: -1 };
    node.updateWorldMatrix = updateWorldMatrix;
    node.updateMatrixWorld = updateMatrixWorld;
    node.getWorldQuaternion = getWorldQuaternion;
    if (o instanceof THREE.Bone) lazyAngles(o);
  });
  skeletons.forEach(quietSkeleton);
}
