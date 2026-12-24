/**
 * Loose cloth: the shirt body, both sleeves and both trouser legs each trail behind the limb they hang on. The air pushes
 * them back as a player runs, they swing on when he stops, hang down when he dives, and ripple in a light breeze.
 *
 * Five small springs a player are worked out here; the result travels in spare pixels of his bone texture, next to his
 * number (onePiece.ts, `badge`), so it costs no draw calls and no uniforms of his own. The vertex shader pushes the cloth
 * off the body where it is loose and leaves it alone where it is sewn or tucked in.
 */
import * as THREE from 'three';

/** Pixels after the last bone: 0 is the badge, then these five places, then the ripple with how far knees and hips are bent. */
export const CLOTH_PIXEL = 1;
/** How many it uses. */
export const CLOTH_PIXELS = 6;
/** Then a player's look (onePiece.ts), then his limbs (bodyShade.ts). */
export const LOOK_PIXEL = CLOTH_PIXEL + CLOTH_PIXELS;
const PLACES = CLOTH_PIXELS - 1, SHIRT = 0, SLEEVE = 1, LEG = 3;
/** How far cloth may leave the body, metres. */
export const LOOSE = .042;
const STIFF = 17, DAMP = .3; // it swings about three times a second and settles in under one
const DRAG = .034, FAST = 7; // metres of trail at a run of 7 m/s
const INERTIA = .16, SAG = .011;
const BREEZE = new THREE.Vector3(1.5, 0, .7);

interface Place { bone: number; bind: THREE.Vector3; at: THREE.Vector3; speed: THREE.Vector3; off: THREE.Vector3; going: THREE.Vector3; share: number }

const world = new THREE.Matrix4(), turn = new THREE.Matrix3(), at = new THREE.Vector3(), speed = new THREE.Vector3(), air = new THREE.Vector3(), want = new THREE.Vector3(), kick = new THREE.Vector3();

const from = new THREE.Vector3(), upper = new THREE.Vector3(), lower = new THREE.Vector3(), thighs = new THREE.Vector3();
const way = (out: THREE.Vector3, a: THREE.Bone, b: THREE.Bone) => out.setFromMatrixPosition(b.matrixWorld).sub(from.setFromMatrixPosition(a.matrixWorld)).normalize();
/** How far a knee is bent: 0 straight, 1 from a right angle on. */
const bent = (leg: readonly THREE.Bone[]) => leg.length ? Math.min(1, Math.max(0, 1 - way(upper, leg[0], leg[1]).dot(way(lower, leg[1], leg[2])))) : 0;
/** How far the trunk is bent over the thighs, the same way. */
function folded(trunk: readonly THREE.Bone[], legs: readonly (readonly THREE.Bone[])[]): number {
  if (!trunk.length || !legs[0].length || !legs[1].length) return 0;
  thighs.copy(way(upper, legs[0][1], legs[0][0])).add(way(lower, legs[1][1], legs[1][0])).normalize();
  return Math.min(1, Math.max(0, 1 - way(upper, trunk[0], trunk[1]).dot(thighs)));
}

/** The loose cloth of one player. */
export class ClothMotion {
  private readonly places: Place[] = [];
  private readonly pixel: number;
  private phase = Math.random() * 6;
  /** Thigh, calf and foot of the leg at +x and of the other; the two ends of the trunk. */
  private readonly legs: (readonly THREE.Bone[])[];
  private readonly trunk: readonly THREE.Bone[];
  private fresh = true;
  private still = false;

  /** `padded`: he wears pads, which hold his trousers. */
  constructor(private readonly mesh: THREE.SkinnedMesh, padded = false) {
    const { bones, boneInverses } = mesh.skeleton, back = mesh.bindMatrix.clone().invert();
    this.pixel = bones.length * 4 + CLOTH_PIXEL;
    const bind = (name: string) => {
      const i = bones.findIndex(b => b.name === name);
      if (i < 0) throw new Error(`cloth: no bone ${name}`);
      return { i, p: new THREE.Vector3().setFromMatrixPosition(world.copy(boneInverses[i]).invert()).applyMatrix4(back) };
    };
    const place = (from: string, to: string, along: number, share: number): Place => {
      const a = bind(from), b = bind(to);
      return { bone: a.i, bind: a.p.lerp(b.p, along), share, at: new THREE.Vector3(), speed: new THREE.Vector3(), off: new THREE.Vector3(), going: new THREE.Vector3() };
    };
    const limb = (...names: string[]) => { const found = names.map(name => bones.find(b => b.name === name)); return found.every(b => !!b) ? found as THREE.Bone[] : []; };
    this.legs = ['_l', '_r'].map(side => limb('thigh' + side, 'calf' + side, 'foot' + side));
    if (bones.some(b => b.name === 'calf_l') && bind('calf_l').p.x < 0) this.legs.reverse();
    this.trunk = limb('spine_01', 'spine_03');
    this.places[SHIRT] = place('spine_01', 'spine_03', .3, .8);
    for (const [first, from, to, along, share] of [[SLEEVE, 'upperarm', 'lowerarm', .7, 1], [LEG, 'calf', 'foot', .35, padded ? .2 : .9]] as const)
      for (const side of ['_l', '_r']) {
        const p = place(from + side, to + side, along, share);
        this.places[first + (p.bind.x > 0 ? 0 : 1)] = p; // the shader tells left from right by x
      }
  }

  /** `reach` 0..1 fades the movement out with distance. `dt` is the time that passed for the player, slow in a slow replay. */
  step(dt: number, reach: number) {
    if (reach <= 0) { this.rest(); return; }
    if (dt <= 0) return;
    dt = Math.min(dt, .1);
    const { bones, boneInverses } = this.mesh.skeleton, to = this.pixels();
    const parts = Math.ceil(dt * 90), h = dt / parts;
    let rush = 0;
    for (const [i, p] of this.places.entries()) {
      world.multiplyMatrices(bones[p.bone].matrixWorld, boneInverses[p.bone]).multiply(this.mesh.bindMatrix);
      at.copy(p.bind).applyMatrix4(world);
      speed.subVectors(at, p.at).divideScalar(dt);
      // A cut, a new clip or a walk to another mark is not a movement of the cloth.
      if (this.fresh || speed.lengthSq() > 22 * 22) speed.copy(p.speed);
      speed.lerpVectors(p.speed, speed, 1 - Math.exp(-dt / .035)); // a player posed on every second frame does not shake it
      kick.subVectors(speed, p.speed).multiplyScalar(-INERTIA);
      p.at.copy(at); p.speed.copy(speed);
      air.subVectors(BREEZE, speed);
      const flow = air.length();
      rush = Math.max(rush, flow);
      want.copy(air).multiplyScalar(DRAG / FAST * Math.min(1, flow / 5)); want.y -= SAG;
      for (let k = 0; k < parts; k++) {
        p.going.addScaledVector(kick, 1 / parts).addScaledVector(want, STIFF * STIFF * h).addScaledVector(p.off, -STIFF * STIFF * h).multiplyScalar(Math.exp(-2 * DAMP * STIFF * h));
        p.off.addScaledVector(p.going, h);
      }
      const far = p.off.length();
      if (far > LOOSE) { p.off.multiplyScalar(LOOSE / far); p.going.multiplyScalar(.5); }
      // Into the frame the body was modelled in.
      turn.setFromMatrix4(world).transpose();
      const size = Math.hypot(turn.elements[0], turn.elements[3], turn.elements[6]) || 1;
      at.copy(p.off).applyMatrix3(turn).multiplyScalar(reach * p.share / size);
      const o = i * 4;
      to[o] = at.x; to[o + 1] = at.y; to[o + 2] = at.z;
      to[o + 3] = reach * p.share * (.0012 + .0058 * Math.min(1, flow / 8)); // height of the ripples
    }
    this.phase = (this.phase + dt * (3 + 3.2 * Math.min(rush, 9))) % (Math.PI * 2);
    to[PLACES * 4] = this.phase;
    to[PLACES * 4 + 1] = reach * bent(this.legs[0]); to[PLACES * 4 + 2] = reach * bent(this.legs[1]); to[PLACES * 4 + 3] = reach * folded(this.trunk, this.legs);
    this.mesh.skeleton.boneTexture!.needsUpdate = true;
    this.fresh = false; this.still = false;
  }

  /** Hang still, as the cloth was modelled. */
  rest() {
    if (this.still) return;
    this.pixels().fill(0);
    this.mesh.skeleton.boneTexture!.needsUpdate = true;
    for (const p of this.places) { p.off.set(0, 0, 0); p.going.set(0, 0, 0); p.speed.set(0, 0, 0); }
    this.fresh = true; this.still = true;
  }

  private pixels() {
    const { skeleton } = this.mesh;
    if (!skeleton.boneTexture) skeleton.computeBoneTexture();
    const from = this.pixel * 4, all = skeleton.boneMatrices as Float32Array;
    if (from + (PLACES + 1) * 4 > all.length) throw new Error('no spare pixels in the bone texture');
    return all.subarray(from, from + (PLACES + 1) * 4);
  }
}

/** Vertex shader, after three's <skinning_pars_vertex>. `at` is the number of the first pixel (bones * 4 + 1). */
export const CLOTH_GLSL = /* glsl */`
vec4 clothPixel(int at) { int wide = textureSize(boneTexture, 0).x; return texelFetch(boneTexture, ivec2(at % wide, at / wide), 0); }
vec3 clothTilt;
/** How far the knee under this piece of cloth, or the hips under the shirt, are bent (clothFolds.ts). */
float clothBend;
/** How far the cloth at bind position p moves; clothTilt is its new normal. part 0 shirt, 1 trousers. */
vec3 clothMove(vec3 p, vec3 n, int part, int first) {
  float ax = abs(p.x), loose, along, around;
  int place;
  if (part == 1) { place = p.x > 0. ? ${LEG} : ${LEG + 1}; loose = 1. - smoothstep(.55, .92, p.y); along = p.y; around = p.z + p.x; }
  else if (ax > .2) { place = p.x > 0. ? ${SLEEVE} : ${SLEEVE + 1}; loose = smoothstep(.2, .38, ax); along = ax; around = p.y - p.z; }
  else { place = ${SHIRT}; loose = (1. - smoothstep(1.20, 1.42, p.y)) * (1. - smoothstep(.16, .2, ax) * step(1.1, p.y)) * mix(1.25, .9, smoothstep(.9, 1.1, p.y)); along = p.y; around = p.x - p.z; }
  vec4 pulse = clothPixel(first + ${PLACES}); // the beat of the ripples; knee at +x, the other knee, hips
  clothTilt = n; clothBend = part == 1 && p.y < .74 ? (p.x > 0. ? pulse.y : pulse.z) : pulse.w;
  if (loose <= 0.) return vec3(0.);
  vec4 trail = clothPixel(first + place);
  if (trail.w <= 0.) return vec3(0.); // too far away to be seen moving: it hangs as it was modelled
  float beat = pulse.x;
  // Out on the lee side; on the windward side it only presses against the body.
  float out_ = dot(n, trail.xyz);
  vec3 slide = trail.xyz - n * out_;
  float a = 44. * along + 17. * around + beat, b = 69. * along - 31. * around + 2. * beat + 1.7;
  float ripple = .6 * sin(a) + .4 * sin(b);
  vec3 up = part == 0 && ax > .2 ? vec3(sign(p.x), 0., 0.) : vec3(0., 1., 0.), side = part == 1 ? vec3(1., 0., 1.) : ax > .2 ? vec3(0., 1., -1.) : vec3(1., 0., -1.);
  vec3 slope = (.6 * cos(a) * (44. * up + 17. * side) + .4 * cos(b) * (69. * up - 31. * side)) * trail.w * loose;
  clothTilt = normalize(n - (slope - n * dot(slope, n)));
  return loose * (n * (max(out_, -.003) + trail.w * (ripple + .7)) + .4 * slide);
}
`;
