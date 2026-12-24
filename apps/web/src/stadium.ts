import { UmpireCoat } from './render/umpireCoat';
import { matchTime, type MatchTime } from './matchTime';
import { UmpireWalk, WicketParty } from './render/wicketParty';
import { BatterStride } from './render/batterStride';
import { SideStep } from './render/sideStep';
import { SkipDown } from './render/skipDown';
import { accessories, arm, signal, type Signal } from './render/official';
import { fieldDetail, receive } from './render/fieldPose';
import { leaveWeight, strokePose } from './render/strokePose';
import { deliveryPose, deliverySample } from './render/deliveryPose';
import { approach, keeperSet, officialSet, trigger, turn } from './render/cricketPoses';
import { carriage, fitUnderKit, refit, shapeKit, straightLegs, takeIn } from './render/kitFit';
import { finishBat } from './render/batFinish';
import { fitGloves } from './render/gloves';
import { flexKeeperPads } from './render/keeperPads';
import { installMatchLods } from './render/matchLods';
import { AIM_HEIGHT, ballArrival, batterFacing, bearing, comesDown, keepsBall, below, runsFacing, SIDEWAYS, throwInFlight, throwTarget, towards, under, WATCH_ANGLE, type GroundPoint } from './render/fieldAim';
import { turnBody } from '../../../packages/cricket/fielding';
import { makeRunners } from '../../../packages/cricket/running';
import * as THREE from 'three';
import { assetUrl } from './assetUrl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { PlayerTextures } from './render/playerTextures';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameSnapshot, Shot, FielderView, RunnerView } from '../../../packages/cricket';
import { BALL_RADIUS, CHARGE_M, RELEASE_TIME, BAT_GEOMETRY, SHOTS, SPLIT_STEP_SECONDS } from '../../../packages/cricket';
import { BOUNDARY, BOWLER_CREASE_Z, STRIKER_CREASE_Z, WICKET_HEIGHT, WICKET_Z } from '../../../packages/cricket/config';
import { FOOTMARKS } from '../../../packages/cricket/footmarks';
import { BAIL_X, BAIL_Y, STUMP_SPACING, type WicketEnd } from '../../../packages/cricket/jolt';

import { BOWL_CLIP_RELEASE, bowlerApproach, bowlingPlantTime, RELEASE_BEHIND_FOOT, type BowlerStyle } from '../../../packages/cricket/bowling';
import { HumanRig } from './rig';
import { bakedTopGrip, BATTING_GRIP, batFrameFromTopHand, gripFrame } from './battingGrip';
import { poseTrackingStep, poseBatter, poseBowler, poseFielder, poseCelebrate, poseBatArm, poseRun, poseCatch, poseFielderRun, poseFielderWalk, poseFielderSlide, poseLongBarrier, poseBowlerRunup, poseUmpire, poseThrow, poseUnderBall, poseBatterLive, poseBatterBody, riseWith, seatHands, offHandle, stanceRoll, type LiveBody } from './poses';
import bowlingTiming from '../../../tools/cricket/bowling_timing.json';
import { CameraBody } from './render/cameraBody';
import type { WorldBody } from '../../../packages/body-tracking';
import { CameraDirector, type CamState } from './cameraDirector';
import { addPitchWear, addSurfaceDetail, setMowingDetail } from './surfaceDetail';
import { turfVariationTexture } from './render/turfMaps';
import { GrassCards } from './render/grassCards';
import { CLOTH_FOLDS, foldStill, loadFolds } from './render/clothFolds';
import { ClothMotion } from './render/clothMotion';
import { FUZZ_REACH, HairFuzz } from './render/hairFuzz';
import { NearGrass } from './render/nearGrass';
import { airInFog } from './render/airLight';
import { GROUND_LIGHT, GroundLight, STANDS_LIGHT } from './render/groundLight';
import { addFloodlightGlow, BigScreen, ContactShadows, LAMPS } from './stadiumDressing';
import { AIR, AMBIENT, DIRECTIONAL_LIGHT, FLOODLIGHT_EMISSIVE, gradedNeutral, NO_SHADOW_PROPS, PORTRAIT, shadowFrame, SKY_BACKGROUND, STANDS_AT_NIGHT, SUN_POSITION, SUNSET, skyPeakAzimuth, skyYawToKey, STADIUM_FOG, TONE_EXPOSURE, toneCurve, stadiumMSAA } from './stadiumLighting';
import { FULL_BATTER, PHONE_DENSITY, PHONE_SEATS, PHONE_STADIUM, pixelRatio, TURF_SCAN } from './render/graphics';
import { postTierFor } from './render/postfx';
import { SEAT_BATCH } from './render/phoneLods';
import { RoundMeshes } from './render/ring';
import { againUnderRoof, drawRoofShade, underRoof, type RoofShade } from './render/roofShade';
import { Ribbon } from './render/ribbon';
import { ropeCushions } from './render/ropeCushion';
import { fabricRoof, glassFront, litRooms, paintedPanels, paintedSteps, slattedScreen } from './render/standDetail';
import { standSigns } from './render/standSigns';
import type { Shot as Picture } from './render/scenes';
import { ReviewScene } from './render/reviewScene';
import { BODY_REACH, bodySticks, shadeBody } from './render/bodyShade';
import { across, drawBall, GUARD, noReach, reachFor, strokeProgress, TILT, touch, watches } from './render/meetBall';
import { inLine, onPad, type OnPad, SHUFFLE, stopAtPad } from './render/padUp';
import { boardGlow, phoneTorches, RoofLights, tension } from './render/nightShow';
import { backgroundFielder, distantFieldDetail, SCALE_FLOOR } from './adaptive';
import { BallVisibility, type BallVisibilityMode } from './ballVisibility';
import { crowdFlags } from './render/crowdFlags';
import { CROWD_PICTURES, crowdOfPeople, SEAT_LIGHT } from './render/crowdPeople';
import { applyCrowdVat, CrowdReaction, crowdInstanceAttributes, loadCrowdVat, vatIndexChannel } from './render/crowdVat';
import { BallStreak } from './render/ballStreak';
import { LedWall } from './render/boards';
import { printedStumps, printStumps } from './render/stumps';
import { stillBones } from './render/stillBones';
import { BounceDetector, BounceMark } from './render/bounceMark';
import { Effects, fireworks, flames, pitchDust, splinters, turfFlecks, WicketLights } from './render/effects';
import { dressBowler, fieldingTrim, personaliseFielder } from './render/squad';
import { OUTFITS, SQUAD, tailor, type Outfit } from './render/squadKit';
import { applyProportions, setKit, stripUnitScaleTracks, type KitKind } from './render/proportions';
import { KitPaint, kitPart, marksTexture, paintKit, TEAM_COLOURS, type TeamSide } from './render/teamKit';
import { AWAY, batterSlot, bowlerSlot, HOME } from '../../../packages/cricket/teams';
import { slimPads, styleBattingPads } from './render/pads';
import { sewn, shadeHollows } from './render/padding';
import { keepBatClear, segmentDistance, BLADE_START, BLADE_END, BLADE_HALF, SHIN_R, THIGH_R, type LegSegments } from './render/batClearance';
import { layerPose, samplePose } from './render/samplePose';
import { ACTION_STRIDE, cycleLength, poseRunning, poseWalking, RUN_FROM, type Strides, stridesBetween } from './render/gait';
import { armStyle } from './render/armStyle';
import { poseWhip, whipBails, type Whip } from './render/whipBails';
import { ACTION_OVER, bodyRuns, footHeld, legsRun, PoseMix, runOff, runOffSeconds, STEP_THROUGH } from './render/runOff';
import { FootLock } from './render/footLock';
import { HeadLookAt } from './render/lookAt';
import { PoseBlend } from './render/poseBlend';
import { addShadowProxy, setCharacterSheen, SHADOW_LAYER, skinFinish, upgradeCharacterMaterials } from './render/characterMaterials';

const bowlClipTime = (time: number, release: number) => time <= release
  ? Math.max(0, time / release) * BOWL_CLIP_RELEASE : Math.min(1.6, BOWL_CLIP_RELEASE + time - release);
const blendWeight = (t: number) => THREE.MathUtils.smoothstep(t, 0, 0.16);

function sampleClip(rig: HumanRig, mixer: THREE.AnimationMixer, action: THREE.AnimationAction, time: number, loop = false) {
  // Mixers cache unchanged track values. Reactivate from rest so an identical sample still overwrites procedural/IK poses.
  mixer.stopAllAction();
  rig.reset(false); // Rest matrices are immediately superseded by the clip.
  const duration = action.getClip().duration;
  action.time = loop && duration > 0 ? THREE.MathUtils.euclideanModulo(time, duration) : THREE.MathUtils.clamp(time, 0, duration);
  action.play().paused = true;
  mixer.update(0);
}

/**
 * glTF splits a character into one SkinnedMesh per primitive; Three updates the skeleton once per
 * SkinnedMesh per pass. Merge them into one mesh with material groups so each character costs one
 * skeleton update (measured: 57 skinned meshes cost ~11 ms of a 17 ms frame on Intel UHD).
 */
function mergeSkinned(root: THREE.Object3D) {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
  if (meshes.length < 2) return;
  const first = meshes[0];
  const common = Object.keys(first.geometry.attributes).filter(k => meshes.every(m => m.geometry.attributes[k]));
  // Untextured accessories (the umpire's hat and band) lack UVs. Preserve
  // them on the body, eyes and clothing when merging the material groups.
  const uv = meshes.find(m => m.geometry.attributes.uv)?.geometry.attributes.uv;
  if (uv && !common.includes('uv')) common.push('uv');
  // The full-detail batter's gear and skin carry vertex colours (paint and contact shade); its textured cloth has none.
  const tint = meshes.find(m => m.geometry.attributes.color)?.geometry.attributes.color;
  if (tint && !common.includes('color')) common.push('color');
  const geoms = meshes.map(m => {
    const g = m.geometry.clone();
    if (tint) {
      const own = g.attributes.color as THREE.BufferAttribute | undefined, white = new Uint8Array(g.attributes.position.count * 4).fill(255);
      if (own) for (let i = 0; i < own.count; i++) { white[i * 4] = 255 * own.getX(i); white[i * 4 + 1] = 255 * own.getY(i); white[i * 4 + 2] = 255 * own.getZ(i); }
      g.setAttribute('color', new THREE.BufferAttribute(white, 4, true));
    }
    if (uv && !g.attributes.uv) {
      const zeros = new Float32Array(g.attributes.position.count * 2);
      g.setAttribute('uv', uv instanceof THREE.InterleavedBufferAttribute
        ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(zeros, 2), 2, 0)
        : new THREE.BufferAttribute(zeros, 2));
    }
    for (const k of Object.keys(g.attributes)) if (!common.includes(k)) g.deleteAttribute(k);
    return g;
  });
  const merged = mergeGeometries(geoms, true);
  if (!merged) return;
  // Neighbouring parts in one material (two pads, a face and its hands) are one draw.
  const materials: THREE.Material[] = [], parts = merged.groups;
  merged.clearGroups();
  for (const [i, { start, count }] of parts.entries()) {
    const material = meshes[i].material as THREE.Material, last = merged.groups.at(-1);
    if (last && materials.at(-1) === material) last.count += count;
    else { merged.addGroup(start, count, materials.length); materials.push(material); }
  }
  const mesh = new THREE.SkinnedMesh(merged, materials);
  mesh.name = 'CharacterMerged';
  first.parent!.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
  meshes.forEach(m => m.removeFromParent());
  geoms.forEach(g => g.dispose());
  addShadowProxy(mesh); // Graphics V3 step 6: one shadow draw per character, not one per material group
}

/** The bat's own axis, along the handle. */
const HANDLE = new THREE.Vector3(0, 1, 0);
/** How a batter holds the bat: ready to play, running, or walking off. */
/** The ground's painted trim. The file's own orange and gold are as bright as a toy's; these are steel and weathered brass. */
const STADIUM_TRIM: Record<string, string> = { Stadium_TrimOrange: '#4a505b', Stadium_TrimGold: '#867a5f', Stadium_BoundaryPad: '#2a3242', Stadium_SteelDark: '#4d565f' };

type BatHold = 'both' | 'one' | 'out';
/** Skinned character posed by sampled clips or the procedural rig. */
class Actor {
  readonly rig: HumanRig;
  readonly look: HeadLookAt;
  readonly blend: PoseBlend;
  readonly legs: readonly {
    thigh: THREE.Bone; calf: THREE.Bone; foot: THREE.Bone; lock: FootLock; groundAnkle: number;
  }[];
  poseSource = '';
  lockFeet = false;
  /** Ground distance run (m) and the last root position: the run cycle advances with distance, so feet do not slide. */
  stride = 0;
  /** The same in strides of the length people take at that speed. */
  cycles = 0;
  private lastX = NaN; private lastZ = NaN;
  /** Accumulate the distance the root moved on the ground since the last call (bounded: a teleport/reset adds 0). */
  travel(speed = 0): number { const p = this.root.position, d = Number.isFinite(this.lastX) ? Math.hypot(p.x - this.lastX, p.z - this.lastZ) : 0; this.lastX = p.x; this.lastZ = p.z; if (d < 2) { this.stride += d; this.cycles += d / cycleLength(speed); } return this.stride; }
  constructor(readonly root: THREE.Object3D) {
    this.rig = new HumanRig(root);
    // Players step 2: after the rig's skeleton.pose() (which rebuilds every bone from the bind matrices, scale too).
    applyProportions(root);
    const rig = this.rig;
    this.legs = (['l', 'r'] as const).map(side => {
      const thigh = rig.b(`thigh_${side}`), calf = rig.b(`calf_${side}`), foot = rig.b(`foot_${side}`);
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.restRootQuat(foot.name).clone().invert());
      const groundAnkle = root.worldToLocal(foot.getWorldPosition(new THREE.Vector3())).y;
      return { thigh, calf, foot, lock: new FootLock(thigh, calf, foot, forward), groundAnkle };
    });
    this.look = new HeadLookAt(rig.b('neck_01'), rig.b('Head'), rig.restRootQuat('spine_03').clone().invert(),
      rig.restRootQuat('neck_01'), rig.restRootQuat('Head'));
    this.blend = new PoseBlend(rig);
    root.traverse(o => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.frustumCulled = false;
      if (o.name === 'ShadowProxy' && o.parent instanceof THREE.SkinnedMesh) {
        // SkeletonUtils.clone gave the proxy its own skeleton copy: share the character's (one bone update per frame).
        o.skeleton = o.parent.skeleton;
        o.castShadow = true;
        return;
      }
      o.castShadow = !o.userData.shadowProxy; o.receiveShadow = true;
    });
  }

  private readonly parts = new Map<string, THREE.Object3D | undefined>();
  /** Something of this character's, by name: looked for once. */
  part(name: string) {
    if (!this.parts.has(name)) this.parts.set(name, this.root.getObjectByName(name));
    return this.parts.get(name);
  }

  restorePose() {
    this.look.restore();
    for (const { lock } of this.legs) lock.restore();
  }

  lockGroundedFeet(dt: number, enabled: boolean, tracked?: WorldBody): boolean {
    let changed = false;
    for (let i=0; i<this.legs.length; i++) {
      const {lock,groundAnkle}=this.legs[i];
      // Camera ankles already include contact hysteresis, a world-space
      // anchor and a release blend. A second lock can erase the first step.
      if (tracked?.feet[i] && (tracked.footInfluence?.[i] ?? 1) > 0) {
        lock.reset();
        continue;
      }
      if (lock.update(dt, groundAnkle * this.root.scale.y, enabled)) changed = true;
    }
    return changed;
  }
}

/** The equipment asset packs both bails and all three stumps into two indexed meshes. */
function splitWicketMesh(source: THREE.Mesh, parent: THREE.Object3D, centres: readonly THREE.Vector3[]): THREE.Mesh[] {
  const geometry: THREE.BufferGeometry = source.geometry;
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const parts: number[][] = centres.map(() => []);
  const at = (i: number) => index ? index.getX(i) : i;
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const part = centres.length === 2 ? Number(x > 0)
      : x < -STUMP_SPACING / 2 ? 0 : x > STUMP_SPACING / 2 ? 2 : 1;
    parts[part].push(a, b, c);
  }
  const meshes = centres.map((centre, i) => {
    const shape = geometry.clone();
    shape.clearGroups();
    shape.setIndex(parts[i]);
    shape.translate(-centre.x, -centre.y, -centre.z);
    const mesh = new THREE.Mesh(shape, source.material);
    mesh.position.copy(centre);
    parent.add(mesh);
    return mesh;
  });
  source.removeFromParent();
  return meshes;
}

type BailState = { obj: THREE.Object3D; home: THREE.Vector3; homeQ: THREE.Quaternion; vel: THREE.Vector3; spin: THREE.Vector3; flying: boolean };
const BAT_CLIP_KEYS = [...SHOTS, 'cut', 'backdefend', 'Stance'] as const;
type BatClipKey = typeof BAT_CLIP_KEYS[number];
/** People recorded at Carnegie Mellon, put on this skeleton by tools/retarget_bvh.mjs: whole bodies standing, upper bodies for the rest. */
const RECORDED = ['Stand_Easy', 'Stand_Hips', 'Cel_Fist', 'Cel_ArmsUp', 'Cel_Wings', 'Cel_FiveHigh', 'Cel_Glad', 'Walk_Sad', 'Go_Walk', 'Go_Jog', 'Go_Run'] as const;
type RecordedName = typeof RECORDED[number];
type FieldClipName =
  | 'Field_Ready' | 'Field_Walk' | 'Field_Run' | 'Field_Pickup' | 'Field_Throw' | 'Field_Catch' | 'Field_Dive'
  | 'Keep_Crouch' | 'Keep_Rise' | 'Keep_Take' | 'Keep_DiveR' | 'Keep_DiveL' | 'Keep_Stump'
  // High-end step 4: Quaternius Universal Animation Library clips (CC0), retargeted onto this rig by
  // tools/retarget_ual.mjs into /assets/anim/field_ual.json.
  | 'UAL_Idle' | 'UAL_Walk' | 'UAL_Jog' | 'UAL_Sprint' | 'UAL_CrouchIdle' | RecordedName;
/** Metres covered per loop of each locomotion clip (tools/retarget_ual.mjs: two steps at the widest foot spread). */
const FIELD_CLIP_NAMES: readonly FieldClipName[] = [
  'Field_Ready', 'Field_Walk', 'Field_Run', 'Field_Pickup', 'Field_Throw', 'Field_Catch', 'Field_Dive',
  'Keep_Crouch', 'Keep_Rise', 'Keep_Take', 'Keep_DiveR', 'Keep_DiveL', 'Keep_Stump',
  'UAL_Idle', 'UAL_Walk', 'UAL_Jog', 'UAL_Sprint', 'UAL_CrouchIdle', ...RECORDED,
];
type UmpClipName = 'Ump_Stand' | 'Ump_Watch' | `Ump_${Signal}`;
const UMP_CLIP_NAMES: readonly UmpClipName[] = ['Ump_Stand', 'Ump_Watch', 'Ump_Out', 'Ump_Four', 'Ump_Six', 'Ump_Wide', 'Ump_NoBall'];

/** Optional physics diagnostics (?physdiag=1): the colliders and contact data the engine actually used. */
class PhysicsDiagnostics {
  readonly group = new THREE.Group();
  private readonly blade: THREE.Mesh;
  private readonly handle: THREE.Mesh;
  private readonly ballCollider: THREE.Mesh;
  private readonly contactDot: THREE.Mesh;
  private readonly normal = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 0.4, 0xffe14d);
  private readonly exit = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1, 0xff3fa4);
  private readonly batVel = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1, 0x3fd8ff);
  private readonly path: THREE.Line;
  private readonly batTrail: THREE.Line;
  private readonly planMarks: THREE.Mesh[] = [];
  private readonly runnerMarks: THREE.Mesh[] = [];
  private readonly trail: THREE.Vector3[] = [];
  constructor() {
    this.group.name = 'PhysicsDiagnostics';
    const wire = (c: number) => new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: .85, depthTest: false });
    const g = BAT_GEOMETRY;
    this.blade = new THREE.Mesh(new THREE.BoxGeometry(g.halfWidth * 2, g.toe - g.shoulder, g.halfDepth * 2), wire(0x48ff7a));
    this.handle = new THREE.Mesh(new THREE.CylinderGeometry(g.handleRadius, g.handleRadius, g.shoulder - g.handleTop, 8), wire(0x48ff7a));
    this.ballCollider = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 12, 8), wire(0xffffff));
    this.contactDot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false }));
    this.path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 80 }, () => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: 0x9fd0ff, depthTest: false }));
    this.batTrail = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, () => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: 0x48ff7a, depthTest: false }));
    for (let i = 0; i < 11; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 20), new THREE.MeshBasicMaterial({ color: 0xffa531, side: THREE.DoubleSide, depthTest: false })); m.rotation.x = -Math.PI / 2; this.planMarks.push(m); this.group.add(m); }
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 0.06), new THREE.MeshBasicMaterial({ color: 0x00ffd5, depthTest: false })); this.runnerMarks.push(m); this.group.add(m); }
    this.group.add(this.blade, this.handle, this.ballCollider, this.contactDot, this.normal, this.exit, this.batVel, this.path, this.batTrail);
    this.group.renderOrder = 999;
  }
  update(s: GameSnapshot) {
    const bat = s.debug?.bat.at(-1);
    this.blade.visible = this.handle.visible = !!bat;
    if (bat) {
      const dir = new THREE.Vector3(bat.tip.x - bat.grip.x, bat.tip.y - bat.grip.y, bat.tip.z - bat.grip.z).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate());
      const g = BAT_GEOMETRY, grip = new THREE.Vector3(bat.grip.x, bat.grip.y, bat.grip.z);
      this.blade.quaternion.copy(q); this.blade.position.copy(grip).addScaledVector(dir, (g.shoulder + g.toe) / 2);
      this.handle.quaternion.copy(q); this.handle.position.copy(grip).addScaledVector(dir, (g.handleTop + g.shoulder) / 2);
      (this.blade.material as THREE.MeshBasicMaterial).color.set(bat.trusted ? 0x48ff7a : 0xff4848);
      const toe = grip.clone().addScaledVector(dir, g.toe);
      if (!this.trail.length || this.trail[this.trail.length - 1].distanceTo(toe) > 0.01) { this.trail.push(toe); if (this.trail.length > 24) this.trail.shift(); }
      this.batTrail.geometry.setFromPoints(this.trail);
    }
    this.ballCollider.position.set(s.ball.x, s.ball.y, s.ball.z);
    const c = s.contact;
    this.contactDot.visible = this.normal.visible = this.exit.visible = this.batVel.visible = !!c;
    if (c) {
      const p = new THREE.Vector3(c.surface.x, c.surface.y, c.surface.z);
      this.contactDot.position.copy(p);
      this.normal.position.copy(p); this.normal.setDirection(new THREE.Vector3(c.normal.x, c.normal.y, c.normal.z)); this.normal.setLength(0.4, 0.08, 0.05);
      const ev = new THREE.Vector3(c.exitVelocity.x, c.exitVelocity.y, c.exitVelocity.z);
      this.exit.position.copy(p); this.exit.setDirection(ev.clone().normalize()); this.exit.setLength(Math.max(0.2, ev.length() * 0.06), 0.12, 0.07);
      const bv = new THREE.Vector3(c.batVelocity.x, c.batVelocity.y, c.batVelocity.z);
      this.batVel.position.copy(p); this.batVel.setDirection(bv.lengthSq() > 1e-6 ? bv.clone().normalize() : new THREE.Vector3(0, 0, -1)); this.batVel.setLength(Math.max(0.1, bv.length() * 0.06), 0.1, 0.06);
    }
    const pts = s.debug?.path ?? [];
    this.path.visible = pts.length > 1;
    if (pts.length > 1) this.path.geometry.setFromPoints(pts.map(p => new THREE.Vector3(p.x, p.y, p.z)));
    const plans = s.debug?.plans ?? [];
    this.planMarks.forEach((m, i) => { const p = plans[i]; m.visible = !!p; if (p) { m.position.set(p.x, 0.04, p.z); (m.material as THREE.MeshBasicMaterial).color.set(p.catchable ? 0x31ff7a : p.dive ? 0xff4dd2 : 0xffa531); } });
    (s.runners ?? []).forEach((r, i) => { const m = this.runnerMarks[i]; if (m) m.position.set(r.x, 0.03, r.ground); });
  }
}

/** What stands round the field, and what is only drawn into it: neither lights nor hides a player. */
const ROUND_THE_GROUND = /^(stadium_batch|PhoneShell|CrowdPeople|Crowd|LateSky|Ribbon|FloodlightGlow|BigScreen|BoardGlow|PhoneTorches|StandSigns|ReviewScene|Sky)/;

/** A man who dived and has the ball: this long after he gathered it he is on his feet and begins to throw (s). */
const RISES = .27;
/** Taking a catch in to the chest (s). */
const DRAWS_IN = .62;

/** Over the photographed grass: a cricket ground in play is olive and a little dry. The scan alone is the green of a garden lawn. */
const TURF_DYE = new THREE.Color().setRGB(1.0, .84, .98);

/** See Stadium.setTelevision. */
export interface Television {
  shot:Picture;
  path?:{seen:number;going:number}|null;
  crease?:'striker'|'bowler'|null;
  /** The wicket is down in this picture. */
  broken?:boolean;
  /** Fifty or a hundred: the batter holds his bat up (0 to 1). `pair`: whose shirts the two at the wicket wear. */
  raise?:number;
  pair?:readonly [number,number];
  /** `pair`: whose shirts the two batters wear; `yaw`: which way he goes. */
  walk?:{who:'out'|'new';x:number;z:number;v:number;yaw:number;pair:readonly [number,number]};
}

export class Stadium {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(47, 1, .1, 260);
  ball: THREE.Mesh;
  private readonly contactShadows: ContactShadows;
  private readonly shadowActors: Actor[] = [];
  private readonly shadowFoot = new THREE.Vector3();
  /** Graphics V3 step 6: standard -> physical replacements for the character materials (shared by the clones). */
  private readonly characterMaterials = new Map<THREE.Material, THREE.Material>();
  private readonly ballVisibility: BallVisibility;
  private ballVisibilityMode: BallVisibilityMode = 'natural';
  batter?: Actor;
  nonStriker?: Actor;
  bowler?: Actor;
  /** fielders[0] is the wicketkeeper; the rest are outfielders (assigned to engine fielders by order). */
  fielders: Actor[] = [];
  private handBall?: THREE.Mesh;
  private runClock = 0;
  /** Live tracked bat in world metres (same transform the physics uses); null = classic animation. */
  private liveBat: { grip: { x: number; y: number; z: number }; tip: { x: number; y: number; z: number } } | null = null;
  private wasLive = false;
  private trackedGaze = false;
  /** Motion V3 tracked body (world offsets from the stance spot); null = V2 (body follows the bat). */
  private liveBody: WorldBody | null = null;
  private readonly cameraBody = new CameraBody();
  /** Full-body grounding offset of the batter's root (m), smoothed (see the live-body pose). */
  private liveLift = 0;
  /** Pitch indicator: one ring on the pitch at the predicted first bounce (no trajectory). */
  private pitchRing?: THREE.Mesh;
  private pitchMarker?: THREE.Group;
  private pitchMarkerOn = false;
  private pitchMarkerStyle: 'subtle' | 'bright' = 'bright';
  private resultClock = 0;
  private dismissBlend = 0;
  private lastDt = 0;
  private hand: 'left' | 'right' = 'right';
  private idleClock = 0;
  /** Dev/test only: fixed camera for visual inspection and forced clip pose. */
  debug?: { pos: [number, number, number]; look: [number, number, number]; shot?: Shot; leaveT?: number; progress?: number; outcome?: string; runT?: number; blend?: number; mode?: 'catch'|'run'|'throw'|'walk'|'pickup'|'dive'|'keep-crouch'|'keep-rise'|'keep-take'|'keep-diveR'|'keep-diveL'|'keep-stump'; k?: number; bowlT?: number; bowlStyle?: BowlerStyle; ump?: UmpClipName };
  private batPivot = new THREE.Group();
  /** Smoothed facing per actor (Graphics V2: characters turn toward where they walk). */
  private heading = new Map<Actor, number>();
  private headingAt = new Map<Actor, number>();
  /** Drawing only (render/fieldAim.ts): the end each thrower is aiming at, and the free ball's velocity. */
  private throwAims = new Map<Actor, GroundPoint>();
  private readonly ballWas = new THREE.Vector3();
  private readonly ballVel = new THREE.Vector3();
  private ballWasAt = -1;
  private readonly aimEye = new THREE.Vector3();
  private umpires:Actor[]=[];
  private bowlMixer?: THREE.AnimationMixer;
  private bowlActions = new Map<string, THREE.AnimationAction>();
  private walkYaw = 0;

  private sampleBowlerClip(name: string, t: number): boolean {
    const action = this.bowlActions.get(name);
    if (!action || !this.bowlMixer || !this.bowler) return false;
    sampleClip(this.bowler.rig, this.bowlMixer, action, t);
    return true;
  }

  private poseBowlerAt(t: number, style: BowlerStyle = 'pace', medium=false) {
    const clip = style === 'pace' ? 'Bowl' : 'Bowl_Spin';
    if (this.bowler) {
      if(this.sampleBowlerClip(clip,deliverySample(t,style,medium))) deliveryPose(this.bowler.rig,t,style,medium);
      else poseBowler(this.bowler.rig,t,style);
    }
    return clip;
  }

  private poseBowlerRunupAt(cycles: number, speed: number) {
    if (!this.bowler) return;
    const short = this.bowlActions.get('RunUp')?.getClip();
    if (this.runAt(this.bowler, cycles, Math.max(RUN_FROM, speed))) return;
    if (short && this.sampleBowlerClip('RunUp', THREE.MathUtils.euclideanModulo(cycles, 1) * short.duration)) approach(this.bowler.rig, cycles * 1.9);
    else poseBowlerRunup(this.bowler.rig, cycles * .4);
  }

  private batMixer?: THREE.AnimationMixer;
  private batActions = new Map<BatClipKey, THREE.AnimationAction>();

  /** Players fix: the last frame's bat-to-leg clearance (m, >= 0 once clear) and how far the guard turned the bat. */
  batClear = { clearance: 0, turnedDeg: 0 };
  /** Thigh and shin (pad) capsules of an actor's legs, in its character (root-local) frame. */
  private legSegments(actor: Actor): LegSegments[] {
    const { root, rig } = actor;
    const at = (n: string) => root.worldToLocal(rig.b(n).getWorldPosition(new THREE.Vector3()));
    return (['l', 'r'] as const).flatMap(s => [
      { a: at(`thigh_${s}`), b: at(`calf_${s}`), r: THIGH_R, name: `thigh_${s}` },
      { a: at(`calf_${s}`), b: at(`foot_${s}`), r: SHIN_R, name: `shin_${s}` },
    ]);
  }
  /** A ball that hits, or is about to hit, his pads; where his front shin is as last drawn, seen from him; and the front of that pad (z), kept
   * from the moment it is hit. */
  private padded: OnPad | null = null;
  private outAt?: { x: number; z: number };
  private readonly frontPad = { off: 0, ahead: .3 };
  private readonly padFace = { z: 0, t: -1 };
  private notePad(height: number) {
    // The figure is posed right-handed: his front leg is the left one, the off side to his right.
    const shin = this.legSegments(this.batter!).find(l => l.name === 'shin_l')!, k = THREE.MathUtils.clamp((shin.a.y - height) / Math.max(.05, shin.a.y - shin.b.y), 0, 1);
    this.frontPad.off = -(shin.a.x + (shin.b.x - shin.a.x) * k); this.frontPad.ahead = shin.a.z + (shin.b.z - shin.a.z) * k;
  }
  /** How far the bottom hand is off its place on the handle (m). */
  bottomGripError = 0;
  /** The arms take the bat to the ball: the top hand by the two bones of its arm, the bat with it, tilted to a ball that is lower or
   * wider than the stroke was made for; the bottom hand follows on the handle. */
  private reachOut(batQuat: THREE.Quaternion, origin: THREE.Vector3) {
    const { root, rig } = this.batter!, { arms, weight, ball, tilt, exact } = this.toBall, body = root.getWorldQuaternion(new THREE.Quaternion());
    const go = arms.clone().multiplyScalar(weight), grip = origin.clone().add(go), blade = new THREE.Vector3(0, -1, 0).applyQuaternion(batQuat), to = ball.clone().sub(grip);
    const turned = new THREE.Quaternion().setFromUnitVectors(blade, to.clone().normalize()), angle = 2 * Math.acos(Math.min(1, Math.abs(turned.w)));
    turned.slerp(new THREE.Quaternion(), 1 - tilt * Math.min(1, TILT / Math.max(angle, 1e-3)));
    blade.applyQuaternion(turned); batQuat.premultiply(turned);
    // On the middle, or a little above or below it.
    go.addScaledVector(to.addScaledVector(blade, -THREE.MathUtils.clamp(to.dot(blade), .38, .64)), exact).clampLength(0, .7);
    const hand = rig.b('hand_l'), was = hand.getWorldPosition(new THREE.Vector3()), kept = hand.getWorldQuaternion(new THREE.Quaternion());
    // The wrist goes round the grip as the bat tilts.
    const wrist = root.worldToLocal(was.clone()).sub(origin).applyQuaternion(turned).add(origin).add(go);
    const shoulder = rig.b('upperarm_l').getWorldPosition(new THREE.Vector3()), elbow = rig.b('lowerarm_l').getWorldPosition(new THREE.Vector3());
    rig.ik('l', 'arm', root.localToWorld(wrist.clone()), elbow.sub(shoulder.lerp(was, .5)));
    hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(body.clone().multiply(turned).multiply(body.clone().invert()).multiply(kept)));
    hand.updateWorldMatrix(true, true);
    origin.add(go).add(root.worldToLocal(hand.getWorldPosition(new THREE.Vector3())).sub(wrist)); // as far as the arm can go
  }
  private poseLeave(seconds:number) {
    return this.poseBatterClipAt('backdefend',.18*leaveWeight(seconds),true);
  }

  private poseBatterClipAt(shot: BatClipKey, progress: number, leaving=false): boolean {
    if (!this.batter || !this.batMixer) return false;
    const inStance = progress <= 0;
    const key = inStance ? 'Stance' : shot;
    const action = this.batActions.get(key);
    if (!action) return false;
    const { root, rig } = this.batter;
    const duration = action.getClip().duration;
    // Between balls the stance is held (calm breathing); the looping trigger movement plays only while the ball is bowled.
    const calm = inStance && this.calmStance;
    const stanceTime = calm ? this.calmClipTime(0) : this.idleClock - this.stanceStart;
    sampleClip(rig, this.batMixer, action, inStance ? stanceTime : progress * duration, inStance);
    if(inStance&&!calm) trigger(rig,THREE.MathUtils.euclideanModulo(stanceTime,duration)/duration);
    else if(leaving) {
      const lift=progress/.18;
      turn(rig,'spine_01',-.15*lift,.23*lift,-.13*lift,true);
      turn(rig,'upperarm_l',-.19*lift);
      turn(rig,'hand_l',.67*lift);
    } else if(shot!=='Stance') strokePose(rig,shot,progress);
    const settled = this.batter.blend.apply(leaving?'leave':key, this.lastDt, !!this.debug);
    // Taking the bat in both hands again (after a run, after a wicket): the solve below would pull the whole upper body
    // to the handle in one frame, so it comes in with the blend.
    const regrip = settled < 1 && this.batHeld.get(this.batPivot)?.way !== 'both' ? rig.capturePose() : null;
    const modern = this.batActions.has('Stance');
    if (!inStance && !leaving && !this.debug) riseWith(rig, this.toBall.rise * this.toBall.weight);
    const batQuat = this.batQuatFromSockets(this.batter, 'l', modern);
    if (!batQuat) return false;
    const palm = root.worldToLocal(rig.b('Socket_BatGrip_L').getWorldPosition(new THREE.Vector3()));
    const origin = palm.sub(modern ? bakedTopGrip(batQuat, 'l').offset
      : new THREE.Vector3(0, BATTING_GRIP.physicsGripY, 0).applyQuaternion(batQuat));
    const style = modern ? armStyle(key, inStance ? 0 : progress) : undefined;
    if (style) batQuat.multiply(this.aboutHandle.setFromAxisAngle(HANDLE, stanceRoll(inStance ? 0 : progress) + style.roll));
    seatHands(rig, batQuat, origin, 'l', undefined, !inStance && shot === 'defend', null, style);
    // Players fix (Sai): never through the legs or pads. With the legs final (seatHands may move the pelvis), turn
    // the bat about the top-hand grip until the blade is clear; the CCD pass below then re-pins the bottom hand on it.
    this.batClear = keepBatClear(origin, batQuat, this.legSegments(this.batter));
    if (!inStance && !leaving && this.toBall.weight > 0 && !this.debug) this.reachOut(batQuat, origin);
    // The bat has been moved in his hands: both go with it, and the body after them as far as an arm is too short.
    if (style) { seatHands(rig, batQuat, origin, 'l', undefined, !inStance && shot === 'defend', null, style); this.bottomGripError = offHandle(rig, batQuat, origin, 'l', style.slant[1]); }
    if (regrip) for (const { bone, position, quaternion } of regrip) {
      bone.position.lerp(position, 1 - settled);
      bone.quaternion.slerp(quaternion, 1 - settled);
    }
    this.placeBat(this.batter, this.batPivot, batQuat, origin);
    this.carryBat(this.batter, this.batPivot, 'both', settled);
    this.notePad(this.padded?.y ?? .4);
    this.mirrorClip=this.hand==='left';
    return true;
  }
  /** Hand-keyed fielding clips "Field_*" (tools/cricket/anim_field.py, built in Blender on Colab): one AnimationMixer per
   * fielder actor so outfielders (including LOD actors sharing fielder.glb's AnimationClips) never interfere. */
  private fieldMixers=new Map<Actor,{mixer:THREE.AnimationMixer;actions:Map<FieldClipName,THREE.AnimationAction>}>();
  private bindFieldClips(actor:Actor,clips:readonly (readonly [FieldClipName,THREE.AnimationClip])[]){
    if(!clips.length)return;
    const mixer=new THREE.AnimationMixer(actor.root);
    const actions=new Map<FieldClipName,THREE.AnimationAction>();
    for(const [name,clip] of clips)actions.set(name,mixer.clipAction(clip));
    this.fieldMixers.set(actor,{mixer,actions});
  }
  /** Pose a fielder actor from fielder.glb's clips (?fieldclip=0 = procedural fallback). */
  private poseFielderClipAt(actor:Actor,clip:FieldClipName,time:number,loop=false,up=false,target?:THREE.Vector3):boolean{
    const entry=this.fieldMixers.get(actor);
    if(!entry)return false;
    const action=entry.actions.get(clip);
    if(!action)return false;
    samplePose(actor.rig,action.getClip(),time,loop);
    if(clip==='Keep_Crouch')keeperSet(actor.rig,up);
    if(clip==='Field_Catch'||clip==='Keep_Take'){
      receive(actor.rig,time,target??new THREE.Vector3(0,1.08,.43),clip==='Keep_Take');
    } else fieldDetail(actor.rig,clip,time);
    actor.poseSource=clip;
    actor.lockFeet=['Field_Run','Field_Throw','Field_Walk','Field_Ready','Keep_Crouch','Field_Catch','Keep_Take','Keep_Rise','Keep_Stump','Field_Pickup','UAL_Idle','UAL_Walk','UAL_Jog','UAL_CrouchIdle','Stand_Easy','Stand_Hips'].includes(clip);
    return true;
  }
  /** A standing loop held near its first key: the clip time drifts 0-0.06 s and back at ~0.2 Hz, so the hips move about
   * 1 cm (breathing) instead of the loop's full bounce. Each player gets its own phase. */
  private calmStance=false;
  /** Shot-direction arrow on the turf while the batter aims (controls v2), created on first use. */
  private aimArrow?:THREE.Mesh<THREE.ShapeGeometry,THREE.MeshBasicMaterial>;
  /** Show the aim arrow pointing along the world-space ground direction (dx, dz), or hide it (null). */
  setAimArrow(dir:{x:number;z:number}|null,batterX:number){
    if(!dir){if(this.aimArrow)this.aimArrow.visible=false;return;}
    if(!this.aimArrow){
      const s=new THREE.Shape();
      // Pointing along +y in shape space: a 0.16 m shaft from 0.9 m to 3.4 m, a 0.5 m wide head to 4.1 m.
      s.moveTo(-.08,.9);s.lineTo(.08,.9);s.lineTo(.08,3.4);s.lineTo(.25,3.4);s.lineTo(0,4.1);s.lineTo(-.25,3.4);s.lineTo(-.08,3.4);s.closePath();
      const g=new THREE.ShapeGeometry(s);g.rotateX(-Math.PI/2); // shape +y -> world -z (toward the bowler)
      this.aimArrow=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.3,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
      this.aimArrow.name='AimArrow';this.aimArrow.renderOrder=2;this.aimArrow.frustumCulled=false;this.scene.add(this.aimArrow);
    }
    this.aimArrow.position.set(batterX,.012,9.1);
    this.aimArrow.rotation.y=Math.atan2(-dir.x,-dir.z);
    this.aimArrow.visible=true;
  }
  private fill?:THREE.DirectionalLight;
  private readonly fillUp=new THREE.Vector3(0,6,0);
  private stanceStart=0;
  private calmClipTime(i:number){return .03*(1-Math.cos(2*Math.PI*.21*this.idleClock+i*1.7));}
  /** Run / walk loops phased by the distance covered (`stride`, m), so planted feet do not slide: the library clip when
   * it is bound, else the hand-keyed one. */
  private poseFielderRunAt(actor:Actor,stride:number,speed:number){
    return this.runAt(actor,actor.cycles,speed)
      ||this.poseFielderClipAt(actor,'Field_Run',(stride/1.8)*this.fieldClipDuration(actor,'Field_Run',0.7667),true);
  }
  /** The run and walk everybody shares: fielders, batters, the bowler on his way back and the umpires have one skeleton. */
  private readonly moves=new Map<FieldClipName,THREE.AnimationClip>();
  private runAt(actor:Actor,cycles:number,speed:number):boolean{
    const strides=this.gaits();
    if(!strides)return false;
    poseRunning(actor.rig,strides,cycles,speed);
    for(const side of ['l','r'] as const)actor.rig.grip(side,.5);
    actor.poseSource='Go_Run';actor.lockFeet=false;
    return true;
  }
  private walkAt(actor:Actor,cycles:number,speed=1.24):boolean{
    const strides=this.gaits();
    if(!strides)return false;
    poseWalking(actor.rig,strides,cycles,speed);
    for(const side of ['l','r'] as const)actor.rig.relax(side);
    actor.poseSource='Go_Walk';actor.lockFeet=true;
    return true;
  }
  private recorded?:Strides|null;
  private gaits():Strides|null{
    if(this.recorded===undefined&&this.moves.size){const of=(n:FieldClipName)=>this.moves.get(n),walk=of('Go_Walk'),jog=of('Go_Jog'),run=of('Go_Run'),long=of('UAL_Jog');this.recorded=walk&&jog&&run&&long?{walk,jog,run,long}:null;}
    return this.recorded??null;
  }
  /** A recorded upper body over whatever the legs do. `only`: just these bones of it. */
  private layer(actor:Actor,name:RecordedName,seconds:number,weight:number,only?:RegExp){const clip=this.moves.get(name);if(clip&&weight>0)layerPose(actor.rig,clip,seconds,weight,only);}
  /** Who has just caught it: when, and where he had his hands (as he sees it). The match lets him run on at once; he draws the ball in to his chest first. */
  private readonly caught=new Map<Actor,{t:number;at:number;point:THREE.Vector3}>();
  private keepCatch(actor:Actor,a:FielderView,s:GameSnapshot,speed:number,stride:number,keeper:boolean):boolean{
    const e=s.phase==='result'?s.events?.filter(x=>x.type==='catch'&&x.fielder===a.id).at(-1):undefined;
    if(!e){if(s.phase!=='result')this.caught.delete(actor);return false;}
    let held=this.caught.get(actor);
    if(!held||held.t!==e.t){actor.root.updateMatrixWorld(true);this.caught.set(actor,held={t:e.t,at:this.idleClock,point:actor.root.worldToLocal(new THREE.Vector3(e.x??a.x,e.y??1.2,e.z??a.z))});}
    const since=this.idleClock-held.at;
    if(since>DRAWS_IN)return false;
    const clip=keeper?'Keep_Take':'Field_Catch';
    if(speed<=RUN_FROM)return this.poseFielderClipAt(actor,clip,.16+since,false,false,held.point);
    if(!this.poseFielderRunAt(actor,stride,speed))return false;
    actor.root.updateMatrixWorld(true);receive(actor.rig,.16+since,held.point,keeper);actor.poseSource=clip;
    return true;
  }
  /** At ease, each man in his own time: arms hanging, the weight on one leg, now and then hands on the hips. */
  private poseStanding(actor:Actor,i:number):boolean{
    if(!this.poseFielderClipAt(actor,i%4===2?'Stand_Hips':'Stand_Easy',this.idleClock+i*1.73,true))return this.poseFielderClipAt(actor,'UAL_Idle',this.idleClock+i*.91,true);
    for(const side of ['l','r'] as const)actor.rig.relax(side);
    return true;
  }
  private poseFielderWalkAt(actor:Actor,stride:number,speed:number){
    return this.walkAt(actor,actor.cycles,speed)
      ||this.poseFielderClipAt(actor,'Field_Walk',(stride/1.32)*this.fieldClipDuration(actor,'Field_Walk',0.9),true);
  }
  /** Outfield throw at progress k (release at k = 0.6, synced to Field_Throw's 0.45 s release frame). The library
   * overhand throw was tried (high-end step 4) and dropped: at release it collapses into a deep lunge that reads as a
   * fall, while Field_Throw keeps a cricket thrower's upright wind-up and forward lean. */
  private poseFielderThrowAt(actor:Actor,k:number){
    const dur=this.fieldClipDuration(actor,'Field_Throw',.8);
    return this.poseFielderClipAt(actor,'Field_Throw',k<=0.6?(k/0.6)*.45:.45+((k-0.6)/0.4)*Math.max(0.05,dur-.45));
  }
  private fieldClipDuration(actor:Actor,clip:FieldClipName,fallback:number):number{
    return this.fieldMixers.get(actor)?.actions.get(clip)?.getClip().duration||fallback;
  }
  /** Latched keeper dive side (Keep_DiveR vs Keep_DiveL) so recovery continues the same dive clip. */
  private keeperDiveClip:'Keep_DiveR'|'Keep_DiveL'='Keep_DiveR';
  private keeperWasDiving=false;
  /** Hand-keyed umpire clips "Ump_*" (tools/cricket/anim_umpire.py, built in Blender on Colab): one mixer per umpire. */
  private readonly party=new WicketParty();
  /** The television director's picture in place of the match's own camera (render/scenes.ts): a shot, what is drawn into the ground for the
   * third umpire (with `path` nobody stands in it), and a batter on his way out or in. */
  private tv?:Television;
  readonly reviewScene=new ReviewScene();
  setTelevision(tv:Television|null){
    const walk=tv?.walk,was=this.tv?.walk;
    if((walk?.who??'')!==(was?.who??''))this.cutBatters();
    // The lights in the stumps belong to the moment that is shown, not to the one that has passed.
    if(tv?.crease&&this.wicketLights){const l=this.wicketLights[tv.crease];if(tv.broken&&!this.tv?.broken)l.flash();else if(!tv.broken)l.dark();}
    this.tv=tv??undefined;
  }
  /** Where the umpire at the bowler's end stands. */
  get bowlerAt(){const p=this.bowler?.root.position;return p?{x:p.x,z:p.z}:{x:0,z:-22};}
  get umpireAt(){const p=this.umpires[0]?.root.position;return p?{x:p.x,z:p.z}:{x:-.45,z:BOWLER_CREASE_Z-3.4};}
  private partyWanted=false;
  private readonly umpireWalk=new UmpireWalk(-.45,BOWLER_CREASE_Z-3.4,BOWLER_CREASE_Z);
  /** After a wicket: the fielding side comes together for as long as main.tsx says (render/wicketParty.ts). */
  setParty(on:boolean){this.partyWanted=on;}
  private stepParty(s:GameSnapshot){
    const fs=s.fielders??[],party=this.party;
    if(this.replaying||this.debug||s.stage==='delivery'||s.stage==='in-play')party.clear();
    else if(this.partyWanted&&!party.active&&!party.size&&s.lastResult?.wicket){
      const last=(type:string)=>s.events?.filter(e=>e.type===type&&e.fielder!==undefined).at(-1)?.fielder;
      const out=s.lastResult.dismissal??s.lastResult.outcome,bowler=fs.find(f=>f.role==='bowler')?.id??-1;
      this.parties++;
      party.start(fs,(out==='caught'?last('catch'):out==='run-out'?last('throw')??last('collect'):undefined)??bowler,this.hand==='left'?-1:1,id=>{
        const f=fs.find(x=>x.id===id),actor=f&&this.actorFor(f,s),fell=actor&&this.dived.get(actor);
        return !fell||!actor?0:Math.max(0,this.fieldClipDuration(actor,f!.role==='keeper'?this.keeperDiveClip:'Field_Dive',1)-(this.idleClock-fell.since));
      },out==='caught'?DRAWS_IN-.08:undefined);
    }else if(!this.partyWanted&&party.active)party.end();
    party.step(this.lastDt,fs);
  }
  /** One of the men in the celebration. The legs run or stand as his way asks; what the arms and the back do was recorded from people. */
  private poseParty(actor:Actor,a:FielderView,stride:number,i:number){
    const speed=Math.hypot(a.vx,a.vz),party=this.party,star=party.mood(a.id)==='star',there=party.arrived(a.id),{smoothstep,clamp}=THREE.MathUtils;
    if(speed>RUN_FROM)this.poseFielderRunAt(actor,stride,speed);
    else if(speed>.45)this.poseFielderWalkAt(actor,stride,speed);
    else if(!this.poseStanding(actor,i+1))poseFielder(actor.rig,this.idleClock+i*.9,0);
    if(!party.active)return;
    actor.root.updateMatrixWorld(true);
    const t=party.clock,close=smoothstep(there,star?1.15:.85,star?1.8:1.45);
    if(star){
      // He shakes his fist, spreads his arms or throws them up: another one with every wicket. They reach him, and up go both arms.
      const way=(['Cel_Fist','Cel_Wings','Cel_ArmsUp'] as const)[this.parties%3],last=this.moves.get(way)?.duration??1,began=smoothstep(t,.08,.42),met=smoothstep(there,.05,.5);
      this.layer(actor,way,way==='Cel_Fist'?t*1.08:Math.min(last*.97,t*1.15),began*(1-met));
      this.layer(actor,'Cel_ArmsUp',.9+.05*Math.sin(t*2.3),met*(1-close));
      for(const side of ['l','r'] as const)actor.rig.grip(side,way==='Cel_Fist'&&met<.5&&side==='r'?.95*began:.2);
    }else{
      // Hands meet, now and then with a jump of joy in the arms.
      const five=smoothstep(there,0,.16)*(1-smoothstep(there,.75,1.1));
      if(i%3===1)this.layer(actor,'Cel_Glad',.6+t*.9,Math.max(five,.65*smoothstep(t,.3,.7)*(1-close)));
      else this.layer(actor,'Cel_FiveHigh',clamp(.3+there,0,.98),five);
    }
    if(close<=0)return;
    // Then arms round each other's shoulders, heads together.
    turn(actor.rig,'spine_01',.17*close);turn(actor.rig,'neck_01',.14*close);
    for(const side of ['l','r'] as const){const x=side==='l'?1:-1;arm(actor.rig,side,[x*.56,1.42+.02*Math.sin(t*3+i),.27],[x,0,.4],[0,-1,.2],close,.12);}
  }
  private parties=0;
  private umpMixers=new Map<Actor,{mixer:THREE.AnimationMixer;actions:Map<UmpClipName,THREE.AnimationAction>}>();
  private coat?:UmpireCoat;
  private coatClock=0;
  /** How far the keeper has come up out of his squat (0 to 1). */
  private keeperRise=0;
  private raisedBall?:THREE.Mesh;
  private umpState:Array<{clip:UmpClipName;clock:number}>=[];
  private bindUmpClips(actor:Actor,clips:readonly (readonly [UmpClipName,THREE.AnimationClip])[]){
    if(!clips.length)return;
    const mixer=new THREE.AnimationMixer(actor.root);
    const actions=new Map<UmpClipName,THREE.AnimationAction>();
    for(const [name,clip] of clips)actions.set(name,mixer.clipAction(clip));
    this.umpMixers.set(actor,{mixer,actions});
  }
  /** Pose an umpire actor from umpire.glb's clips (?umpclip=0 = procedural fallback). */
  private poseUmpClipAt(actor:Actor,clip:UmpClipName,time:number,loop=false):boolean{
    const entry=this.umpMixers.get(actor);
    if(!entry)return false;
    const idle=clip==='Ump_Stand'||clip==='Ump_Watch';
    const action=entry.actions.get(idle?clip:'Ump_Stand');
    if(!action)return false;
    samplePose(actor.rig,action.getClip(),idle?time:0,loop);
    if(idle){
      officialSet(actor.rig,actor===this.umpires[1],clip==='Ump_Watch',time);
      if(clip==='Ump_Stand')accessories(actor.rig,time);
    }else signal(actor.rig,clip.slice(4) as Signal,time);
    if(actor===this.umpires[0]&&this.raisedBall){
      this.raisedBall.visible=clip==='Ump_NewBall';
      if(this.raisedBall.visible){
        const finger=actor.rig.b('middle_01_r');
        const centre=finger.getWorldPosition(this.tmpA).addScaledVector(actor.rig.palmNormal('r'),.033);
        this.raisedBall.position.copy(finger.worldToLocal(centre));
      }
    }
    return true;
  }
  private umpClipDuration(actor:Actor,clip:UmpClipName,fallback:number):number{
    return this.umpMixers.get(actor)?.actions.get(clip)?.getClip().duration||fallback;
  }
  private requestedSignal?:{name:Signal;remaining:number};

  /** Presentation hook for scorers and replay decisions absent from the simulation. */
  showUmpireSignal(name:Signal){
    this.requestedSignal={name,remaining:1.55};
  }

  private umpireSignalClip(s:GameSnapshot,out:string|undefined,wicketCelebration:boolean):UmpClipName|null{
    if(this.requestedSignal){
      const request=this.requestedSignal;
      request.remaining-=this.lastDt;
      if(request.remaining<=0)this.requestedSignal=undefined;
      return `Ump_${request.name}`;
    }
    // The first ball of a match: the umpire had it up while the bowler was running in, with nothing in his hand. The bowler has it.
    if(s.officialDecision&&s.officialDecision!=='NewBall')return `Ump_${s.officialDecision}`;
    // The finger for a decision that is being asked about, and the answer: out, or both hands across the waist.
    if(s.review){const {stage,appeal,out:given}=s.review;if(stage==='offer')return appeal.onField?'Ump_Out':null;if(stage==='done')return given?'Ump_Out':'Ump_DeadBall';return null;}
    if(s.phase==='result'||this.debug?.outcome!==undefined){
      const lr=s.lastResult;
      if(out==='dead-ball')return 'Ump_DeadBall';
      if(wicketCelebration||(s.phase==='result'&&lr?.wicket))return 'Ump_Out';
      if(lr?.extra==='leg-bye'||out==='leg-bye')return 'Ump_LegBye';
      if(lr?.extra==='bye'||out==='bye')return 'Ump_Bye';
      if(out==='six')return 'Ump_Six';
      if(out==='four')return 'Ump_Four';
      if(out==='wide'||(s.phase==='result'&&lr?.extra==='wide'))return 'Ump_Wide';
      if(out==='no-ball'||(s.phase==='result'&&lr?.extra==='no-ball'))return 'Ump_NoBall';
      return null;
    }
    if(s.stage==='in-play'&&s.calls?.length){
      if(s.calls.includes('wide'))return 'Ump_Wide';
      if(s.calls.includes('no-ball'))return 'Ump_NoBall';
    }
    return null;
  }
  private batPivot2 = new THREE.Group();
  ready: Promise<void>;
  private observer: ResizeObserver;
  private frame = 0;
  private elapsed = 0;
  fps = 0;
  error = '';
  readonly director = new CameraDirector();
  private bails: Record<WicketEnd, BailState[]> = { striker: [], bowler: [] };
  private stumps: Record<WicketEnd, THREE.Mesh[]> = { striker: [], bowler: [] };
  private lastEventCount = 0;
  private bowlerOffset = new THREE.Vector3();
  private plantOffset = new THREE.Vector3();
  private readonly releaseHips = new THREE.Vector3();
  private releaseStyle: BowlerStyle = 'pace';
  private dressedAs?: string;
  private handBallScale = 1;
  /** Release fit (diagnostics): engine release height, the hand ball's height at the release frame, bowler scale. */
  releaseFit = { target: 0, hand: 0, scale: 1 };
  private renderKnobs: { aa: boolean; scale: number; shadow: boolean };
  private readonly time: MatchTime;
  /** The floodlights are on: at night, and in the evening. */
  private readonly night: boolean;
  private readonly fog: THREE.Fog;
  private readonly glowSprites: THREE.Sprite[];
  private environment?: THREE.WebGLRenderTarget;
  /** Whoever stands on the field is lit by the ground around him (render/groundLight.ts); the stands by the open sky. */
  private groundLight?: GroundLight;
  private photographGround() {
    if (this.disposed || this.quality === 'low' || this.cameraActive || !this.skyTexture) return;
    this.groundLight ??= new GroundLight(this.renderer, (this.skyTexture.image as { width: number }).width / 4);
    this.groundLight.take(this.scene, this.camera, this.onTheField());
    this.lightPeople();
  }
  /** Everything that is not the ground itself. */
  private onTheField() {
    return this.scene.children.filter(o => !(o instanceof THREE.Light) && !ROUND_THE_GROUND.test(o.name));
  }
  private lightPeople() {
    if (!this.groundLight) return;
    for (const root of this.onTheField()) if (!/Grass/.test(root.name)) root.traverse(o => { if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) this.groundLight!.shine(m, GROUND_LIGHT); });
    // The stands too: under their roofs nearly all light comes up from the sunlit field, which a picture of the sky does not know.
    for (const o of this.scene.children) if (o instanceof THREE.Mesh && o.name.startsWith('stadium_batch') && /Concrete|StandsNavy|Seat|Steel|Pavilion|Soffit|Canopy|Trim|Balustrade/.test((o.material as THREE.Material).name)) this.groundLight.shine(o.material as THREE.Material, STANDS_LIGHT);
  }
  private skyTexture?: THREE.Texture;
  private disposed = false;
  /** Stage 5.1 walk-back, driven by main.tsx (the single timer that also gates the next delivery): walk id and
   * progress 0..1. A new id starts a walk from wherever the bowler is now. */
  private walkCmd = { id: 0, k: 1 };
  private walkSeen = -1;
  private walkFrom = new THREE.Vector3();
  /** Run-up distance travelled (drives the running cadence so the feet match the ground speed). */
  private bowlerCycles = 0;
  private diag: PhysicsDiagnostics | null = null;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  /** Replay mode: the snapshot is historical (no event side effects). */
  replaying = false;
  constructor(private host: HTMLElement, tier = 'balanced') {
    this.slim = tier === 'low';
    const rq = new URLSearchParams(location.search);
    this.time = matchTime(location.search, typeof localStorage === 'undefined' ? undefined : localStorage); this.night = this.time !== 'day';
    this.renderKnobs = { aa: rq.get('aa') !== '0', scale: Math.min(1, Math.max(0.3, Number(rq.get('rscale') ?? 0.7) || 0.7)), shadow: rq.get('rshadow') !== '0' };
    this.renderer = new THREE.WebGLRenderer({ antialias: tier === 'low' && rq.get('aa') !== '0' /* cheap on phones, which draw in tiles; other settings smooth their own targets */, stencil: true, powerPreference: 'low-power' });
    this.ballVisibility = new BallVisibility(this.renderer);
    this.ballVisibility.setAntialias(stadiumMSAA(this.quality, false, this.renderKnobs.aa));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // refreshed on camera changes and at the tier cadence in draw()
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const tone = toneCurve();
    this.renderer.toneMapping = tone === 'neutral' ? gradedNeutral() : tone === 'aces' ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = TONE_EXPOSURE[tone];
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', () => { if (!this.disposed) this.onContextLost?.(); });
    const fogRange = STADIUM_FOG[this.time], dusk = this.time === 'dusk';
    airInFog(this.time);
    if (this.night) this.roofLights = new RoofLights();
    this.scene.fog = this.fog = new THREE.Fog(dusk ? '#8a7482' : this.night ? '#788ca9' : '#c9cdd0', fogRange.near, fogRange.far);
    this.scene.background = this.fog.color.clone();
    this.camera.position.set(2.4, 3.3, 15.5);
    this.camera.lookAt(0, 1.1, -4);
    this.scene.add(new THREE.HemisphereLight(dusk ? '#e4cfd8' : this.night ? '#dfe3ea' : '#d5e7ff', this.night ? '#777777' : '#8a8c6c' /* Graphics V2: green-brown ground bounce */, AMBIENT[this.time].hemisphere));
    const directional = DIRECTIONAL_LIGHT[this.time];
    const sun = this.sun = new THREE.DirectionalLight(this.night ? '#fbfaf5' : '#fff0d6', directional.key);
    sun.position.fromArray(SUN_POSITION[this.time]); sun.castShadow = !this.night; // floodlit: four faint shadows on the turf instead (render/groundShadow.ts)
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = .015; sun.shadow.camera.layers.enable(SHADOW_LAYER);
    this.scene.add(sun);
    this.ballVisibility.toLight.copy(sun.position).normalize();
    this.updateShadowCamera('lobby');
    // High-end step 2: a broadcast camera fill. The day sun stands behind the bowler, so from the batting camera every
    // player faced us in shade and fully drawn whites read grey; the fill now follows the camera (placed each frame in
    // draw), lighting what the viewer sees, as an outside-broadcast fill does.
    const fill = this.fill = new THREE.DirectionalLight(this.night ? '#f7f7f3' : '#d9e4ff', directional.fill);
    fill.position.set(30, 18, 20); this.scene.add(fill, fill.target);
    this.glowSprites = addFloodlightGlow(this.scene, this.night);
    // The mesh, seam and shadow retain their physical scale in every graphics mode.
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 20, 14), new THREE.MeshStandardMaterial({ color: '#9a1418', roughness: .38, emissive: '#6e0d10', emissiveIntensity: .55 }));
    this.ball.castShadow = true; this.scene.add(this.ball);
    this.scene.add(this.ballStreak.mesh); // Graphics V3 step 8
    this.scene.add(this.bounceMark.group); // Graphics V2: puff and scuff where the ball pitched
    this.scene.add((this.effects=new Effects(this.night)).mesh);
    this.contactShadows = new ContactShadows(this.scene, 46); // ball + 15 actors x (2 feet + body)
    if (new URLSearchParams(location.search).get('physdiag') === '1') { this.diag = new PhysicsDiagnostics(); this.scene.add(this.diag.group); }
    this.ready = Promise.all([this.load(), this.addSky()])
      .then(() => this.setKit(new URLSearchParams(location.search).get('kit') === 'whites' ? 'whites' : 'coloured'))
      .then(async () => {
        await this.precompile();
        if (!this.disposed) {
          try { await this.ballVisibility.prepareOverlay(); }
          catch (error) { console.warn('Ball overlay precompile skipped', error); }
          this.photographGround();
        }
      });
    // Pass 9: the crowd and runtime LODs stream in once the lobby has painted, then their shaders compile off the
    // main thread. Nothing in play waits for them (the crowd is optional and LODs swap in when installed).
    this.extrasReady = this.ready
      .then(() => new Promise<void>(resolve => setTimeout(resolve, 1200)))
      .then(() => this.disposed ? undefined : this.pendingCrowd?.())
      .then(() => { if (this.disposed) return; this.growGrass(true, true); return this.precompile(); })
      .then(() => this.photographGround()) // again, with the crowd in
      .finally(() => { this.pendingCrowd = undefined; this.ktx?.dispose(); this.backdropVersion++; /* the lobby draws only on a change: show the crowd */ });
    this.extrasReady.catch(e => console.warn('crowd not loaded', e));
    this.observer = new ResizeObserver(()=>this.resizeSoon()); this.observer.observe(host); this.resize();
  }
  private async load() {
    void loadFolds(assetUrl(CLOTH_FOLDS), this.renderer.capabilities.getMaxAnisotropy()).catch(e => console.warn('cloth folds unavailable', e));
    // Graphics V2: assets may be meshopt-compressed with KTX2 (Basis) textures (built on Colab, docs/GRAPHICS_PLAN.md).
    const textures = this.ktx = new PlayerTextures().setTranscoderPath('/basis/').setWorkerLimit(2).detectSupport(this.renderer);
    await this.loadModels(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(textures));
  }
  /** The browser took the graphics card away: nothing drawn so far survives. */
  onContextLost?: () => void;
  /** Download progress of the 3D files, 0 to 1. */
  onProgress?: (fraction: number) => void;
  private ktx?: PlayerTextures;
  private pendingCrowd?: () => Promise<void>;
  /** Compile every shader the scene needs without blocking the main thread (KHR_parallel_shader_compile when the
   *  driver has it). Without this the first draw links ~34 programs synchronously: 9 s of a 13 s freeze measured
   *  under 4x CPU throttle on a phone viewport. */
  private async precompile() {
    try {
      const compile = () => this.ballVisibility.precompile(this.scene, this.camera);
      await (this.lods ? this.lods.prime(this.camera, compile) : compile());
      // Without that extension the driver finishes a program when it is first read. Read them one at a time, letting the
      // page breathe in between, instead of all together in the first frame.
      for (const program of [...this.renderer.info.programs ?? []]) {
        if (this.disposed) return;
        const t = performance.now();
        program.getUniforms();
        if (performance.now() - t > 4) await new Promise(resolve => setTimeout(resolve));
      }
    } catch (e) { console.warn('shader precompile skipped', e); }
  }
  private async loadModels(loader: GLTFLoader) {
    // The bar counts bytes, weighted by rough file size (MB): the stadium is about half of it all.
    const weight=(p:string)=>p.includes('stadium_phone')?5:p.includes('stadium')?15:p===FULL_BATTER?4:p.includes('fielder.glb')||p===SQUAD?2:1;
    const parts=new Map<string,[done:number,weight:number]>();
    const report=()=>{let done=0,all=0;for(const [d,w] of parts.values()){done+=d*w;all+=w;}this.onProgress?.(all?done/all:0);};
    const get=(p:string)=>{
      parts.set(p,[0,weight(p)]);
      return loader.loadAsync(assetUrl(p),e=>{if(e.lengthComputable&&e.total){parts.set(p,[Math.min(1,e.loaded/e.total),weight(p)]);report();}})
        .finally(()=>{parts.set(p,[1,weight(p)]);report();});
    };
    // Offline, the optional batter is there only if this device has used it before. The standard one is always saved.
    const batter=get(FULL_BATTER).catch(e=>{console.warn('full-detail batter unavailable, using the standard one',e);return get('/assets/batter.glb');});
    // Optional too: without it the turf keeps its painted detail.
    const scan=this.ktx?this.ktx.loadAsync(assetUrl(TURF_SCAN)).catch(()=>undefined):undefined;
    // The rest of the players in the same kit, with heads and hands of their own. Also optional.
    const squadFile=get(SQUAD).catch(e=>{console.warn('full-detail squad unavailable, using the standard players',e);return undefined;});
    const [stadium, turfScan, squad, batterGltf, bowlerGltf, fielderGltf, fielderLod, equipment] = await Promise.all([this.slim?get(PHONE_STADIUM).catch(e=>{console.warn('light stadium unavailable, using the full one',e);this.slim=false;return get('/assets/stadium.glb');}):get('/assets/stadium.glb'),scan,squadFile,batter,get('/assets/bowler.glb'),get('/assets/fielder.glb'),get('/assets/fielder_lod.glb'),get('/assets/equipment.glb')]);
    stadium.scene.updateMatrixWorld(true);
    const batches=new Map<string,{material:THREE.Material,geometries:THREE.BufferGeometry[],canopy:boolean}>();
    stadium.scene.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material)&&o.material.name!=='Stadium_BoundaryRope'/* it lies inside the cushions (render/ropeCushion.ts) */){
      const canopy=o.name.includes('Canopy'),key=o.material.uuid+canopy;
      let group=batches.get(key);if(!group){group={material:o.material,geometries:[],canopy};batches.set(key,group);}
      group.geometries.push(floatGeometry(o.geometry).applyMatrix4(o.matrixWorld));
    }});
    batches.forEach(group=>{const geometry=mergeGeometries(group.geometries);if(geometry){if(geometry.getAttribute('color')&&group.material instanceof THREE.MeshStandardMaterial)group.material.vertexColors=true; /* Graphics V2: baked AO (tools/cricket/stadium_ao.py) */const mesh=new THREE.Mesh(geometry,group.material);mesh.matrixAutoUpdate=false;mesh.name='stadium_batch'+(group.canopy?'_canopy':'');mesh.receiveShadow=group.material.name!=='Stadium_SightScreen'; /* high-end step 2: the coarse roof shadow drew jagged wedges across the screens */mesh.castShadow=group.canopy;this.scene.add(mesh);}group.geometries.forEach(g=>g.dispose());});
    const materials = new Set([...batches.values()].map(group => group.material));
    // High-end step 2: the six panels of each sightscreen stand 6 cm apart, and the dark steel braces behind showed through
    // the slits as streaks. A plain backing board just behind the faces (tools/cricket/stadium.py: faces at |z| 73.53,
    // panel boxes from 73.60) closes them. Both ends in one mesh, one draw call.
    {const screen=[...materials].find(m=>m.name==='Stadium_SightScreen');
     if(screen){const boards=[1,-1].map(sign=>{const g=new THREE.PlaneGeometry(14,6.2);g.rotateY(sign>0?Math.PI:0);g.translate(0,.55+3.1,sign*73.57);return g;});
      const backing=new THREE.Mesh(mergeGeometries(boards),screen);boards.forEach(g=>g.dispose());backing.name='stadium_batch_backing'; /* a stadium batch: the phone shell bakes it in and hides it like the rest */backing.matrixAutoUpdate=false;this.scene.add(backing);}}
    // Every second aisle has no tunnel in the back wall of the lower tier, and the bright sky showed through the gaps as
    // white blocks. A dark wall just behind closes them, like the tunnels (tools/cricket/stadium.py: oval 64 x 70 m, wall 21.15 m out).
    {const N=96,at:number[]=[],index:number[]=[];
     for(let i=0;i<N;i++){
      const t=i/N*Math.PI*2,nx=Math.cos(t)/64,nz=Math.sin(t)/70,l=Math.hypot(nx,nz),x=64*Math.cos(t)+21.7*nx/l,z=70*Math.sin(t)+21.7*nz/l;
      at.push(x,6.2,z,x,10.2,z);
      const a=2*i,b=2*((i+1)%N);index.push(a,b,a+1,b,b+1,a+1);
     }
     const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(at,3));g.setIndex(index);g.computeVertexNormals();
     const wall=new THREE.Mesh(g,new THREE.MeshLambertMaterial({name:'Stadium_BackWall',color:'#2b3139',side:THREE.DoubleSide}));
     litRooms(wall.material,this.night);
     wall.name='stadium_batch_wall';wall.matrixAutoUpdate=false;wall.frustumCulled=false;this.scene.add(wall);}
    if(!this.night)this.roof=drawRoofShade(this.renderer,this.scene.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh&&o.name.startsWith('stadium_batch')
      &&!/Grass|Pitch|Apron|Rope|AdBoard|BoundaryPad/.test((o.material as THREE.Material).name)),this.sun.position.clone().sub(this.sun.target.position));
    const air=AIR[this.time];
    this.ballVisibility.setAir({roof:this.roof,toSun:this.sun.position.clone().sub(this.sun.target.position),sunlight:new THREE.Color(air.sunlight).multiplyScalar(air.sun),sky:new THREE.Color(air.sky).multiplyScalar(air.shade),
      thickness:air.thickness,lamps:LAMPS.map(l=>new THREE.Vector3(...l)),lamplight:new THREE.Color(air.lamplight).multiplyScalar(air.lamps)});
    const rebuiltGround = [...materials].some(material => material instanceof THREE.MeshStandardMaterial
      && material.name === 'Stadium_Pitch' && material.roughnessMap);
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      // Graphics V3: the shell's baked lightmap (tools/cricket/stadium_lightmap.py) arrives as the occlusion texture on
      // TEXCOORD_1: R = ambient occlusion (three.js applies it to indirect light), G = sun visibility, which also
      // shades the direct light by day (roof and tier shadows on the stands). Night has no sun term.
      // The sightscreens face the field in open light, and their lightmap islands showed seams, bright wedges and a dark
      // streak across the panels (high-end step 2): drawn without it they are the even matte board a sightscreen is.
      if (material.name === 'Stadium_SightScreen' && material.aoMap) { material.aoMap = null; material.needsUpdate = true; }
      if (material.aoMap) applyStadiumLightmap(material, this.night ? 0 : 0.8, this.night ? STANDS_AT_NIGHT : 1);
      if (material.name === 'Stadium_Pitch' || material.name === 'Stadium_Grass') {
        if (!rebuiltGround) {
          material.color.multiplyScalar(.9);
          material.normalScale.multiplyScalar(.55);
          addSurfaceDetail(material, material.name === 'Stadium_Grass' ? 'grass' : 'pitch');
        } else if (material.name === 'Stadium_Grass' && material.normalMap) {
          material.normalMap.wrapS = material.normalMap.wrapT = THREE.RepeatWrapping;
          material.normalMap.repeat.setScalar(153 / 2);
          material.normalMap.offset.setScalar(-153 / 4);
          material.normalMap.needsUpdate = true;
          this.turf = material; material.color.copy(TURF_DYE);
          if (turfScan) {
            turfScan.wrapS = turfScan.wrapT = THREE.RepeatWrapping;
            this.groundMaps.push(this.turfScan = turfScan);
          }
          this.updateTurfDetail();
        } else if (material.name === 'Stadium_Pitch') {
          addPitchWear(material, FOOTMARKS, STRIKER_CREASE_Z, 1, turfScan); // Graphics V3 step 5: crease wear + footmark decals
        }
        this.groundMaps.push(...[material.map, material.normalMap, material.roughnessMap].filter((m): m is THREE.Texture => !!m));
      } else if (material.name === 'Stadium_OutfieldApron' && rebuiltGround) {
        material.color.multiply(new THREE.Color(.83,1,.84));
        material.roughness=1;
        material.envMapIntensity=.55;
        underRoof(material,this.roof);
      } else if (material.name === 'Stadium_OutfieldApron' && !rebuiltGround) {
        addSurfaceDetail(material, 'apron');
      } else if (material.name === 'Stadium_StandsNavy') {
        material.color.set('#4d535c'); paintedPanels(material);
      } else if (material.name === 'Stadium_Concrete') {
        paintedSteps(material);
      } else if (material.name === 'Stadium_GlassBalustrade') {
        glassFront(material);
      } else if (material.name === 'Stadium_RoofCanopy' || material.name === 'Stadium_Soffit') {
        fabricRoof(material, this.night, this.roofLights?.uniforms);
      } else if (/PavilionGlass|Vomitory/.test(material.name) && this.night) {
        litRooms(material, true);
      } else if (material.name === 'Stadium_FloodlightLamp') {
        material.emissiveIntensity = FLOODLIGHT_EMISSIVE[this.time]; // Graphics V3 step 9: night panels bloom
      } else if (material.name === 'Stadium_AdBoardLED') {
        // Graphics V2 (plan part 8.6): boundary boards read mid-tone by day, not glowing panels behind the ends.
        material.emissiveIntensity = this.night ? .8 : .28;
        const { sheet } = this.wall = new LedWall();
        for (const own of new Set([material.map, material.emissiveMap])) own?.dispose();
        material.map = sheet; if (material.emissiveMap) material.emissiveMap = sheet;
        material.roughness = .8;
        // The printed face lies 5 mm in front of its panel, too little for a phone's depth buffer across the ground: they speckled.
        material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -8;
      } else if (material.name === 'Stadium_AdBoardPanel') {
        material.color.set('#161f30'); material.roughness = .5; // fascia: near-black navy, not saturated royal blue
      } else if (material.name === 'Stadium_ScoreboardScreen') {
        material.color.set('#0a0d14'); material.emissive.set('#000000'); // the rim round the big screen: it glowed royal blue
      } else if (STADIUM_TRIM[material.name]) {
        material.color.set(STADIUM_TRIM[material.name]);
      } else if (material.name === 'Stadium_SightScreen') {
        // Graphics V2 (plan part 8): red-ball sightscreens are plain matte off-white; no sheen, never glowing.
        // High-end step 2: it faces away from the day sun, so lit by the sky alone it read mid-grey. A quarter of its own
        // colour as self-light keeps it the bright, even board players see the red ball against (it still never glows).
        this.sightScreen = material;
        material.color.set('#e9e7df'); material.roughness = .95; material.metalness = 0;
        material.emissive.set('#e9e7df'); material.emissiveIntensity = this.night ? 0 : .28;
        slattedScreen(material);
      } else if (material.name === 'Stadium_SeatGold' || material.name === 'Stadium_SeatOrange' || material.name === 'Stadium_SeatRoyal') {
        seatPlastic(material);
      }
    }
    stadium.scene.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});
    this.applyGroundFiltering();
    this.bigScreen=new BigScreen(this.scene);this.scene.add(standSigns(this.night));
    this.ribbon=new Ribbon(this.scene.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh&&/^Stadium_Trim(Gold|Orange)$/.test((o.material as THREE.Material).name)),this.night);
    this.scene.add(this.ribbon.mesh);
    const cushions=ropeCushions();underRoof(cushions.material,this.roof);this.scene.add(cushions);
    const leds=this.night&&this.scene.children.find((o):o is THREE.Mesh=>o instanceof THREE.Mesh&&(o.material as THREE.Material).name==='Stadium_AdBoardLED');
    if(leds){const glow=boardGlow(leds,this.wall?.on);this.scene.add(glow);if(this.wall)this.wall.changed=()=>glow.show(this.wall!.on);}
    // By slot % 3. Standard players: the outfield LOD carries a UBC beard; a clone without it gives two faces in the field.
    const outfield=[0,1,2].map(()=>({...fielderLod,scene:clone(fielderLod.scene) as THREE.Group}));
    const fit=squad&&batterGltf.scene.getObjectByName('BatterTailoring')?(outfit:Outfit)=>tailor(batterGltf.scene,squad.scene,outfit):undefined;
    const dressUmpire=fit?.(OUTFITS.umpire);
    if(fit){
      fit(OUTFITS.bowler)(bowlerGltf.scene);
      fit(OUTFITS.keeper)(fielderGltf.scene);
      outfield.forEach((g,i)=>fit(OUTFITS.outfield[i])(g.scene));
    }else for(const g of outfield.slice(0,2))g.scene.getObjectByName('Hair_Beard')?.removeFromParent();
    flexKeeperPads(fielderGltf.scene);
    fitGloves(batterGltf.scene,this.lightPath);
    fitGloves(fielderGltf.scene);
    fitUnderKit(batterGltf.scene);
    fitUnderKit(fielderGltf.scene);
    const fieldSide=[fielderGltf,...outfield];
    [batterGltf,bowlerGltf,...fieldSide].forEach(g=>shapeKit(g.scene));
    [batterGltf,bowlerGltf,...fieldSide].forEach(g=>{mergeSkinned(g.scene);takeIn(g.scene);refit(g.scene);straightLegs(g.scene);carriage(g.scene);stripUnitScaleTracks(g.animations);}); // players step 2: scale tracks off (proportions in Actor)
    const padCentres=slimPads(batterGltf.scene); // players fix: slimmer pads (bind pose)
    for(const g of [batterGltf,fielderGltf])g.scene.traverse(o=>{
      if(!(o instanceof THREE.SkinnedMesh)||!Array.isArray(o.material))return;
      const parts=o.geometry.groups.filter((q:{materialIndex?:number})=>/_(Gloves|Pads)$/.test(o.material[q.materialIndex??0]?.name));
      if(parts.length)shadeHollows(o.geometry,parts,.62);
    });
    const spawn=(gltf:typeof batterGltf)=>new Actor(clone(gltf.scene));
    batterGltf.scene.traverse(o=>{if(o instanceof THREE.Mesh){(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{const mm=m as THREE.MeshStandardMaterial;if(mm.name==='Batter_Pads')mm.color.set('#f7f7f4');else if(mm.name==='Batter_Gloves')mm.color.set('#f1f1ec');else if(mm.name==='Batter_Shoes'&&!mm.map)mm.color.set('#b9c0c8');});}});
    // The MakeHuman batter (tools/cricket/human_batter.py) brings its own helmet grille and textured cream kit.
    let ownGrille=false;batterGltf.scene.traverse(o=>{if(o instanceof THREE.Mesh)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{if(m.name==='Batter_HelmetGrille')ownGrille=true;});});
    // Stage 8A kit: cricket whites are cream, matt fabric with weave and folds; helmets a lacquered navy shell; pads
    // off-white. Applied once per shared material (fielders / bowler share theirs).
    // Graphics V3 step 6: players in MeshPhysicalMaterial (kit sheen, skin specular, filtered hair coverage).
    for(const g of [batterGltf,bowlerGltf,...fieldSide])upgradeCharacterMaterials(g.scene,this.characterMaterials);
    const kitDone=new Set<THREE.Material>();
    for(const g of [batterGltf,bowlerGltf,...fieldSide,equipment])g.scene.traverse(o=>{if(!(o instanceof THREE.Mesh))return;(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{
      const mm=m as THREE.MeshStandardMaterial;if(kitDone.has(mm)||!(mm instanceof THREE.MeshStandardMaterial))return;kitDone.add(mm);
      // Shirt, trousers and pads in distinct whites (they read as one body suit at the same cream): cream shirt, a
      // slightly darker trouser, bright synthetic pads with a little sheen.
      const detailed = !outfield.includes(g) && this.quality !== 'low';
      if (mm.name.endsWith('_Skin')) mm.userData.stubble = g === batterGltf ? 1.85 : mm.userData.stubble ?? (g === bowlerGltf ? 1.7 : 1.6);
      if (/KitWhite|Trousers|TeamKit/.test(mm.name)) {
        const trousers = mm.name.includes('Trousers');
        const modelled = mm.userData.crease === 'modelled'; // full-detail players: their cream, folds and seams are authored
        if (!modelled) {
          if (mm.map) mm.color.setScalar(trousers ? 1.06 : 1.16); // kept through kit changes since high-end step 2 (proportions.ts setKit)
          else if (mm.name.startsWith('Batter')) mm.color.set(trousers ? '#d6ccb6' : '#e6dcc7');
          addSurfaceDetail(mm, 'cloth', trousers ? .83 : 1, detailed);
        }
        mm.roughness = .88;
        mm.metalness = 0;
      } else if (detailed && mm instanceof THREE.MeshPhysicalMaterial && mm.name.endsWith('_Skin')) {
        skinFinish(mm, mm.userData.stubble as number);
      }
      else if(mm.userData.crease==='modelled'&&/^Batter_(Gloves|Pads)$/.test(mm.name)){
        const pads=mm.name==='Batter_Pads';mm.roughness=pads?.5:.62;if(mm instanceof THREE.MeshPhysicalMaterial)mm.specularIntensity=pads?.75:.5;
        if(detailed)sewn(mm,this.hideSide);
      }
      else if(/Pads|PadWhite/.test(mm.name)){mm.roughness=.55;if(mm.userData.crease!=='modelled')addSurfaceDetail(mm,'cloth',.6);}
      else if (/HelmetGrille$/.test(mm.name)) {
        // Bright steel on the full-detail batter, as on a match helmet.
        const steel = mm.vertexColors;
        mm.color.set(steel ? '#b4b8bc' : '#596370'); mm.metalness = steel ? .8 : .76; mm.roughness = steel ? .42 : .34;
      } else if (/Shoes$/.test(mm.name)) {
        mm.roughness=.61;
        mm.onBeforeCompile=shader=>{
          shader.vertexShader='varying vec3 boot;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nboot=position;');
          shader.fragmentShader='varying vec3 boot;\n'+shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            float welt = boot.y-.022-.12*max(boot.z-.09,0.);
            float line = 1.-smoothstep(.001,.002+fwidth(welt),abs(welt-.009));
            diffuseColor.rgb *= mix(vec3(.16,.20,.28),vec3(1.),smoothstep(-.002,.003,welt))*(1.-.55*line);`);
        };
      } else if (/(Cap|Hat)$/.test(mm.name) && mm.userData.crease === 'modelled') {
        mm.roughness = .92; // full-detail wool and felt: colour and shade are authored
      } else if (/Helmet$|HelmetShell|Cap$/.test(mm.name)) {
        const cap = mm.name.endsWith('Cap');
        mm.color.set(cap ? '#121a2b' : '#14213d');
        const satin = mm.userData.crease === 'modelled'; // cloth-covered match helmet
        mm.roughness = cap ? .85 : satin ? .46 : .23;
        mm.metalness = cap ? 0 : .09;
        if (detailed && !cap && mm instanceof THREE.MeshPhysicalMaterial) {
          mm.clearcoat = satin ? .22 : .64;
          mm.clearcoatRoughness = satin ? .38 : .19;
        }
      }
    });});
    // Players fix: cane ribs and rolled edges on the batting pads (after the kit pass, which sets the pad shader).
    batterGltf.scene.traverse(o=>{if(!(o instanceof THREE.Mesh))return;for(const m of Array.isArray(o.material)?o.material:[o.material])if(m instanceof THREE.MeshStandardMaterial&&/(^|_)Pads$/.test(m.name)&&!m.userData.padStyled&&m.userData.crease!=='modelled'){m.userData.padStyled=true;styleBattingPads(m,padCentres);}});
    this.batter=spawn(batterGltf);
    if(!ownGrille)this.addGrille(this.batter);this.batter.root.position.set(-.65,0,9.5);this.batter.root.rotation.y=Math.PI;this.scene.add(this.batter.root);
    {const useBatClip=new URLSearchParams(location.search).get('batclip')!=='0';
     if(useBatClip){
       this.batMixer = new THREE.AnimationMixer(this.batter.root);
       for (const key of BAT_CLIP_KEYS) {
         const clip = batterGltf.animations.find(c => c.name === (key === 'Stance' ? key : `Shot_${key}`));
         if (!clip) continue;
         const action = this.batMixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
         action.clampWhenFinished = true;
         this.batActions.set(key, action);
       }
     }}
    this.nonStriker=spawn(batterGltf);if(!ownGrille)this.addGrille(this.nonStriker);this.nonStriker.root.position.set(1.1,0,-9.4);this.scene.add(this.nonStriker.root);
    const bat=equipment.scene.getObjectByName('Bat');
    if (bat) {
      const blade: Record<string, THREE.Mesh> = {};
      bat.traverse(o => { if (o instanceof THREE.Mesh) blade[(o.material as THREE.Material).name] = o; });
      const willow = blade.Equipment_BatWillow, label = blade.Equipment_BatSticker;
      if (willow) this.batArt = finishBat(willow.material as THREE.MeshStandardMaterial, willow.geometry);
      if (willow && label) label.material = willow.material; // the blade is open under its old plain label
    }
    // Keep the physics anchor at the origin. The export's Ball node has a display offset.
    const matchBall=equipment.scene.getObjectByName('Ball')!;
    matchBall.traverse(part=>{
      if(!(part instanceof THREE.Mesh))return;
      const material=part.material as THREE.MeshStandardMaterial;
      if(material.name==='Equipment_BallLeather'){
        this.ball.geometry.dispose();
        (this.ball.material as THREE.Material).dispose();
        this.ball.geometry=part.geometry;
        this.ball.material=material;
        // Graphics V2: a deep cherry leather, clearly darker than the straw pitch in brightness (motion is tracked by
        // brightness contrast), lit from within enough that it never falls into shadow.
        material.color.set('#9a1418');
        material.emissive.set('#6e0d10');
        material.emissiveIntensity=.55;
        // Multiply the roughness map, retaining the difference between hemispheres. 0.78 -> 0.55 (2026-12-19): a sharper
        // gloss highlight catches the eye in flight.
        material.roughness=.55;
        material.envMapIntensity=1.18;
      }else this.ball.add(part.clone());
    });
    if(bat){for(const pivot of [this.batPivot,this.batPivot2]){const b=bat.clone();b.name='Bat';b.position.set(0,0,0);b.rotation.set(0,0,0);pivot.add(b);this.scene.add(pivot);}}
    this.bowler=spawn(bowlerGltf);
    if (new URLSearchParams(location.search).get('bowlclip') !== '0') {
      this.bowlMixer = new THREE.AnimationMixer(this.bowler.root);
      for (const clip of bowlerGltf.animations) {
        if (!['Bowl', 'Bowl_Spin', 'RunUp'].includes(clip.name)) continue;
        const action = this.bowlMixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        this.bowlActions.set(clip.name, action);
      }
    }
{const hb=this.ball.clone();hb.name='HandBall';hb.castShadow=true;this.handBall=hb;const hand=this.bowler.rig.b('hand_r');const ws=new THREE.Vector3();hand.getWorldScale(ws);this.handBallScale=1/Math.max(ws.x,1e-4);hb.scale.setScalar(this.handBallScale);
      // Ball held in the fingers: on the palm's side of the middle knuckle and a little ahead of it. (In the knuckle itself it lay on the back of the hand.)
      this.bowler.root.updateMatrixWorld(true);const knuckle=this.bowler.rig.b('middle_01_r').getWorldPosition(new THREE.Vector3()),ahead=knuckle.clone().sub(hand.getWorldPosition(new THREE.Vector3())).normalize();
      hb.position.copy(hand.worldToLocal(knuckle.addScaledVector(this.bowler.rig.palmNormal('r').normalize(),BALL_RADIUS+.010).addScaledVector(ahead,.026)));hand.add(hb);}
    this.scene.add(this.bowler.root);
    // Fit the bowler (size, hand offset) to the engine's release point; refitted when a delivery reports its release.
    this.calibrateBowler(2.1);
    this.bowler.root.position.set(.55,0,-12); // beside the stumps on the right-arm-over side (bowlerSideX), behind the crease
    // Keeper + nine outfielders (the engine places them; LOD meshes for the outfield).
    // Graphics V2: two umpires (MakeHuman, built on Colab: human_players.py 'umpire'): behind the stumps at the bowler's
    // end and at square leg. Optional asset: the game runs without it.
    const useUmpClip=new URLSearchParams(location.search).get('umpclip')!=='0';
    try{
      const ug=await loader.loadAsync(assetUrl('/assets/umpire.glb'));
      dressUmpire?.(ug.scene);
      shapeKit(ug.scene);mergeSkinned(ug.scene);takeIn(ug.scene);refit(ug.scene);straightLegs(ug.scene);carriage(ug.scene); // Graphics V3: one skinned mesh per umpire (was 8 parts: suit, hair, eyes, hat...)
      upgradeCharacterMaterials(ug.scene,this.characterMaterials);
      if (this.quality !== 'low') for (const m of this.characterMaterials.values()) {
        if (!(m instanceof THREE.MeshPhysicalMaterial)) continue;
        if (m.name === 'Umpire_Shirt' || m.name === 'Umpire_Trousers') {
          if (m.userData.crease !== 'modelled') addSurfaceDetail(m, 'cloth', .78, true);
          foldStill(m, m.name === 'Umpire_Shirt' ? 0 : 1);
        }
        if (m.name === 'Umpire_Skin') skinFinish(m, .35);
      }
      stripUnitScaleTracks(ug.animations);
      const umpClips:Array<readonly [UmpClipName,THREE.AnimationClip]>=useUmpClip
        ?UMP_CLIP_NAMES.map(name=>[name,ug.animations.find(c=>c.name===name)] as const).filter((x):x is readonly [UmpClipName,THREE.AnimationClip]=>!!x[1])
        :[];
      for(let i=0;i<2;i++){
        const u=spawn(ug);
        u.root.traverse(o=>{if(o instanceof THREE.Mesh){if(i===1)o.castShadow=false;(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{const mm=m as THREE.MeshStandardMaterial;if(mm.name==='Umpire_Trousers')mm.color.set('#1f232b');else if(mm.name==='Umpire_Shirt')mm.color.set('#cfe1f5');});}});
        if(i===0){
          this.coat=new UmpireCoat();
          this.scene.add(this.coat.mesh);
          this.raisedBall=this.ball.clone();
          this.raisedBall.visible=false;
          this.raisedBall.position.set(0,0,0);
          const finger=u.rig.b('middle_01_r');
          this.raisedBall.scale.setScalar(1/finger.getWorldScale(new THREE.Vector3()).x);
          finger.add(this.raisedBall);
        }
        this.bindUmpClips(u,umpClips);
        this.scene.add(u.root);this.umpires.push(u);
      }
    }catch(e){console.warn("umpire asset not loaded",e);}
    const useFieldClip=new URLSearchParams(location.search).get('fieldclip')!=='0';
    // High-end step 4: library locomotion and idle clips (?ual=0 keeps the hand-keyed ones).
    let ualClips:THREE.AnimationClip[]=[];
    if(useFieldClip&&new URLSearchParams(location.search).get('ual')!=='0'){
      try{
        const files=await Promise.all(['field_ual','match_moves'].map(async name=>{const r=await fetch(assetUrl(`/assets/anim/${name}.json`));return r.ok?(await r.json()).clips as Parameters<typeof THREE.AnimationClip.parse>[0][]:[];}));
        ualClips=files.flat().map(c=>THREE.AnimationClip.parse(c));
      }
      catch(e){console.warn('library clips not loaded',e);}
    }
    const fieldClips:Array<readonly [FieldClipName,THREE.AnimationClip]>=useFieldClip
      ?FIELD_CLIP_NAMES.map(name=>[name,fielderGltf.animations.find(c=>c.name===name)??ualClips.find(c=>c.name===name)] as const).filter((x):x is readonly [FieldClipName,THREE.AnimationClip]=>!!x[1])
      :[];
    for(const [name,clip] of fieldClips)this.moves.set(name,clip);
    if(fieldClips.length&&this.bowler)this.bindFieldClips(this.bowler,fieldClips);
    for (let i=0; i<10; i++) {
      const keeper = i === 0, f = spawn(keeper ? fielderGltf : outfield[i % 3]);
      if (!keeper) {
        personaliseFielder(f.root,i-1,this.quality!=='low');
        f.root.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow=false; });
      }
      fieldingTrim(f.root,i,this.characterMaterials);
      this.bindFieldClips(f,fieldClips);
      f.root.position.set(0,0,keeper ? 13.6 : -20-i);
      this.scene.add(f.root);
      this.fielders.push(f);
    }
    equipment.scene.traverse(o=>{if(o instanceof THREE.Mesh&&/^Equipment_(Stump|Bail)Wood$/.test((o.material as THREE.Material).name))printStumps(o.material as THREE.MeshStandardMaterial,/Bail/.test((o.material as THREE.Material).name));});
    for(const [end,z] of [['bowler',-WICKET_Z],['striker',WICKET_Z]] as const) {
      const e=equipment.scene.clone();['Bat','Helmet','Pads','Ball'].forEach(n=>e.getObjectByName(n)?.removeFromParent());e.position.z=z;this.scene.add(e);
      const stumps=e.getObjectByName('Stumps'), bails=e.getObjectByName('Bails');
      if(stumps instanceof THREE.Mesh)this.stumps[end]=splitWicketMesh(stumps,e,[-STUMP_SPACING,0,STUMP_SPACING].map(x=>new THREE.Vector3(x,WICKET_HEIGHT/2,0)));
      if(bails instanceof THREE.Mesh)this.bails[end]=splitWicketMesh(bails,e,[-BAIL_X,BAIL_X].map(x=>new THREE.Vector3(x,BAIL_Y,0)))
        .map(obj=>({obj,home:obj.position.clone(),homeQ:obj.quaternion.clone(),vel:new THREE.Vector3(),spin:new THREE.Vector3(),flying:false}));
    }
    this.paintKits();
    if(this.bowler){ // he alone plays without a cap
      const body=this.bowler.root.getObjectByName('CharacterMerged'),hair=body instanceof THREE.SkinnedMesh&&Array.isArray(body.material)?body.material.findIndex((m:THREE.Material)=>/_Hair$/.test(m.name)&&m.userData.crease==='modelled'):-1;
      if(hair>=0)this.hairFuzz=new HairFuzz(body as THREE.SkinnedMesh,hair);
    }
    for(const actor of [this.batter,this.nonStriker,this.bowler,...this.fielders,...this.umpires])actor?.root.traverse(o=>{if(o instanceof THREE.Mesh)for(const m of Array.isArray(o.material)?o.material:[o.material])if(m instanceof THREE.MeshStandardMaterial)underRoof(m,this.roof,1.9);});
    for(const actor of [this.batter,this.nonStriker,this.bowler,...this.fielders,...this.umpires])actor?.root.traverse(o=>{if(o instanceof THREE.SkinnedMesh&&o.name!=='ShadowProxy')for(const m of Array.isArray(o.material)?o.material:[o.material])if(m instanceof THREE.MeshStandardMaterial)shadeBody(m,o.skeleton.bones.length);});
    const bailMeshes=new Set<THREE.Object3D>(Object.values(this.bails).flat().map(b=>b.obj));
    this.scene.traverse(o=>{if(o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh) && !o.name.startsWith('stadium_batch') && o!==this.contactShadows.mesh){o.castShadow=o.name!=='Field'&&!NO_SHADOW_PROPS.test(o.name)&&!bailMeshes.has(o); /* Graphics V3 step 3: small props cast none */o.receiveShadow=true;}});
    for (const actor of [this.batter, this.nonStriker, this.bowler, ...this.fielders, ...this.umpires]) {
      if (actor) this.shadowActors.push(actor);
    }
    this.ball.castShadow=true;
    // Pass 9: the crowd streams in after the match is playable; it never blocks the lobby or the first ball.
    if(this.stumps.striker.length&&this.stumps.bowler.length){
      this.wicketLights={striker:new WicketLights(this.stumps.striker,this.bails.striker.map(b=>b.obj)),bowler:new WicketLights(this.stumps.bowler,this.bails.bowler.map(b=>b.obj))};
      for(const l of Object.values(this.wicketLights))this.scene.add(l.group);
    }
    this.scene.add(this.reviewScene.group);
    this.roundStands();
    // Player LODs (and the phone path) are part of the match, so their materials are what precompile() sees.
    this.lods = await installMatchLods(this.scene, this.shadowActors.map(a => a.root), ()=>this.quality==='low',()=>this.lightPath,()=>this.phoneDisplay,
      {roof:this.roof,paint:root=>[...this.kitPaint].find(([a])=>a.root===root)?.[1],night:this.night,dusk:this.time==='dusk',
        toSun:this.sun.position.clone().sub(this.sun.target.position),people:()=>!!this.people?.visible,look:view=>{if(!this.lightPath)this.roundMeshes.look(view);if(this.people?.visible)this.lookAtPeople?.(view);},
        shell:{toSun:this.sun.position.clone().sub(this.sun.target.position),night:this.night,dusk:this.time==='dusk',sun:this.time==='dusk'?.50:this.night?.62:1.05,sky:this.time==='dusk'?1.15:this.night?.5:.70,lamps:this.roofLights?.uniforms}});
    this.disposeLods = this.lods?.dispose;
    for (const actor of this.shadowActors) stillBones(actor.root); // everything they carry is in their hands by now
    if (this.disposed) { this.disposeLods?.(); return; }
    this.pendingCrowd=()=>this.loadCrowd(loader,stadium.scene);
  }
  extrasReady:Promise<void>;
  /** A rendered person on nearly every seat (two triangles each), for the settings that load the full-detail players. */
  private async loadPeople(textures:PlayerTextures){
    const bytes=async(path:string)=>{const r=await fetch(assetUrl(path));if(!r.ok)throw new Error(`${path}: ${r.status}`);return r.arrayBuffer();};
    const [map,seats,light]=await Promise.all([textures.loadAsync(assetUrl(CROWD_PICTURES)),bytes('/assets/stadium_seats.bin'),bytes(SEAT_LIGHT)]);
    if(light.byteLength*8!==seats.byteLength)throw new Error('seat light and seats differ');
    if(this.disposed){map.dispose();return;}
    const {mesh,clock,seats:count,look,dispose}=crowdOfPeople(map,new Float32Array(seats),new Uint8Array(light),this.night,.94,this.roofLights?.uniforms);
    this.people=mesh;this.crowdVat=clock;
    const flags=this.flags=crowdFlags(new Float32Array(seats),new Uint8Array(light),clock,this.night);this.scene.add(flags.mesh);
    if(this.night)this.scene.add((this.torches=phoneTorches(new Float32Array(seats),clock)).points);
    this.lookAtPeople=look;this.disposePeople=dispose;
    this.scene.add(mesh);
    if(import.meta.env.DEV)(window as unknown as {__crowdPlaced:number}).__crowdPlaced=count;
  }
  private people?:THREE.Mesh;
  private flags?:ReturnType<typeof crowdFlags>;
  private torches?:ReturnType<typeof phoneTorches>;
  /** Night only. */
  private roofLights?:RoofLights;
  /** The stadium's shadow on the field; by night there is no sun. */
  private roof?:RoofShade;
  private lookAtPeople?:(view:THREE.Frustum)=>void;
  private readonly roundMeshes=new RoundMeshes();
  /** Seats, steps and steelwork go all round the ground: from now on only the arc in view is drawn (render/ring.ts). */
  private roundStands(){
    if(this.lightPath)return;
    for(const o of this.scene.children)if(o instanceof THREE.Mesh&&/^stadium_batch(_seats)?$/.test(o.name)&&!/Grass|Pitch|Apron/.test((o.material as THREE.Material).name)&&(o.geometry.index??o.geometry.attributes.position).count>30000)this.roundMeshes.add(o.geometry);
  }
  private disposePeople?:()=>void;
  private async loadCrowd(loader:GLTFLoader,stadiumScene:THREE.Object3D){
    if(this.ktx){
      try{await this.loadPeople(this.ktx);return;}
      catch(e){console.warn('crowd pictures unavailable, using the standard crowd',e);}
    }
    // Spectators (Stage 8A): torso + head figures in varied clothing, seated on the stand tiers found by ray casts (one
    // ray per section and row; seats along the row share its height). Placed in a shuffled order so the tier's count
    // (Performance 1152 / Balanced 2880 / Ultra 5760) thins the crowd evenly instead of emptying whole stands.
    // Graphics V2: a seated MakeHuman spectator built on Colab (tools/colab/job_crowd.py, ~600 triangles, vertex colours:
    // skin / trousers / shoes, alpha 0 on the shirt + cap = tinted per spectator). Falls back to the torso + head figure.
    let geo:THREE.BufferGeometry,seatLift=.5,mat:THREE.MeshStandardMaterial;
    try{const g=await loader.loadAsync(assetUrl('/assets/crowd.glb'));let found:THREE.BufferGeometry|undefined;g.scene.traverse(o=>{if(!found&&o instanceof THREE.Mesh)found=floatGeometry(o.geometry);});if(!found)throw new Error('no mesh');geo=found;seatLift=.42;
      mat=new THREE.MeshStandardMaterial({roughness:.85,vertexColors:true});
      mat.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <color_vertex>',['#if defined( USE_COLOR_ALPHA )','vColor = vec4( color.rgb, 1.0 );','#ifdef USE_INSTANCING_COLOR','vColor.rgb = mix( instanceColor.rgb, color.rgb, color.a );','#endif','#else','#include <color_vertex>','#endif'].join(String.fromCharCode(10)));};
    }catch{const torso=new THREE.CylinderGeometry(.16,.21,.56,6),head=new THREE.SphereGeometry(.105,6,4);head.translate(0,.4,0);
      geo=mergeGeometries([torso.toNonIndexed(),head.toNonIndexed()])!;torso.dispose();head.dispose();mat=new THREE.MeshStandardMaterial({roughness:.9});}
    // Graphics V3: spectators sit on the stadium's real seats (tools/cricket/stadium.py writes stadium_seats.bin:
    // float32 x, y, z, yaw per seat pan). Ultra fills ~80 % of the bowl; the grid + ray-cast layout below is the fallback.
    let seatData:Float32Array|null=null;
    try{const r=await fetch(assetUrl('/assets/stadium_seats.bin'));if(r.ok){const buf=await r.arrayBuffer();if(buf.byteLength>=16*100&&buf.byteLength%16===0)seatData=new Float32Array(buf);}}catch{/* fallback grid */}
    const SECTIONS=48,ROWS=10,SEATS=12,MAX=seatData?seatData.length/4:SECTIONS*ROWS*SEATS;
    const crowd=new THREE.InstancedMesh(geo,mat,MAX);const dummy=new THREE.Object3D();
    // Graphics V3 step 7: idle / cheer from the Blender-baked VAT (when the asset carries it), per-instance offsets.
    {const vat=geo.getAttribute('uv')&&mat instanceof THREE.MeshStandardMaterial&&mat.vertexColors?await loadCrowdVat():null;
     const channel=vat?vatIndexChannel(geo,vat.meta.vertices):null;if(vat&&channel&&!this.disposed){if(channel==='uv1')geo.setAttribute('uv',geo.getAttribute('uv1')); /* the shader reads uv */const {anim,look}=crowdInstanceAttributes(MAX);geo.setAttribute('crowdAnim',anim);geo.setAttribute('crowdLook',look);this.crowdVat=applyCrowdVat(mat as THREE.MeshStandardMaterial,vat);this.crowdVatTexture=vat.texture;}}
    const crowdColors=['#1f4f9a','#2a63b8','#e06a1c','#f0f0ea','#d9d4c7','#1b1f27','#b8302a','#e8c13a','#5d6670','#2f7a4a','#8a5a3c','#c8d6e8'].map(c=>new THREE.Color(c));
    const stands:THREE.Object3D[]=[stadiumScene];
    this.scene.updateMatrixWorld(true);
    const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0),from=new THREE.Vector3();
    let seed=1234567;const rnd=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return ((seed>>>0)%100000)/100000;};
    const order=Array.from({length:MAX},(_,i)=>i);for(let i=MAX-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    let placed=0;
    if(seatData){
      for(let i=0;i<MAX;i++){
        const idx=order[i],x=seatData[i*4],y=seatData[i*4+1],z=seatData[i*4+2],yaw=seatData[i*4+3];
        dummy.position.set(x,y+CROWD_SEAT_OFFSET,z);dummy.rotation.set(0,yaw+(rnd()-.5)*.35,0);
        const sc=.92+rnd()*.16;dummy.scale.set(sc,sc,sc);dummy.updateMatrix();
        // Neighbouring bays favour one side, with a mix of neutral spectators.
        const bay = Math.floor((Math.atan2(x,z)+Math.PI)*12/Math.PI);
        const ticket = rnd();
        const colour = ticket < .36 ? (bay%3===0 ? 2 : bay%3===1 ? 0 : 3)
          : Math.floor((ticket-.36)/.64*crowdColors.length);
        crowd.setMatrixAt(idx,dummy.matrix);
        crowd.setColorAt(idx,crowdColors[colour]);
        placed++;
      }
    }else for(let section=0;section<SECTIONS;section++)for(let row=0;row<ROWS;row++){
      const k=1.12+row*0.034,a0=section*Math.PI/24;
      ray.set(from.set(Math.sin(a0)*64*k,60,Math.cos(a0)*70*k),down);ray.far=60;
      const hit=ray.intersectObjects(stands,true).find(h=>!h.object.name.includes('Canopy')&&!h.object.name.includes('Floodlight')&&h.point.y>1.5&&h.point.y<26&&Math.hypot(h.point.x/64,h.point.z/70)>1.05);
      for(let seat=0;seat<SEATS;seat++){
        const idx=order[(section*ROWS+row)*SEATS+seat],a=a0+(seat-(SEATS-1)/2)*.0105+(rnd()-.5)*.003;
        const empty=!hit||rnd()<.12;
        dummy.position.set(Math.sin(a)*64*k,empty?-60:hit!.point.y+seatLift+rnd()*.06,Math.cos(a)*70*k);
        dummy.rotation.set(0,a+Math.PI+(rnd()-.5)*.5,0);const sc=empty?0:.9+rnd()*.2;dummy.scale.set(sc,sc,sc);dummy.updateMatrix();
        crowd.setMatrixAt(idx,dummy.matrix);crowd.setColorAt(idx,crowdColors[Math.floor(rnd()*crowdColors.length)]);if(!empty)placed++;
      }
    }
    if (this.disposed) return;
    this.lods?.setCrowd(crowd);
    crowd.frustumCulled=false;crowd.visible=!this.budget||this.tierCrowd;this.crowd=crowd;crowd.name||='Crowd';this.scene.add(crowd);
    // Real seats (Graphics V3 step 4): 22.6k seats x 186 triangles; ultra fills 36 % (shuffled order: an even spread
    // through the bowl), balanced 3500. At 80 % ultra measured 124 ms vs 72 ms per frame on the Intel UHD.
    this.onQuality=q=>{crowd.count=crowd.userData.fullCount=crowd.userData.seatCount=seatData?(q==='ultra'?Math.round(MAX*.36):q==='low'?Math.min(MAX,750):Math.min(MAX,3500)):(q==='ultra'?MAX:q==='low'?900:2400);};this.onQuality(this.quality);
    if(import.meta.env.DEV)(window as unknown as {__crowdPlaced:number}).__crowdPlaced=placed;
  }
  private readonly coarse=matchMedia('(pointer: coarse)').matches;
  private get cameraFieldBudget(){
    return this.budget && !this.phoneDisplay && !this.replaying && !this.debug && !this.renderer.shadowMap.enabled;
  }
  get phoneDisplay(){return this.coarse&&!this.debug;}
  /** The Performance setting's own way of drawing, made for phones: the stands in one piece with their baked light, each
   * player in one call, no shadow map, nothing posed that the camera cannot see. A computer on Performance used to draw
   * plainer players, flat turf and almost empty stands, and paid for more than twice the triangles. */
  get lightPath(){return !this.debug&&this.quality==='low';}
  get phonePerformance(){return this.coarse&&this.lightPath;}
  private readonly distantActors = new Set<Actor>();
  private readonly phoneFrustum=new THREE.Frustum();
  private readonly phoneVP=new THREE.Matrix4();
  private readonly playerBounds=new THREE.Sphere(new THREE.Vector3(),2.9);
  private stanceHand='';
  private runnerHand='';
  private phoneFrame=0;
  private phonePressure=0;
  private leanPhone=false;
  private shadowElapsed=0;
  backdropVersion = 0;
  private quality='balanced';private budget=false;private cameraActive=false;private sun!:THREE.DirectionalLight;
  /** Graphics tier: 'low' (Performance), 'balanced', 'high' (textured phone), 'ultra'. Ultra: 1.5x pixel ratio cap, 2048 shadows, denser
   * crowd and sharper ground textures. Camera play still steps down through the adaptive tiers (setRenderTier). */
  /** Loaded without the single seats, which Performance never draws (tools/slim_stadium.mjs). */
  private slim = false;
  /** Better graphics, chosen later, draw them after all: fetched then. */
  private async loadSeats() {
    if (!this.slim) return;
    this.slim = false;
    try {
      const file = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(assetUrl(PHONE_SEATS));
      if (this.disposed) return;
      file.scene.updateMatrixWorld(true);
      file.scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
        const seats = new THREE.Mesh(floatGeometry(o.geometry).applyMatrix4(o.matrixWorld), o.material);
        seatPlastic(o.material); o.material.vertexColors = !!seats.geometry.getAttribute('color');
        seats.name = SEAT_BATCH; seats.matrixAutoUpdate = false; seats.receiveShadow = true; seats.visible = !this.lightPath;
        this.scene.add(seats); o.geometry.dispose();
      });
      this.roundStands();
      this.backdropVersion++;
    } catch (e) { this.slim = true; console.warn('seats unavailable', e); }
  }
  setQuality(quality:string) {
    if (quality !== 'low') void this.ready?.then(async () => { if (this.quality === 'low') return; await this.loadSeats(); if (!this.groundLight) this.photographGround(); });
    const tierChanged=quality!==this.quality;this.quality=quality;
    this.ballVisibility.setAntialias(stadiumMSAA(quality, this.budget && !this.tierCrowd, this.renderKnobs.aa));
    const postTier = postTierFor(quality, this.budget || this.cameraActive);
    this.ballVisibility.setPostTier(postTier);
    // With the lit air the plain haze is left out; its shader stays the same.
    const haze=STADIUM_FOG[this.time];if(this.fog){this.fog.near=postTier==='off'?haze.near:5000;this.fog.far=postTier==='off'?haze.far:9000;}

    this.renderer.shadowMap.enabled=quality!=='low'&&!(this.budget&&!this.renderKnobs.shadow);
    const ultra=quality==='ultra'&&!this.budget,size=ultra?2048:1024;
    if(this.sun&&(this.sun.shadow.mapSize.x!==size||(!this.renderer.shadowMap.enabled&&this.sun.shadow.map))){this.sun.shadow.mapSize.set(size,size);this.sun.shadow.map?.dispose();this.sun.shadow.map=null;}
    if(this.crowd)this.crowd.visible=!this.budget||this.tierCrowd;
    for (const sprite of this.glowSprites) sprite.visible = !this.cameraActive;
    this.applyGroundFiltering();
    this.updateTurfDetail();
    setCharacterSheen(this.characterMaterials.values(),quality!=='low');
    this.roundStands();
    if(tierChanged)this.onQuality?.(quality);
    this.resize();
  }
  /** Tier-dependent scene detail (ground anisotropy, crowd density), set by the scene builders. */
  private onQuality?:(q:string)=>void;
  /** Ground colour / normal maps: anisotropic filtering by tier (sharp mowing stripes at grazing broadcast angles). */
  private groundMaps:THREE.Texture[]=[];
  private applyGroundFiltering(){const a=this.quality==='ultra'?Infinity /* Graphics V3 step 5: GPU maximum */:this.quality==='low'?2:8 /* bug pass: was 1 / 4 (soft turf at the low follow cameras' grazing angles) */,cap=this.renderer.capabilities.getMaxAnisotropy();for(const t of this.groundMaps){const v=Math.min(a,cap);if(t.anisotropy!==v){t.anisotropy=v;t.needsUpdate=true;}}}
  /** Camera batting shares the GPU with pose detection: render at reduced resolution while it is on. */
  setCameraBudget(on: boolean, cameraActive = on) {
    if (on === this.budget && cameraActive === this.cameraActive) return;
    this.budget = on;
    this.cameraActive = cameraActive;
    this.setQuality(this.quality);
  }
  /** Hardware-adaptive camera-play render tier (adaptive.ts): render scale, shadows and spectators. */
  /** Graphics V3 step 10: dynamic render scale (0.6-1, adaptive.ts FrameScaler), on top of the tier's pixel ratio. */
  private dynamicScale=1;
  setDynamicScale(scale:number){const v=Math.min(1,Math.max(.5,scale));if(v===this.dynamicScale)return;this.dynamicScale=v;this.resize();}
  /** Resizing clears the canvas. Done after a frame was drawn it showed one blank frame (a black flicker), so a window
   * resize waits for the next draw and happens right before it (main.tsx does the same with the dynamic scale). */
  private resizePending=false;
  private resizeSoon(){this.resizePending=true;this.backdropVersion++;}
  get renderScale(){return this.dynamicScale;}
  setRenderTier(t:{scale:number;shadows:boolean;crowd:boolean}){this.renderKnobs={...this.renderKnobs,scale:t.scale,shadow:t.shadows};this.tierCrowd=t.crowd;this.setQuality(this.quality);}
  private disposeLods?: () => void;
  private lods?: Awaited<ReturnType<typeof installMatchLods>>;
  private crowd?:THREE.InstancedMesh;
  /** Graphics V3 step 7: crowd VAT uniforms (clock, reaction) and the shared reaction to boundaries and wickets. */
  private crowdVat?:{crowdTime:{value:number};crowdReaction:{value:number}};
  private crowdVatTexture?:THREE.DataTexture;
  private readonly crowdReaction=new CrowdReaction();
  private readonly ballStreak=new BallStreak(BALL_RADIUS);
  private readonly bounceMark=new BounceMark();
  private readonly bounceDetector=new BounceDetector();
  private effects!:Effects;
  private wicketLights?:Record<'striker'|'bowler',WicketLights>;
  /** What of this ball has been shown: how many of its events, and whether the end of the match has been celebrated. */
  private shownEvents=0;
  private celebrated=false;
  /** Dust, grass, lights, flames and fireworks, from what the match says has happened. */
  private showEvents(s:GameSnapshot){
    const events=s.events??[],fx=this.effects;
    if(events.length<this.shownEvents||s.phase==='ready')this.shownEvents=s.phase==='ready'?events.length:0;
    // A replay or a view that begins in the middle of a ball does not fire everything at once.
    const late=events.length-this.shownEvents>6;
    for(const e of late?[]:events.slice(this.shownEvents)){
      const v=this.ballVel,x=e.x??0,z=e.z??0;
      if(e.type==='release'&&this.bowler)pitchDust(fx,this.bowler.root.position.x,this.bowler.root.position.z+.35,.25,0,.5);
      else if(e.type==='bounce'){if(Math.abs(x)<1.7&&Math.abs(z)<11.2)pitchDust(fx,x,z,Math.min(1,Math.hypot(v.x,v.z)/34),v.x*.05,v.z*.05);else turfFlecks(fx,x,z,.35,v.x*.06,v.z*.06);}
      else if(e.type==='dive'){const f=s.fielders?.find(f=>f.id===e.fielder);if(f)turfFlecks(fx,f.x,f.z,1,f.vx*.3,f.vz*.3);}
      else if(e.type==='wicket-broken'&&e.end){splinters(fx,e.end==='striker'?WICKET_Z:-WICKET_Z,e.end==='striker'?1:-1);this.wicketLights?.[e.end].flash();}
      else if(e.type==='boundary'&&e.value===6)flames(fx,Array.from({length:14},(_,i)=>{const a=(i+.5)/14*Math.PI*2;return [Math.cos(a)*(BOUNDARY.rx+4.2),Math.sin(a)*(BOUNDARY.rz+4.2)] as const;}));
    }
    this.shownEvents=events.length;
    if(s.phase!=='complete')this.celebrated=false;
    else if(!this.celebrated){this.celebrated=true;fireworks(fx);}
  }
  /** Make the crowd cheer (0..1); used by boundaries / wickets and by tools (gfxshot). */
  cheerCrowd(strength=1){this.crowdReaction.trigger(strength);}
  /** Every player's own paint: team colours, name and number (render/teamKit.ts). */
  private readonly kitPaint=new Map<Actor,KitPaint>();
  private kitMarks?:THREE.Texture;
  private sightScreen?:THREE.MeshStandardMaterial;
  /** Give each player of the full-detail squad a shirt of their own. The copies share maps and shader. */
  private readonly cloths=new Map<Actor,ClothMotion>();
  private hairFuzz?:HairFuzz;
  private clothTime=0;
  /** Shirts and trousers trail, swing and ripple (render/clothMotion.ts) on every player near enough to be drawn with them. */
  private moveCloth(time:number,dt:number){
    const far=this.lightPath?12:this.phoneDisplay?16:30,passed=this.replaying?THREE.MathUtils.clamp(time-this.clothTime,0,dt):dt;
    this.clothTime=time;
    for(const [{root},cloth] of this.cloths){
      const reach=root.visible?THREE.MathUtils.clamp((far-root.position.distanceTo(this.camera.position))/(far*.2),0,1):0;
      if(reach>0)root.updateMatrixWorld();
      cloth.step(passed,reach);
    }
  }
  private paintKits(){
    const actors=[this.batter,this.nonStriker,this.bowler,...this.fielders];
    actors.forEach((actor,i)=>{
      const mesh=actor?.root.getObjectByName('CharacterMerged');
      if(!actor||!(mesh instanceof THREE.Mesh)||!Array.isArray(mesh.material)||!mesh.material.some(m=>/_Collar$/.test(m.name)))return;
      const paint=new KitPaint(this.kitMarks??=marksTexture(),i<2?i:0),own=new Map<THREE.Material,THREE.Material>();
      mesh.material=mesh.material.map((m:THREE.Material)=>{
        const part=kitPart(m.name);
        if(!part||!(m instanceof THREE.MeshStandardMaterial))return m;
        let copy=own.get(m);
        if(!copy){copy=m.clone();copy.userData.painted=true;paintKit(copy as THREE.MeshStandardMaterial,paint,part,mesh instanceof THREE.SkinnedMesh?mesh.skeleton.bones.length:0);own.set(m,copy);this.characterMaterials.set(copy,copy);}
        return copy;
      });
      this.kitPaint.set(actor,paint);
      if(mesh instanceof THREE.SkinnedMesh)this.cloths.set(actor,new ClothMotion(mesh,mesh.material.some((m:THREE.Material)=>/_Pads$/.test(m.name))));
    });
    this.numberField(0);this.dressedAs=undefined;this.atCrease='';
  }
  private fieldingSide:TeamSide='away';
  private atCrease='';
  /** The two batters wear the shirts of whoever is in: they change with a wicket, and swap with an odd run. */
  private numberBatters(pair:readonly [number,number]|undefined){
    const key=pair?`${pair[0]}/${pair[1]}/${this.fieldingSide}`:'';
    if(!pair||key===this.atCrease)return;
    this.atCrease=key;const team=this.fieldingSide==='away'?HOME:AWAY;
    [this.batter,this.nonStriker].forEach((actor,i)=>{if(actor)this.kitPaint.get(actor)?.number(batterSlot(team,pair[i]));});
  }
  /** The bowler wears the shirt of whoever bowls; the other ten share the rest of the side's numbers (keeper first). */
  private numberField(bowler:number){
    if(this.bowler)this.kitPaint.get(this.bowler)?.number(bowler);
    const rest=[5,6,7,8,9,10,0,1,2,3,4].filter(n=>n!==bowler);
    this.fielders.forEach((f,i)=>this.kitPaint.get(f)?.number(rest[i]));
  }
  /** Players step 2: whites or team colours. `fielding` is the side in the field; the batters are the other one. */
  /** The band on the batters' gloves. */
  private readonly hideSide={value:new THREE.Color('#24365c')};
  setKit(kind:KitKind,fielding:TeamSide='away'){
    this.backdropVersion++;
    printedStumps.value=kind==='coloured'?1:0;
    const leather=this.ball.material as THREE.MeshStandardMaterial;
    // Graphics V2: deep cherry red ball (darker than the pitch in brightness); the aid follows the ball colour.
    // A white ball is played against black screens, a red one against white.
    if(this.sightScreen){const m=this.sightScreen,dark=kind!=='whites';m.color.set(dark?'#272c33':'#e9e7df');m.emissive.set(dark?'#000000':'#e9e7df');this.lods?.screens(m.color);}
    leather.color.set(kind==='whites'?'#9a1418':'#fffaf0');
    leather.emissive.set(kind==='whites'?'#6e0d10':'#635f57');
    this.ballVisibility.setBallColour(kind!=='whites');
    this.ballStreak.setColour(kind!=='whites');
    const wear=(a:Actor|undefined,side:TeamSide)=>{if(!a)return;setKit(a.root,kind,side);this.kitPaint.get(a)?.wear(side,kind==='coloured');};
    this.hideSide.value.set(kind==='coloured'?TEAM_COLOURS[fielding==='away'?'home':'away'].main:'#24365c');
    this.fieldingSide=fielding;this.dressedAs=undefined;this.atCrease='';
    for(const a of [this.batter,this.nonStriker])wear(a,fielding==='away'?'home':'away');
    for(const a of [this.bowler,...this.fielders])wear(a,fielding);
    for(const u of this.umpires)setKit(u.root,kind,'umpire');
    if(this.coat)this.coat.mesh.visible=kind==='whites'; // over the pale shirt of a red-ball match
  }
  private tierCrowd=true;
  private bigScreen?:BigScreen;private ribbon?:Ribbon;private wall?:LedWall;
  setBallVisibility(mode: BallVisibilityMode) {
    if (mode === this.ballVisibilityMode) return;
    const needsResize = mode === 'natural' || this.ballVisibilityMode === 'natural';
    this.ballVisibilityMode = mode;
    if (needsResize) this.resize();
  }
  private updateShadowCamera(state: CamState) {
    const camera = this.sun.shadow.camera;
    const { halfSpan: span, centerZ } = shadowFrame(state);
    if (camera.right === span && this.sun.target.position.z === centerZ) return;
    camera.left = camera.bottom = -span;
    camera.right = camera.top = span;
    camera.updateProjectionMatrix();
    // Move the light and its target together: the shadow box shifts, the sun's direction (and the baked lightmap's sun)
    // stays the same.
    this.sun.position.z += centerZ - this.sun.target.position.z;
    this.sun.target.position.set(0, 0, centerZ);
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.needsUpdate = true;
  }

  private turf?: THREE.MeshStandardMaterial;
  private turfVariation?: THREE.DataTexture;
  private turfScan?: THREE.Texture;
  private batArt?: THREE.Texture;
  private turfDetailKey = '';
  private grassCards?: GrassCards;
  private nearGrass?: NearGrass;
  /** Standing blades in front of the camera: always on a computer and on the higher phone settings; on Performance in
   * close-ups only, where they are large and little else is drawn. Not in camera play, whose time belongs to the tracking. */
  private growGrass(lobby: boolean, prepare = false) {
    if (this.cameraActive && !this.nearGrass) return;
    const turf = this.scene.children.find((o): o is THREE.Mesh<THREE.BufferGeometry, THREE.Material> => o instanceof THREE.Mesh && /^(Stadium_Grass|PhoneTurf)$/.test((o.material as THREE.Material).name));
    const on = !this.cameraActive && !this.leanPhone && (this.quality !== 'low' || (!lobby && this.director.closeUp > 0));
    if ((on || prepare) && !this.nearGrass && turf) this.scene.add((this.nearGrass = new NearGrass(turf, this.quality === 'low' || this.budget ? 9000 : 22000)).mesh);
    if (prepare) { this.nearGrass?.dress(); return; } // its shader is built with the others while the menu is up
    this.nearGrass?.aim(this.camera, this.renderer.domElement.height, on);
  }

  /** Turf detail by tier (Graphics V3 step 5): low none; balanced blade colour + variation / roughness map; ultra adds
   * the detail normal and the grass cards at the rope. Camera play keeps the base turf (GPU shared with tracking). */
  private updateTurfDetail() {
    const ultra = this.quality === 'ultra' && !this.budget && !this.cameraActive;
    // Rope grass tufts: off by default (Sai: they read as dark speckles; ultra's ambient occlusion darkens the thin
    // blades against the turf). ?grass=1 shows them.
    const grassOn = ultra && new URLSearchParams(location.search).get('grass') === '1';
    if (grassOn && !this.grassCards && this.turf) {
      this.grassCards = new GrassCards({ rx: BOUNDARY.rx, rz: BOUNDARY.rz });
      this.scene.add(this.grassCards.group);
    }
    if (this.grassCards) this.grassCards.group.visible = grassOn;
    if (!this.turf?.normalMap) return;
    const enabled = this.quality !== 'low' && !this.cameraActive;
    const key = enabled ? (ultra ? 'ultra' : 'balanced') : 'off';
    if (key === this.turfDetailKey) return;
    this.turfDetailKey = key;
    if (!this.turfVariation) this.turfVariation = turfVariationTexture();
    setMowingDetail(this.turf, enabled ? { detail: this.turf.normalMap, variation: this.turfVariation, detailNormal: ultra, scan: this.turfScan } : { scan: this.turfScan, variation: this.turfVariation });
    againUnderRoof(this.turf, this.roof);
  }

  private async addSky() {
    let hdr: THREE.DataTexture | undefined;
    try {
      hdr = await new HDRLoader().loadAsync(assetUrl(`/assets/env/stadium_${this.time}.hdr`));
    } catch {
      // The procedural sky also supports installations made before the HDR assets were built.
    }
    if (this.disposed) { hdr?.dispose(); return; }
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environmentIntensity = AMBIENT[this.time].environment;
    try {
      if (hdr) {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        this.environment = pm.fromEquirectangular(hdr);
        this.skyTexture = hdr;
        this.scene.background = hdr;
        // Graphics V3 step 9: turn the sky (backdrop and image-based light) so its brightest part sits at the key light's
        // azimuth (the shadow-casting sun by day; the floodlight key at night); dark sky behind the floodlights at night.
        const peak = skyPeakAzimuth(hdr.image.data as ArrayLike<number>, hdr.image.width, hdr.image.height, hdr.image.data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : undefined);
        if (peak !== null) {
          const key = this.sun.position.clone().sub(this.sun.target.position), yaw = skyYawToKey(peak, this.time === 'dusk' ? Math.atan2(SUNSET[1], SUNSET[0]) : Math.atan2(key.z, key.x));
          this.scene.backgroundRotation.set(0, yaw, 0); this.scene.environmentRotation.set(0, yaw, 0);
        }
        this.scene.backgroundIntensity = SKY_BACKGROUND[this.time];
        // RGBE rows run north to south. Average the +4° band used for the job's horizon normalization.
        const { data, width, height } = hdr.image;
        if (data instanceof Uint16Array) {
          const horizon = this.scene.fog!.color.setRGB(0, 0, 0);
          const row = Math.floor(height * (0.5 - (this.time === 'dusk' ? 19 : 4) / 180)); // the evening's horizon lies higher (tools/dusk_sky.mjs)
          for (let x = 0; x < width; x++) {
            const offset = 4 * (row * width + x);
            horizon.r += THREE.DataUtils.fromHalfFloat(data[offset]);
            horizon.g += THREE.DataUtils.fromHalfFloat(data[offset + 1]);
            horizon.b += THREE.DataUtils.fromHalfFloat(data[offset + 2]);
          }
          horizon.multiplyScalar(1 / width);
        }
      } else {
        this.environment = this.addFallbackSky(pm);
      }
      this.scene.environment = this.environment.texture;
    } finally {
      pm.dispose();
    }
  }

  private addFallbackSky(pm: THREE.PMREMGenerator) {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        horizon: { value: this.scene.fog!.color },
        zenith: { value: new THREE.Color(this.time === 'dusk' ? '#5b6296' : this.night ? '#223455' : '#477fc0') },
      },
      vertexShader: `varying vec3 direction;
        void main(){
          direction = position;
          vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
          gl_Position = clip.xyww;
        }`,
      fragmentShader: `uniform vec3 horizon, zenith; varying vec3 direction;
        void main(){
          float up = normalize(direction).y;
          gl_FragColor = vec4(mix(horizon, zenith, smoothstep(0., .85, up)), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const geometry = new THREE.SphereGeometry(10, 32, 16);
    const sky = new THREE.Mesh(geometry, material);
    const envScene = new THREE.Scene();
    const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: '#808080' }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -1;
    envScene.add(sky, ground);
    const environment = pm.fromScene(envScene, .02);
    ground.geometry.dispose(); ground.material.dispose();
    sky.removeFromParent();
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.scene.add(sky);
    return environment;
  }
  private addGrille(a:Actor){
    const head=a.rig.b('Head'),inv=a.rig.restRootQuat('Head').clone().invert();
    const ws=new THREE.Vector3();head.getWorldScale(ws);const g=new THREE.Group();g.name='HelmetGrille';g.quaternion.copy(inv);g.scale.setScalar(1/Math.max(ws.x,1e-4));
    const mat=new THREE.MeshStandardMaterial({color:'#9aa3ad',metalness:.8,roughness:.35});
    for(let i=0;i<4;i++){const bar=new THREE.Mesh(new THREE.BoxGeometry(.2,.008,.008),mat);bar.position.set(0,.04+i*.035,.125);g.add(bar);}
    for(const x of[-.09,0,.09]){const bar=new THREE.Mesh(new THREE.BoxGeometry(.008,.11,.008),mat);bar.position.set(x,.075,.125);g.add(bar);}
    head.add(g);
  }
  /**
   * Fit the bowler to the engine's release point: pose the release frame, size the bowler so the ball in the hand is at
   * the engine's release height (a taller pace bowler releases higher; bounded to plausible builds), and store the
   * hand's horizontal offset from the root so the run-up places the hand exactly on the release spot. Render only.
   */
  private calibrateBowler(releaseY:number, style: BowlerStyle = 'pace'){
    const b=this.bowler,hb=this.handBall;if(!b||!hb)return;
    const root=b.root,pos=root.position.clone(),rot=root.rotation.clone(),p=new THREE.Vector3();
    const measure=(scale:number)=>{root.position.set(0,0,0);root.rotation.set(0,0,0);root.scale.setScalar(scale);root.updateMatrixWorld(true);this.poseBowlerAt(BOWL_CLIP_RELEASE, style);root.updateMatrixWorld(true);return hb.getWorldPosition(p);};
    const h1=measure(1).y,scale=THREE.MathUtils.clamp(releaseY/Math.max(.5,h1),.95,1.12);
    measure(scale);this.bowlerOffset.set(p.x,0,p.z);this.releaseFit={target:releaseY,hand:p.y,scale};
    this.releaseStyle = style;
    b.rig.b('foot_l').getWorldPosition(this.plantOffset);
    this.plantOffset.z = p.z + RELEASE_BEHIND_FOOT;
    b.rig.b('pelvis').getWorldPosition(this.releaseHips);
    hb.scale.setScalar(this.handBallScale/scale);
    root.position.copy(pos);root.rotation.copy(rot);root.updateMatrixWorld(true);
  }
  private lockBowlerDelivery(actor: Actor, t: number, style: BowlerStyle, releaseX: number, releaseZ: number, held?: number) {
    const front = bowlingPlantTime(style);
    const back = (style === 'pace' ? bowlingTiming.fastBfc : bowlingTiming.spinBfc) / bowlingTiming.fps;
    const [lead, rear] = actor.legs;
    rear.lock.update(this.lastDt, rear.groundAnkle * actor.root.scale.y, true, t >= back && t < front);
    // Keep the front ankle on the engine's crease-relative landing point through release.
    const weight = held ?? THREE.MathUtils.smoothstep(t, front - 0.08, front)
      * (1 - THREE.MathUtils.smoothstep(t, BOWL_CLIP_RELEASE, BOWL_CLIP_RELEASE + 0.1));
    lead.lock.reset();
    lead.lock.pin(this.tmpA.set(releaseX, 0, releaseZ).add(this.plantOffset), weight);
  }

  /** How far the bowler is drawn from where the match has him. It sends him on his way as the ball leaves the hand; he has a step to finish first. */
  private readonly lag={x:0,z:0,left:0};
  private runMix?:PoseMix;
  /**
   * The match's bowler as he is drawn after the release: running it off (render/runOff.ts), and from the moment he is wanted for something
   * making up what he is behind.
   */
  private bowlerDrawn(a:FielderView,s:GameSnapshot,style:BowlerStyle,relX:number,relZ:number):{view:FielderView;run?:ReturnType<typeof runOff>}{
    const since=s.time-(s.releaseTime??RELEASE_TIME),stops=runOffSeconds(style==='pace'),lag=this.lag;
    if((s.phase==='bowling'||s.phase==='flight')&&since>0&&since<stops&&(a.state==='follow-through'||a.state==='ready')&&!this.party.has(a.id)){
      const run=runOff({x:relX+this.releaseHips.x,z:relZ+this.releaseHips.z},{x:a.targetX,z:a.targetZ},since,stops);
      lag.x=run.x-a.x;lag.z=run.z-a.z;lag.left=this.idleClock;
      return {run,view:{...a,x:run.x,z:run.z,vx:run.vx,vz:run.vz,facing:run.yaw}};
    }
    const u=(this.idleClock-lag.left)/.42;
    if(u>=1||u<0)return {view:a};
    const k=1-u*u*(3-2*u),fall=-6*u*(1-u)/.42;
    return {view:{...a,x:a.x+lag.x*k,z:a.z+lag.z*k,vx:a.vx+lag.x*fall,vz:a.vz+lag.z*fall}};
  }

  setLiveBat(bat:{grip:{x:number;y:number;z:number};tip:{x:number;y:number;z:number}}|null){this.liveBat=bat;}
  setLiveBody(body:WorldBody|null){this.liveBody=body;if(!body)this.cameraBody.reset();}
  /** Bowler walk-back progress from main.tsx (k in 0..1; a new id restarts the walk from the current position). */
  setBowlerWalk(id:number,k:number){this.walkCmd.id=id;this.walkCmd.k=Math.max(0,Math.min(1,k));}
  /** Motion Lab: show the engine's bat collider (the exact physics shape) and the ball collider. */
  setColliderDebug(on:boolean){if(on&&!this.diag){this.diag=new PhysicsDiagnostics();this.scene.add(this.diag.group);}if(this.diag)this.diag.group.visible=on||new URLSearchParams(location.search).get('physdiag')==='1';}
  /** Pitch indicator visibility (visual aid only). */
  setPitchMarker(on:boolean,style:'subtle'|'bright'='bright'){this.pitchMarkerOn=on;this.pitchMarkerStyle=style;}
  private updatePitchRing(s:GameSnapshot){
    if(!this.pitchRing){
      // Flat ring + soft fill, drawn just above the turf, never casting shadows or hiding the ball (ball radius 3.6 cm).
      const g=new THREE.Group();
      const ring=new THREE.Mesh(new THREE.RingGeometry(.185,.225,48),new THREE.MeshBasicMaterial({color:'#f6f1e4',transparent:true,opacity:.9,depthWrite:false}));
      const fill=new THREE.Mesh(new THREE.CircleGeometry(.185,32),new THREE.MeshBasicMaterial({color:'#f6f1e4',transparent:true,opacity:.13,depthWrite:false}));
      ring.name='PitchMarkerRing';fill.name='PitchMarkerFill';ring.castShadow=fill.castShadow=false;
      this.pitchRing=ring;this.pitchMarker=g;g.name='PitchMarker';g.add(ring,fill);g.rotation.x=-Math.PI/2;ring.renderOrder=2;fill.renderOrder=2;
      this.scene.add(g);
    }
    const g=this.pitchMarker!,m=s.pitchMarker;
    g.visible=this.pitchMarkerOn&&!!m&&!this.replaying&&!this.debug;
    if(!g.visible||!m)return;
    g.position.set(m.x,.032,m.z); // above the pitch strip and crease paint (y .025)
    const bright=this.pitchMarkerStyle==='bright';
    (this.pitchRing.material as THREE.MeshBasicMaterial).opacity=bright?.92:.5;
    g.scale.setScalar(bright?1.15:.85);
  }
  setHandedness(hand:'left'|'right'){this.backdropVersion++;this.hand=hand;if(this.batter)this.batter.root.position.x=hand==='left'?.65:-.65;}
  /** Field inspection: bearing in degrees (0 toward the bowler, +90 off side) or null to return to the batting view. */
  setInspect(bearing:number|null){this.director.inspectBearing=bearing;}
  private resize() {
    this.resizePending = false;
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height) return;
    // Preserve desktop density and keep the touch playfield within its CSS pixel budget.
    // Low stays at 1 device px per CSS px: 1.25 was tried (Dec 2026) and cost ~5 % fps at 4x on Low (worst second 15-27
    // vs 20-29), so per the plan's rule it was kept at 1.
    // High-end step 1: a phone on Balanced (only phones Auto measured fast) renders 1.75 device px per CSS px, Ultra 2;
    // at 1.25 its 3x screen magnified the frame 2.4x and read soft. The dynamic scale still lowers it under GPU load.
    const maxDensity = this.phonePerformance ? PHONE_DENSITY : this.quality === 'low' ? 1
      : this.phoneDisplay ? (this.quality === 'ultra' ? 2 : 1.75) : this.quality === 'ultra' ? 1.5 : 1.25;
    const tierScale = Math.min(1, maxDensity / pixelRatio(devicePixelRatio, 1));
    // The dynamic scale and the camera-play tier scale both cut resolution; together they never go below SCALE_FLOOR
    // (they multiplied to 0.42 in webcam play, a blocky stadium and ball).
    const scale = tierScale * Math.max(Math.min(SCALE_FLOOR, this.dynamicScale), this.dynamicScale * (this.budget ? this.renderKnobs.scale : 1));
    this.ballVisibility.resize(width, height, scale, this.ballVisibilityMode);
    this.backdropVersion++;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private screenTmp = new THREE.Vector3();
  /** The ball's position and radius on screen (CSS px, relative to the canvas), or null when off screen / hidden.
   * Playability V4: places the swing-now ring around the ball. */
  ballScreen(): { x: number; y: number; r: number } | null {
    if (!this.ball.visible) return null;
    const el = this.renderer.domElement, w = el.clientWidth, h = el.clientHeight, v = this.screenTmp;
    v.copy(this.ball.position).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return null;
    const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
    const dist = this.camera.position.distanceTo(this.ball.position);
    const r = BALL_RADIUS / Math.max(0.1, dist) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * h / 2;
    return { x, y, r };
  }

  /** Whoever is near enough to see it: where his limbs are, for the soft shade between them (render/bodyShade.ts). */
  private shadeBodies(){
    for(const {root,rig} of this.shadowActors){
      const near=root.visible&&root.position.distanceTo(this.camera.position)<BODY_REACH;
      if(near)root.updateMatrixWorld(true);
      let skeleton=this.skeletons.get(root);
      if(!skeleton){root.traverse(o=>{if(!skeleton&&o instanceof THREE.SkinnedMesh&&o.name!=='ShadowProxy')skeleton=o.skeleton;});if(!skeleton)continue;this.skeletons.set(root,skeleton);}
      bodySticks(rig,skeleton,near);
    }
  }
  private readonly skeletons=new Map<THREE.Object3D,THREE.Skeleton>();
  private updateContactShadows() {
    const shadows = this.contactShadows;
    shadows.begin();
    // Graphics V3 step 6: a soft contact shadow under every player (ambient occlusion where the body meets the turf),
    // on every tier; stronger when there is no sun shadow map. Fades as the pelvis rises (dives, jumps).
    const sunShadows = this.renderer.shadowMap.enabled;
    for (const { root, rig } of this.shadowActors) {
      if (!root.visible) continue;
      const p = rig.b('pelvis').getWorldPosition(this.shadowFoot);
      const lift = Math.max(0, p.y - .95);
      shadows.add(p.x, p.z, .95 + .5 * lift, .8 + .5 * lift, (sunShadows ? .24 : .3) / (1 + 2.5 * lift));
      // Retain local occlusion beneath nearby soles even with filtered sun shadows.
      if (root.position.distanceToSquared(this.camera.position) > (this.lightPath?8:35) ** 2) continue;
      for (const foot of ['foot_l', 'foot_r']) {
        const sole = rig.b(foot).getWorldPosition(this.shadowFoot);
        const fade = 1 - Math.max(0, sole.y - .1) / .28;
        if (fade > 0) shadows.add(sole.x, sole.z, .32, .38, (sunShadows ? .39 : .46) * fade);
      }
    }
    const position = this.ball.position;
    const height = Math.max(0, position.y - BALL_RADIUS);
    // Straight below the ball, clearly: it shows how high the ball is and where it will pitch.
    if (this.ball.visible && height < (sunShadows ? 2.4 : 12)) {
      const size = .19 + .05 * height;
      const opacity = sunShadows ? .55 * (1 - height / 2.4) : .72 / (1 + .3 * height);
      shadows.add(position.x, position.z, size, size, opacity);
    }
    shadows.end();
  }

  private inLobby=false;
  draw(s:GameSnapshot,dt:number,lobby:boolean,wallMs=dt*1000){
    this.inLobby=lobby;
    if(this.resizePending)this.resize();
    const calm=s.phase!=='bowling';
    if(this.calmStance&&!calm)this.stanceStart=this.idleClock-this.calmClipTime(0); // continue from the held pose
    this.calmStance=calm;
    if((this.lightPath||this.cameraFieldBudget)&&!lobby){
      this.phoneFrame++;
      // Hysteresis keeps a single long frame from changing detail.
      this.phonePressure=THREE.MathUtils.clamp(this.phonePressure+(wallMs>41?2:wallMs<36?-1:0),0,36);
      if(this.phonePressure>=24)this.leanPhone=true;
      if(this.phonePressure<=4)this.leanPhone=false;
    }else{this.leanPhone=false;this.phonePressure=0;}
    const seats=!this.budget||this.tierCrowd,showCrowd=seats&&(!this.leanPhone||this.quality==='high');
    if(this.flags)this.flags.mesh.visible=seats;
    if(this.people)this.people.visible=seats; // two triangles each: they stay, also on a phone that is short of time
    if(this.crowd){
      this.crowd.visible=showCrowd;
      this.crowd.userData.seatCount=this.lightPath&&this.quality!=='high'?Math.min(180,this.crowd.userData.fullCount):this.crowd.userData.fullCount;
    }
    this.elapsed+=wallMs/1000;this.frame++;if(this.elapsed>=1){this.fps=Math.round(this.frame/this.elapsed);this.elapsed=0;this.frame=0;}
    const inHand=!this.debug&&(s.phase==='ready'||s.stage==='runup');
    if(this.handBall)this.handBall.visible=inHand||(!!this.debug&&this.debug.outcome===undefined);
    this.ball.visible=!inHand&&!lobby;
    // Physics plan step 6: draw the render-interpolated ball (between fixed ticks, rotations slerped).
    {const bp=s.ballRender??s.ball,bq=s.ballOrientationRender??s.ballOrientation;this.ball.position.set(bp.x,bp.y,bp.z);if(this.playsClip(s))drawBall(s.stroke,s.launchVelocity,this.hand==='left'?-1:1,s.time,s.ball,this.ball.position);
    {const pad=this.padded&&onPad(s);if(pad&&this.batter){if(!pad.hit||this.padFace.t!==pad.t){this.padFace.z=this.batter.root.position.z-this.frontPad.ahead-SHIN_R-BALL_RADIUS;this.padFace.t=pad.hit?pad.t:-1;}stopAtPad(pad,s.time,this.padFace.z,this.ball.position,s.stage==='dead'||s.stage==='result');}}
    if(bq)this.ball.quaternion.set(bq.x,bq.y,bq.z,bq.w);}
    this.idleClock+=dt;this.lastDt=dt;
    if(this.fill){
      const c=this.camera,portrait=!this.night&&(lobby||this.director.closeUp>0),ahead=c.getWorldDirection(this.fill.target.position);
      // A close-up has a reflector beside the camera, on the side the sun does not reach: with the sun behind him a face was a shadow.
      if(portrait){
        const away=-Math.sign(-ahead.z*this.sun.position.x+ahead.x*this.sun.position.z||1)*PORTRAIT.aside; // along the camera's right hand, (-z, x)
        this.fill.position.set(c.position.x-ahead.z*away,c.position.y+PORTRAIT.up,c.position.z+ahead.x*away);
      }
      else this.fill.position.copy(c.position).add(this.fillUp);
      this.fill.intensity=DIRECTIONAL_LIGHT[this.time].fill*(portrait?PORTRAIT.more:1);
      if(!this.night)this.fill.color.set(portrait?'#fff0df':'#d9e4ff');
      ahead.multiplyScalar(30).add(c.position);
    }
    if(this.crowdVat){this.crowdVat.crowdTime.value=(this.crowdVat.crowdTime.value+dt)%3600;this.crowdVat.crowdReaction.value=this.crowdReaction.update(dt);}
    this.resultClock=s.phase==='result'?this.resultClock+dt:0;
    this.updateBails(s,dt);
    this.updatePitchRing(s);
    if(!this.replaying)this.bigScreen?.update(s);
    this.ribbon?.show(this.bigScreen?.last??'',this.idleClock);
    this.wall?.step(this.lastDt,this.bigScreen?.last??'',s.stage!=='delivery'&&s.stage!=='in-play'&&s.stage!=='runup');
    // At the end of the match the roof goes through all its colours.
    this.roofLights?.update(s.phase==='complete'?(['SIX','FOUR','OUT'] as const)[Math.floor(this.idleClock/1.8)%3]:this.bigScreen?.last??'',dt);
    this.torches?.update(lobby?.25:Math.max(tension(s),this.crowdReaction.level*.6),dt,this.renderer.domElement.height);
    // Cull against this draw's camera, including the first frame after a cut.
    if(!this.debug){
      const hero=this.party.active?(s.fielders??[]).find(f=>this.party.mood(f.id)==='star'):undefined;
      this.director.party=hero&&this.party.centre?{at:this.party.view(hero),to:this.party.centre}:null;
      // After an odd run, a boundary they had crossed on or a wicket, the next ball starts with other men at the ends.
      const at=s.runners,newPair=!lobby&&!this.replaying&&s.phase==='ready'&&!!at&&(at[0].z<0||!!s.lastResult?.wicket),shown=this.director.pairShown;
      const walk=this.tv?.walk;
      if(walk){
        const at0=s.runners??makeRunners(this.hand).map(r=>({id:r.id,x:r.x,z:r.z,v:0,state:r.state,ground:r.ground,target:r.target,striker:r.id===0}));
        s={...s,phase:'ready',stage:'between',lastResult:null,review:null,officialDecision:undefined,atCrease:walk.pair,
          runners:at0.map(r=>r.id===0?{...r,x:walk.x,z:walk.z,ground:walk.z,v:walk.v,state:'running' as const,target:walk.v>0?'striker' as const:'bowler' as const}:r)};
      }
      if(this.tv?.pair)s={...s,phase:'ready',stage:'between',atCrease:this.tv.pair,runners:makeRunners(this.hand,(s.runners?.[1]?.x??-1)>0?-1:1).map(r=>({id:r.id,x:r.x,z:r.z,v:0,state:'set' as const,ground:r.ground,target:r.target,striker:r.id===0}))};
      const view=this.director.update(s,dt,{lobby,hand:this.hand,aspect:this.camera.aspect,replay:this.replaying,newPair,shot:lobby?undefined:this.tv?.shot});
      if(this.replayShown!==this.replaying){this.replayShown=this.replaying;this.cutPlayers();}
      if(this.director.pairShown&&!walk){
        if(!shown)this.cutBatters();
        const home=makeRunners(this.hand,at![1].x>0?-1:1);
        s={...s,runners:at!.map((r,i)=>({...r,x:home[i].x,z:home[i].z,v:0,state:'set' as const,ground:home[i].ground,target:home[i].target}))};
      }
      this.camera.position.copy(view.position);this.camera.lookAt(view.look);
      if(Math.abs(this.camera.fov-view.fov)>0.01){this.camera.fov=view.fov;this.camera.updateProjectionMatrix();}
      this.camera.updateMatrixWorld();
      if(this.lightPath||this.cameraFieldBudget){
        this.phoneFrustum.setFromProjectionMatrix(this.phoneVP.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse));
      }
    }
    this.poseAll(this.debug?.shot??s.shot,this.debug?.progress??(this.playsClip(s)?strokeProgress(s.stroke!,s.time):s.swingProgress),s);
    if(this.playsClip(s)&&this.toBall.weight>0&&(s.ballHeld??-1)<0){this.batPivot.updateMatrixWorld(true);touch(s.stroke,this.toBall.exact,this.bladeStart.set(0,-BLADE_START,0).applyMatrix4(this.batPivot.matrixWorld),this.bladeEnd.set(0,-BLADE_END,0).applyMatrix4(this.batPivot.matrixWorld),this.ball.position);}
    // Possession sync (render only): a ball in a fielder's hands is drawn in that fielder's throwing hand (finger
    // socket, as for the bowler), not at the engine's fixed carry point 0.3 m in front at 1.05 / 1.7 m (37-46 cm from
    // the drawn hand through the throw wind-up). It stays in the hand as the fielder walks back after the ball.
    const heldNow=!this.debug&&(s.ballHeld??-1)>=0&&!!s.fielders?.[s.ballHeld!];
    if(heldNow){const holder=this.actorFor(s.fielders![s.ballHeld!],s);if(holder&&holder.root.visible){holder.root.updateMatrixWorld(true);holder.rig.b('middle_01_r').getWorldPosition(this.ball.position);
      if(holder.poseSource==='Field_Catch'||holder.poseSource==='Keep_Take'||holder.poseSource==='At_Stumps'){
        this.ball.position.lerp(holder.rig.b('middle_01_l').getWorldPosition(this.tmpA),.5);
      }
      this.releaseOffset.set(this.ball.position.x-s.ball.x,this.ball.position.y-s.ball.y,this.ball.position.z-s.ball.z);this.releaseOffsetK=1;this.releaseFresh=true;
      // Just taken: it runs on into the hands over ~50 ms from where it was last drawn, instead of jumping there.
      if(!this.ballWasHeld)this.takeOffset.subVectors(this.ballDrawn,this.ball.position);
      if(this.takeOffset.lengthSq()>1.6**2)this.takeOffset.set(0,0,0);
      this.ball.position.add(this.takeOffset.multiplyScalar(Math.exp(-dt/.024)));}}
    else if(this.releaseOffsetK>0.01&&s.phase!=='result'){
      // Just thrown: the throw starts from the engine's carry point; blend the drawn ball from the hand to it (~50 ms).
      // Bug pass: the first free frame keeps the whole offset (the ball leaves the drawn hand, not a point halfway to
      // the carry point: measured 1.5-2 m from the hand at 25 fps), then the blend decays over ~60 ms.
      if(this.releaseFresh)this.releaseFresh=false;else this.releaseOffsetK*=Math.exp(-dt/0.06);
      this.ball.position.addScaledVector(this.releaseOffset,this.releaseOffsetK);
    }else this.releaseOffsetK=0;
    this.ballWasHeld=heldNow;this.ballDrawn.copy(this.ball.position);
    this.aimPlayers(s, dt);
    this.moveCloth(s.time, dt);
    this.hairFuzz?.show(!this.cameraActive&&!!this.bowler?.root.visible&&this.bowler.root.position.distanceTo(this.camera.position)<FUZZ_REACH*(this.lightPath?.7:1));
    this.diag?.update(s);
    if(this.debug){this.camera.position.set(...this.debug.pos);this.camera.lookAt(...this.debug.look);this.updateShadowCamera('inspect');this.updateContactShadows();this.renderer.shadowMap.needsUpdate=true;this.ballVisibility.draw(this.scene,this.camera,this.ball.position,this.ballVisibilityMode,false,false);return;}
    this.updateShadowCamera(this.director.state);
    this.updateContactShadows();
    // Keep inspection captures deterministic. Live shadows can reuse the last map between updates.
    this.shadowElapsed+=dt;
    this.renderer.shadowMap.needsUpdate=lobby||this.sun.shadow.needsUpdate||this.shadowElapsed>=1/(this.quality==='ultra'?30:20)-.001;
    if(this.renderer.shadowMap.needsUpdate)this.shadowElapsed=0;
    const showAid = this.ball.visible && (s.ballHeld ?? -1) < 0 && (s.stage === 'delivery' || s.stage === 'in-play');
    this.scaleBallForView(showAid);
    // Graphics V3 step 8: streak behind a fast ball (all tiers).
    this.ballStreak.update(this.ball.position, dt, showAid, this.camera, Math.max(this.ball.scale.x, this.ballVisibility.drawnScale * .9), this.director.closeUp > 0 ? .3 : 1);
    if(this.bounceDetector.step(this.ball.position.y,showAid&&!this.replaying)&&Math.abs(this.ball.position.z)<11)this.bounceMark.trigger(this.ball.position);
    this.bounceMark.update(dt);
    if(!lobby)this.showEvents(s);
    this.effects.update(dt);
    if(this.wicketLights)for(const l of Object.values(this.wicketLights))l.update(dt);
    this.growGrass(lobby);
    this.shadeBodies();
    const back=this.showReview();
    this.ballVisibility.draw(this.scene, this.camera, this.ball.position, this.ballVisibilityMode, showAid, s.stage === 'delivery', this.ball.quaternion);
    back?.();
  }

  /** What the third umpire's screen draws. The path of the ball is shown on an empty pitch: everybody is put away for this picture. */
  private showReview():(()=>void)|undefined{
    const tv=this.tv,scene=this.reviewScene;
    scene.group.visible=!!tv&&(!!tv.path||!!tv.crease);
    if(scene.group.visible){scene.path(tv!.path??null);scene.line(tv!.crease??null);}
    if(!tv)return;
    if(!tv.path)return this.clearView(tv.shot);
    const away:THREE.Object3D[]=[...this.shadowActors.map(a=>a.root),this.batPivot,this.batPivot2,this.ball,this.contactShadows.mesh,...(this.coat?[this.coat.mesh]:[]),...this.scene.children.filter(o=>o.name==='GroundShadow')];
    const seen=away.filter(o=>o.visible);for(const o of seen)o.visible=false;
    return()=>{for(const o of seen)o.visible=true;};
  }

  /** Whoever happens to stand between the camera and the man it shows steps out of the picture. */
  private clearView({look,focus}:Picture):(()=>void)|undefined{
    if(!focus)return;
    const c=this.camera.position,dx=look[0]-c.x,dz=look[2]-c.z,l=Math.hypot(dx,dz);
    const him=this.tv?.walk?this.batter?.root:undefined;
    const gone=this.shadowActors.map(a=>a.root).filter(o=>{
      if(!o.visible||o===him)return false;
      if(him&&Math.hypot(o.position.x-him.position.x,o.position.z-him.position.z)<2.8)return true;
      const px=o.position.x-c.x,pz=o.position.z-c.z,along=(px*dx+pz*dz)/l;
      return along>-.6&&along<l-1.3&&Math.abs(px*dz-pz*dx)/l<.75+.12*along;
    });
    for(const o of gone)o.visible=false;
    return gone.length?()=>{for(const o of gone)o.visible=true;}:undefined;
  }

  /** Graphics V2 (plan part 2): draw the ball mesh larger than the physics ball (2x Low, 1.6x above), never past
   * 3x, and back toward true size once it is big on screen (12 px radius) so close views keep a real-looking ball. */
  private scaleBallForView(inFlight:boolean){
    let k=1;
    if(inFlight){
      const d=this.ball.position.distanceTo(this.camera.position);
      const px=BALL_RADIUS*this.camera.projectionMatrix.elements[5]*this.renderer.domElement.clientHeight/(2*Math.max(d,.1));
      k=Math.min(3,Math.max(1,Math.min(this.quality==='low'?2:1.6,12/Math.max(px,1e-3))));
    }
    if(this.ball.scale.x!==k)this.ball.scale.setScalar(k);
    this.ballVisibility.renderScale=k;
  }

  private updateBails(s:GameSnapshot,dt:number){
    if(s.wicketPoses){
      for(const end of ['striker','bowler'] as const){
        const z=end==='striker'?WICKET_Z:-WICKET_Z;
        const poses=s.wicketPoses[end];
        for(let i=0;i<this.stumps[end].length;i++){
          const {position,rotation}=poses.stumps[i], obj=this.stumps[end][i];
          obj.position.set(position.x,position.y,position.z-z);
          obj.quaternion.set(rotation.x,rotation.y,rotation.z,rotation.w);
        }
        for(let i=0;i<this.bails[end].length;i++){
          const {position,rotation}=poses.bails[i], obj=this.bails[end][i].obj;
          obj.position.set(position.x,position.y,position.z-z);
          obj.quaternion.set(rotation.x,rotation.y,rotation.z,rotation.w);
        }
      }
      this.lastEventCount=0;
      return;
    }
    for(const end of ['striker','bowler'] as const)for(const [i,stump] of this.stumps[end].entries()){
      stump.position.set((i-1)*STUMP_SPACING,WICKET_HEIGHT/2,0);
      stump.quaternion.identity();
    }
    const events=s.events??[];
    if(events.length<this.lastEventCount||s.stage==='runup'&&s.time<0.1||s.phase==='ready'){
      if(s.phase==='ready'||s.stage==='runup')for(const end of ['striker','bowler'] as const)for(const b of this.bails[end]){b.flying=false;b.obj.position.copy(b.home);b.obj.quaternion.copy(b.homeQ);}
      this.lastEventCount=Math.min(this.lastEventCount,events.length);
    }
    for(const e of events.slice(this.lastEventCount)){
      if(e.type==='boundary')this.crowdReaction.trigger(e.value===6?1:.8);
      else if(e.type==='dismissal')this.crowdReaction.trigger(.9);
      if(e.type!=='wicket-broken'||!e.end)continue;
      this.bails[e.end].forEach((b,i)=>{b.flying=true;const side=i%2?1:-1;b.vel.set(side*(0.8+0.3*i)+(e.x??0)*0.5,2.2+0.4*i,(e.end==='striker'?1:-1)*(1.6+0.5*i));b.spin.set(9*side,4,7);});
    }
    this.lastEventCount=events.length;
    for(const end of ['striker','bowler'] as const)for(const b of this.bails[end]){
      if(!b.flying)continue;
      b.vel.y-=9.81*dt;b.obj.position.addScaledVector(b.vel,dt);
      if(b.obj.position.y<0.012){b.obj.position.y=0.012;b.vel.multiplyScalar(0.4);b.vel.y=Math.abs(b.vel.y)*0.3;if(b.vel.length()<0.2)b.flying=false;}
      b.obj.rotation.x+=b.spin.x*dt;b.obj.rotation.y+=b.spin.y*dt;b.obj.rotation.z+=b.spin.z*dt;
    }
  }

  private readonly aboutHandle=new THREE.Quaternion();
  private attachBat(actor:Actor,pivot:THREE.Group,batQuat:THREE.Quaternion,topSide:'l'|'r',gripY:number=BATTING_GRIP.physicsGripY){
    const socket=actor.part(topSide==='l'?'Socket_BatGrip_L':'Socket_BatGrip');
    const q=actor.rig.toWorldQuat(batQuat);pivot.quaternion.copy(q);
    if(socket){socket.getWorldPosition(pivot.position);pivot.position.sub(new THREE.Vector3(0,gripY,0).applyQuaternion(q));}
  }

  private placeBat(actor: Actor, pivot: THREE.Group, batQuat: THREE.Quaternion, origin: THREE.Vector3) {
    pivot.quaternion.copy(actor.rig.toWorldQuat(batQuat));
    actor.root.localToWorld(pivot.position.copy(origin));
  }

  /** How each bat is held and where it was drawn (character frame). Going from one hand to two and back takes the time the
   * body takes (`settled`, the pose blend's weight) instead of one frame. */
  private readonly batHeld = new Map<THREE.Group, { way: BatHold; was: BatHold; at: THREE.Vector3; turn: THREE.Quaternion; moving: boolean; done: number }>();
  private carryBat(actor: Actor, pivot: THREE.Group, way: BatHold, settled: number) {
    const body = actor.root.getWorldQuaternion(new THREE.Quaternion()), at = actor.root.worldToLocal(pivot.position.clone()), turn = body.clone().invert().multiply(pivot.quaternion);
    let held = this.batHeld.get(pivot);
    if (!held) this.batHeld.set(pivot, held = { way, was: way, at, turn, moving: false, done: 0 });
    if (held.was !== way) { held.was = way; held.moving = true; held.done = 0; }
    if (settled >= 1) held.moving = false;
    if (held.moving) {
      // From where it was last drawn, the share of the way that is left: the goal moves with the hands meanwhile.
      const k = (settled - held.done) / Math.max(1e-6, 1 - held.done); held.done = settled;
      at.copy(held.at.lerp(at, k)); turn.copy(held.turn.slerp(turn, k));
      actor.root.localToWorld(pivot.position.copy(at)); pivot.quaternion.copy(body).multiply(turn);
    } else held.way = way;
    held.at.copy(at); held.turn.copy(turn);
  }

  private batQuatFromSockets(actor: Actor, topSide: 'l' | 'r', modern: boolean): THREE.Quaternion | null {
    const { root, rig } = actor;
    const worldToChar = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const wrist = rig.b(`hand_${topSide}`).getWorldPosition(new THREE.Vector3());
    const knuckle = rig.b(`middle_01_${topSide}`).getWorldPosition(new THREE.Vector3());
    const fingers = knuckle.sub(wrist).normalize().applyQuaternion(worldToChar);
    if (modern) {
      const palm = rig.palmNormal(topSide).applyQuaternion(worldToChar);
      // The palms sit on opposite sides of the handle, so their connecting line is not the handle axis.
      const up = palm.clone().cross(fingers).multiplyScalar(topSide === 'l' ? 1 : -1);
      return batFrameFromTopHand(palm, up, topSide);
    }
    // Existing six-clip asset: its knuckles were authored along the face normal.
    const p = (name: string) => rig.b(name).getWorldPosition(new THREE.Vector3());
    const up = p('Socket_BatGrip_L').sub(p('Socket_BatGrip')).applyQuaternion(worldToChar).normalize();
    const face = fingers.addScaledVector(up, -fingers.dot(up)).normalize();
    if (up.lengthSq() === 0 || face.lengthSq() === 0) return null;
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(face), up, face));
  }

  private poseRunner(actor:Actor,pivot:THREE.Group,r:RunnerView|undefined){
    if(!r)return;
    const root=actor.root,stride=this.placeBatter(actor,r.x,r.z,r.v);
    const {face,back,strayed}=batterFacing(r,this.strayed.get(actor)??0);this.strayed.set(actor,strayed);
    const unseen=this.idleClock-(this.headingAt.get(actor)??-1);this.headingAt.set(actor,this.idleClock);
    const walk=actor===this.batter?this.tv?.walk:undefined;
    const yaw=walk?walk.yaw:unseen>.25||this.debug?face:turnBody(this.heading.get(actor)??face,face,unseen);
    this.heading.set(actor,yaw);root.rotation.y=yaw;
    // The last strides: down, and the bat stretched out for the line. The match counts the bat from there on (running.ts).
    const far=r.state==='running'&&Math.abs(r.ground-r.z)>.7?1:0,was=unseen>.25?far:this.reaching.get(actor)??0,reach=was+THREE.MathUtils.clamp(far-was,-this.lastDt*5,this.lastDt*7);
    this.reaching.set(actor,reach);
    // Bent this low his arm is a hand shorter than the match has it: he is drawn that much nearer, so the toe of the bat is where it counts.
    if(reach>0)root.position.z+=(r.target==='striker'?1:-1)*.2*reach;
    this.poseMover(actor,pivot,stride,back,reach);
    // Out: shoulders and head hang (the bat arm stays the bat's).
    if(walk?.who==='out')this.layer(actor,'Walk_Sad',stride.cycles*1.1,.85,/^(spine|neck|Head)/);
  }
  /** How far (m) each batter has been from his end since he last stood in it. */
  private readonly strayed=new Map<Actor,number>();
  private readonly reaching=new Map<Actor,number>();
  /** How far each has let the toe of his bat down on the ground (0 to 1). */
  private readonly resting=new Map<Actor,number>();

  /** A batter on his feet with the bat in one hand: running, walking or standing, as his place on the ground asks. */
  private poseMover(actor:Actor,pivot:THREE.Group,way:BatterStride,backwards=false,reach=0){
    // A left-handed striker is drawn as the mirror picture of a right-handed one, on his feet as in his stance.
    const mirrored=actor===this.batter&&this.hand==='left'&&!this.debug,hand=mirrored?'right':this.hand;
    const {rig}=actor,stand=this.moves.get('Stand_Easy')??this.moves.get('UAL_Idle'),runs=way.speed>RUN_FROM&&!backwards,walks=!runs&&way.stride>.05;
    let bat:(ReturnType<typeof poseRun>&{gripY?:number})|undefined;
    // Standing for a moment he lets the toe of the bat down; it comes up as he sets off.
    const still=!runs&&!walks&&reach===0&&!(actor===this.batter&&this.tv?.raise),was=this.resting.get(actor),
      rest=was===undefined||this.lastDt>.25?(still?1:0):was+THREE.MathUtils.clamp((still?1:0)-was,-this.lastDt*3.6,this.lastDt*2.2);
    this.resting.set(actor,rest);
    if(stand&&!this.debug){
      if(!runs&&!walks)samplePose(rig,stand,this.idleClock+(pivot===this.batPivot?0:.9),true);
      if((!runs&&!walks)||(runs?this.runAt(actor,way.cycles,way.speed):this.walkAt(actor,backwards?1-way.cycles%1:way.cycles,way.speed))){
        const left=actor.root.worldToLocal(rig.b('foot_l').getWorldPosition(this.tmpA)).z,right=actor.root.worldToLocal(rig.b('foot_r').getWorldPosition(this.tmpB)).z;
        const beat=runs||walks?THREE.MathUtils.clamp((left-right)/.8,-1,1)*(hand==='left'?-1:1):0;
        if(reach>0){turn(rig,'pelvis',.30*reach);turn(rig,'thigh_l',-.30*reach);turn(rig,'thigh_r',-.30*reach);turn(rig,'spine_01',.46*reach);turn(rig,'spine_02',.36*reach);turn(rig,'neck_01',-.62*reach);}
        bat=poseBatArm(rig,beat,way.pace,hand,reach,actor===this.batter?this.tv?.raise??0:0,THREE.MathUtils.smoothstep(rest,0,1));
      }
    }
    bat??=poseRun(rig,way.t,hand,way);
    const settled=actor.blend.apply(runs?'bat-run':walks?'bat-walk':'bat-stand', this.lastDt, !!this.debug);
    this.attachBat(actor,pivot,bat.batQuat,bat.topSide,bat.gripY);
    this.carryBat(actor,pivot,'one',settled);
    if(mirrored)this.mirrorClip=true;
  }

  /** Where each batter is drawn. The match moves a batter at once in places (a new ball, an advance): he walks it here, and
   * his legs go round with the ground he covers, walking or running, so they never skip or slide. */
  private readonly strides=new Map<Actor,BatterStride>();
  private readonly skip=new SkipDown();
  private readonly side=new SideStep();
  private replayShown=false;
  private umpireCut=false;
  /** Another camera and another moment: nobody walks or blends from what the last picture showed. */
  private cutBatters(){
    this.dismissBlend=0;this.stanceHand=this.runnerHand='';
    for(const actor of [this.batter,this.nonStriker])if(actor)this.cutPlayer(actor);
  }
  private cutPlayers(){
    this.cutBatters();this.umpireCut=true;
    for(const actor of [this.bowler,...this.fielders,...this.umpires])if(actor)this.cutPlayer(actor);
  }
  private cutPlayer(actor:Actor){
    this.strides.delete(actor);this.heading.delete(actor);this.headingAt.delete(actor);
    actor.blend.cut();for(const {lock} of actor.legs)lock.reset();
  }
  private placeBatter(actor:Actor,x:number,z:number,v=0):BatterStride{
    let at=this.strides.get(actor);
    if(!at)this.strides.set(actor,at=new BatterStride(x,z));
    at.step(x,z,v,this.debug?0:this.lastDt);
    actor.root.position.set(at.x,0,at.z);
    return at;
  }
  private readonly bladeStart = new THREE.Vector3();
  private readonly bladeEnd = new THREE.Vector3();
  private readonly bladeClosest = { d: 0, c1: new THREE.Vector3(), c2: new THREE.Vector3() };

  /** The planted feet give way to the bat for this long (s): they step to where the stance has them. */
  private feetYield = 0;
  private lockBatterFeet(actor: Actor, enabled: boolean, tracked?: WorldBody) {
    this.feetYield = Math.max(0, this.feetYield - this.lastDt);
    if (!actor.lockGroundedFeet(this.lastDt, enabled && this.feetYield === 0, tracked) || this.feetYield > 0) return;
    const start = this.batPivot.localToWorld(this.bladeStart.set(0, -BLADE_START, 0));
    const end = this.batPivot.localToWorld(this.bladeEnd.set(0, -BLADE_END, 0));
    for (const { thigh, calf, foot } of actor.legs) {
      const hip = thigh.getWorldPosition(this.tmpA), knee = calf.getWorldPosition(this.tmpB);
      const thighGap = segmentDistance(start, end, hip, knee, this.bladeClosest).d - THIGH_R;
      const shinGap = segmentDistance(start, end, knee, foot.getWorldPosition(this.tmpA), this.bladeClosest).d - SHIN_R;
      if (Math.min(thighGap, shinGap) < BLADE_HALF) {
        // The glove and bat pose is final. Give the pad room by yielding the foot correction.
        if (tracked) for (const { lock } of actor.legs) lock.restore(); else this.feetYield = .25;
        return;
      }
    }
  }

  private aimPlayers(s: GameSnapshot, dt: number) {
    if (this.debug) return;
    const live = s.stage === 'delivery' || s.stage === 'in-play';
    const beforeRelease = s.stage === 'runup' || s.phase === 'ready';
    const target = live ? this.ball.position : beforeRelease && this.bowler
      ? this.bowler.rig.b('Head').getWorldPosition(this.tmpA) : null;
    // The striker follows the ball on to the bat and picks it up again behind him; as it goes past his feet he does not nod down at them.
    if(this.batter&&target&&(!live||Math.hypot(target.x-this.batter.root.position.x,target.z-this.batter.root.position.z)>1.15))this.striking.copy(target);
    const eyes=target&&this.striking;
    if(this.mirrorClip && this.batter){
      const root=this.batter.root;
      root.scale.x=-root.scale.x;
      if(eyes)this.reflectedGaze.copy(eyes).x=2*root.position.x-eyes.x;
      this.batter.look.update(eyes?this.reflectedGaze:null,dt);
      root.scale.x=-root.scale.x;
    }else this.batter?.look.update(this.trackedGaze||this.tv?.walk ? null : eyes, dt);
    if(!this.lightPath)this.nonStriker?.look.update(target, dt);
    this.fielders.forEach((actor, i) => {
      if (!actor.root.visible) return;
      // Eyes on the stumps before and through the throw, not on the ball in his own hand. Also drawn on Low.
      const aim = this.throwAims.get(actor);
      if (!aim && actor !== this.catcher && ((this.lightPath && i > 0) || this.distantActors.has(actor))) return;
      actor.look.update(aim ? this.aimEye.set(aim.x, AIM_HEIGHT, aim.z)
        : live || s.stage==='dead' || s.phase==='result' || (s.phase==='ready' && actor.poseSource==='field-walk') ? this.ball.position : target, dt);
    });
    if(!this.lightPath)for (const umpire of this.umpires) umpire.look.update(target, dt);
    // The bowler sights the batter through the release, then hands gaze back to the follow-through pose.
    const bowlerAim=this.bowler&&this.throwAims.get(this.bowler);
    this.bowler?.look.update(bowlerAim?this.aimEye.set(bowlerAim.x,AIM_HEIGHT,bowlerAim.z):s.stage==='in-play'||(s.stage==='delivery'&&s.time>(s.releaseTime??RELEASE_TIME)+.22)?this.ball.position:beforeRelease && this.batter
      ? this.batter.rig.b('Head').getWorldPosition(this.tmpB) : null, dt);
  }

  private mirrorClip=false;
  private readonly mirrorTurn=new THREE.Quaternion();
  private readonly reflectedGaze=new THREE.Vector3();
  private readonly striking=new THREE.Vector3();

  // Solve in the authored frame. Reflect the whole skin and bat together after
  // contact correction, keeping local bone and socket names in the clip frame.
  private reflectStriker(){
    const root=this.batter!.root,pivot=this.batPivot;
    root.scale.x=-root.scale.x;this.kitPaint.get(this.batter!)?.mirror(root.scale.x<0);
    // In his own frame, whichever way he faces: between the wickets he turns round.
    const turn=root.quaternion,back=this.mirrorTurn.copy(turn).invert(),p=pivot.position.sub(root.position).applyQuaternion(back);
    p.x=-p.x;p.applyQuaternion(turn).add(root.position);
    pivot.scale.x=-pivot.scale.x;
    const q=pivot.quaternion.premultiply(back);
    q.set(q.x,-q.y,-q.z,q.w).premultiply(turn);
  }

  private readonly chest=new THREE.Vector3(0,1.08,.43);
  private comingToHim(a:FielderView,s:GameSnapshot){
    return (s.ballHeld??-1)<0&&s.phase!=='result'&&(a.role==='keeper'?s.stage==='delivery'||s.stage==='in-play':!!throwInFlight(s));
  }

  private trackBall(s:GameSnapshot){
    const dt=s.time-this.ballWasAt;
    if(dt===0)return;
    if(dt<0||dt>.25||(s.ballHeld??-1)>=0)this.ballVel.set(0,0,0);
    else this.ballVel.set(s.ball.x-this.ballWas.x,s.ball.y-this.ballWas.y,s.ball.z-this.ballWas.z).divideScalar(dt);
    this.ballWas.set(s.ball.x,s.ball.y,s.ball.z);this.ballWasAt=s.time;
  }

  /** A stroke drawn from a clip (render/meetBall.ts): buttons, touch, keys and the computer's batter; not the bat in the player's own hands. */
  private playsClip(s:GameSnapshot){return !!s.stroke&&!this.liveBat&&!this.debug;}
  private readonly toBall=noReach();
  private poseAll(shot:Shot,progress:number,s:GameSnapshot){
    this.trackBall(s);
    this.trackedGaze=false;
    // Reuse a complete solved stance, including both sockets and foot locks.
    // Never reuse it across a stroke, live tracking, movement or a hand change.
    const played=progress<=0&&this.playsClip(s)&&watches(s.stroke,s.time);
    const resting=!this.debug&&!this.inLobby&&progress<=0&&(s.phase==='ready'||s.phase==='result'||s.phase==='complete'||!!s.review||played);
    const idle=!resting&&!this.replaying&&this.lightPath&&!this.liveBat&&progress<=0&&!s.manualBatting?.advance&&!this.skip.moving&&!this.side.moving&&(!this.batter||this.strides.get(this.batter)?.still!==false)
      &&!s.manualBatting?.leftBall&&(s.phase==='ready'||s.stage==='runup')&&this.dismissBlend===0
      &&!s.runners?.some(r=>r.id===0&&r.state!=='set')&&!!this.batter?.blend.settled('Stance');
    const reuse=idle&&this.stanceHand===this.hand&&this.phoneFrame%(this.leanPhone?4:2)!==0;
    this.stanceHand=idle?this.hand:'';
    if(!reuse){
      if(this.mirrorClip){this.reflectStriker();this.mirrorClip=false;}
      this.batter?.restorePose();
    }
    this.nonStriker?.restorePose();
    this.bowler?.restorePose();
    for (const actor of this.fielders) {
      actor.restorePose();
      if(!this.lightPath&&!this.cameraFieldBudget&&!actor.root.parent){this.scene.add(actor.root);actor.root.visible=true;}
    }
    for (const umpire of this.umpires) umpire.restorePose();
    // World-space reads update their own chains. The renderer propagates the final poses.
    const f=this.frame;
    this.runClock+=this.lastDt;
    const runners=s.runners??[];
    const striker=runners.find(r=>r.id===0),non=runners.find(r=>r.id===1);
    const strikerRunning=!!striker&&striker.state!=='set'&&striker.state!=='backing-up'&&striker.state!=='out';
    if(this.batter&&!reuse){
      let trackedFeet: WorldBody | undefined;
      const runs=this.debug?.runT!==undefined;
      const lr=s.lastResult;
      const strikerOut=s.phase==='result'&&!!lr?.wicket&&!(lr.dismissal==='run-out'&&striker?.state!=='out');
      const wicketNow=this.debug?this.debug.outcome==='bowled'||this.debug.outcome==='caught':strikerOut&&progress<=0;
      const target=wicketNow?(this.debug?.blend??1):0;
      this.dismissBlend=this.debug?target:THREE.MathUtils.clamp(this.dismissBlend+Math.sign(target-this.dismissBlend)*Math.min(Math.abs(target-this.dismissBlend),(target>this.dismissBlend?2.2:3)*this.lastDt),0,1);
      if(this.dismissBlend<=.001)this.outAt=undefined;
      if(this.dismissBlend>0.001){
        // Out. He straightens up, lets the bat hang and looks at the ground.
        const down=this.dismissBlend*this.dismissBlend*(3-2*this.dismissBlend),{x,z}=this.outAt??={x:this.batter.root.position.x,z:this.batter.root.position.z}; // where it happened
        this.poseMover(this.batter,this.batPivot,this.placeBatter(this.batter,x,z));this.batter.root.rotation.y=Math.PI;
        turn(this.batter.rig,'neck_01',.30*down);turn(this.batter.rig,'Head',.26*down);turn(this.batter.rig,'spine_02',.08*down);
      }else if(runs){
        this.runClock=this.debug!.runT!;const {batQuat,topSide}=poseRun(this.batter.rig,this.runClock,this.hand);this.attachBat(this.batter,this.batPivot,batQuat,topSide);
        this.batter.blend.apply('bat-run', this.lastDt, true);
      }else if(strikerRunning&&!this.debug){
        this.poseRunner(this.batter,this.batPivot,striker);this.wasLive=false;
      }else if(this.liveBat&&this.liveBody&&!this.debug){
        // Motion V3: the tracked body owns the batter (root, turn, lean, crouch, head, feet); the tracked bat owns the
        // hands. The bat is never moved to fit the body.
        trackedFeet=this.liveBody;
        this.trackedGaze=this.liveBody.headState==='tracked'||this.liveBody.headState==='estimated';
        const w=this.liveBat,b=this.cameraBody.sample(this.liveBody,this.lastDt),h=this.hand==='left'?-1:1,root=this.batter.root;
        root.position.set(-.65*h+b.root.x,this.liveLift,9.5+b.root.z);root.rotation.y=Math.PI;root.updateWorldMatrix(true,false);
        const local=(x:number,y:number,z:number)=>root.worldToLocal(new THREE.Vector3(x,y,z));
        const foot=(f:{x:number;y:number;z:number}|null)=>f?local(-.65*h+f.x,.105+f.y,9.5+f.z):null;
        // Free hand: if the tracked wrists are far apart the bottom hand has let go of the bat -> follow its wrist.
        const wl=b.wrists[0],wr=b.wrists[1];let freeHand:THREE.Vector3|null=null;
        if(wl&&wr&&(b.released??(Math.hypot(wl.x-wr.x,wl.y-wr.y,wl.z-wr.z)>.32))){
          const free=h===1?wr:wl;
          const top=h===1?wl:wr;
          // Anchor the released hand to the current tracked grip, not the previous animated neck position.
          freeHand=local(w.grip.x+free.x-top.x,w.grip.y+free.y-top.y,w.grip.z+free.z-top.z);
        }
        const g=local(w.grip.x,w.grip.y,w.grip.z),tip=local(w.tip.x,w.tip.y,w.tip.z);
        const lb:LiveBody={bends:b.bends,hipsTurn:b.hipsTurn,shouldersTurn:b.shouldersTurn,leanFwd:b.leanFwd,leanSide:b.leanSide,drop:b.drop,headYaw:b.headYaw,headPitch:b.headPitch,headRoll:b.headRoll,footL:foot(b.feet[0]),footR:foot(b.feet[1]),planted:b.planted,weight:b.weight,footInfluence:b.footInfluence,footHeading:b.footHeading,freeHand};
        let {batQuat,batOrigin}=poseBatterBody(this.batter.rig,g,tip.sub(g).normalize(),this.hand,lb);
        // Grounding (Playability V4): the tracked body can lift the pelvis above the standing height, so the feet hung
        // 3-6 cm above the turf. Lower (or raise) the whole batter until the lower foot rests on the ground (ankle
        // 0.105 m / toe 0.035 m in the rest stance), smoothed so it does not bob, then pose again so the hands stay on the
        // tracked bat.
        {const rig=this.batter.rig,y=(n:string)=>rig.b(n).getWorldPosition(this.tmpA).y;
         const off=Math.min(y('foot_l')-.105,y('foot_r')-.105,y('ball_l')-.035,y('ball_r')-.035);
         const target=THREE.MathUtils.clamp(root.position.y-off,-.3,.1);
         this.liveLift+=(target-this.liveLift)*Math.min(1,this.lastDt*(target>this.liveLift?30:12)); // up faster: never through the turf
         if(Math.abs(this.liveLift-root.position.y)>1e-4){
           root.position.y=this.liveLift;root.updateWorldMatrix(true,false);
           const g2=local(w.grip.x,w.grip.y,w.grip.z),tip2=local(w.tip.x,w.tip.y,w.tip.z);
           lb.footL=foot(b.feet[0]);lb.footR=foot(b.feet[1]);
           if(lb.freeHand&&wl&&wr){const free=h===1?wr:wl,top=h===1?wl:wr;lb.freeHand=local(w.grip.x+free.x-top.x,w.grip.y+free.y-top.y,w.grip.z+free.z-top.z);}
           ({batQuat,batOrigin}=poseBatterBody(rig,g2,tip2.sub(g2).normalize(),this.hand,lb));
         }}
        this.placeBat(this.batter,this.batPivot,batQuat,batOrigin);
        this.batter.blend.apply('bat-live', this.lastDt, true);
        this.wasLive=true;
      }else if(this.liveBat&&!this.debug){
        // Live batting: the bat sits exactly where the physics bat is; the batter steps so the hands stay reachable.
        const w=this.liveBat,h=this.hand==='left'?-1:1,root=this.batter.root,k=Math.min(1,this.lastDt*6);
        // Feet stay planted at the guard while the hands are within reach (the body turns, leans and shifts to the bat:
        // poseBatterLive's reach solve); beyond a 0.3 m dead zone the batter steps (footwork), so the body can turn.
        const dz=(v:number,z:number)=>Math.sign(v)*Math.max(0,Math.abs(v)-z);
        const tx=-.65*h+dz(w.grip.x-h*0.42+.65*h,.3),tz=9.5+dz(w.grip.z+0.38-9.5,.3);
        root.position.x+=(THREE.MathUtils.clamp(tx,-1.4,1.4)-root.position.x)*k;
        root.position.z+=(THREE.MathUtils.clamp(tz,9.0,10.1)-root.position.z)*k;
        root.position.y=0;this.liveLift=0; // full-body grounding does not apply in bat-only play
        root.rotation.y=Math.PI;root.updateWorldMatrix(true,false);
        const g=root.worldToLocal(this.tmpA.set(w.grip.x,w.grip.y,w.grip.z)).clone(),tip=root.worldToLocal(this.tmpB.set(w.tip.x,w.tip.y,w.tip.z)).clone();
        const {batQuat,batOrigin}=poseBatterLive(this.batter.rig,g,tip.sub(g).normalize(),this.hand);
        this.placeBat(this.batter,this.batPivot,batQuat,batOrigin);
        this.batter.blend.apply('bat-live', this.lastDt, true);
        this.wasLive=true;
      }else{
        const root=this.batter.root;
        const advance=this.debug?0:s.manualBatting?.advance??0;
        const z=GUARD.z-advance;
        if(this.wasLive){this.wasLive=false;this.liveLift=0;this.strides.delete(this.batter);}
        const guard=this.hand==='left'?GUARD.aside:-GUARD.aside,shift=this.debug||resting&&!played?0:s.manualBatting?.shift??0,h=this.hand==='left'?-1:1;
        // To the line of the ball, and into it (render/meetBall.ts); the match keeps him at his guard.
        const line=this.debug||this.inLobby||resting&&!played?0:h*across(s.arrival,h,(guard+shift)*h,s.time),reach=this.playsClip(s)?reachFor(s.stroke!,h,{x:guard+shift+line,y:0,z},s.time,this.toBall):null;
        this.toBall.weight=reach?reach.weight:0;
        // A ball he will not get his bat to: his legs go into its line (render/padUp.ts).
        let stands=guard+shift+line+(reach?h*reach.off:0);const pad=this.padded=this.debug||this.inLobby||s.phase==='ready'?null:onPad(s);
        if(pad)stands+=THREE.MathUtils.clamp(pad.x-stands-h*this.frontPad.off,-SHUFFLE,SHUFFLE)*inLine(pad,s.time);
        const way=this.placeBatter(this.batter,stands,z-(reach?.on??0));root.rotation.y=Math.PI;
        // On his way down the pitch, or back to his guard: on his feet, not gliding in his stance.
        // Between balls he stands up out of his stance; he takes guard again as the bowler starts to run in.
        // Advancing to the ball he stays side-on with both hands on the bat, and skips.
        if(!this.debug&&!(advance>0&&!resting)&&(way.walking&&progress<=0||resting)){
          this.poseMover(this.batter,this.batPivot,way);this.skip.reset();this.side.reset();
        }else{
        const left=this.debug?.leaveT!==undefined ? this.poseLeave(this.debug.leaveT)
          : !this.debug&&s.manualBatting?.leftBall&&this.poseLeave(s.time-s.contactTime+.36);
        if(!left&&!this.poseBatterClipAt((this.debug?undefined:s.manualBatting?.clip)??shot,progress)){
          const {batQuat,batOrigin}=poseBatter(this.batter.rig,shot,progress,this.hand,this.idleClock);
          this.batter.blend.apply('bat-procedural', this.lastDt, true);
          this.placeBat(this.batter,this.batPivot,batQuat,batOrigin);
        }
        if(!this.debug){this.skip.apply(this.batter.legs,GUARD.z-way.z,CHARGE_M,this.lastDt);if(progress<=0)this.side.apply(this.batter.legs,way.x-guard,this.lastDt);else this.side.reset();}
        }
      }
      if (this.debug) for (const { lock } of this.batter.legs) lock.reset();
      else this.lockBatterFeet(this.batter, this.dismissBlend <= 0.001 && !strikerRunning && !s.manualBatting?.advance && !this.side.moving && this.strides.get(this.batter)?.still!==false, trackedFeet);
    }
    if(this.mirrorClip&&!reuse)this.reflectStriker();
    // An idle runner stands the same way every draw. Once settled,
    // reuse it until the hand, direction or position changes.
    const stationary=(this.lightPath||this.cameraFieldBudget)&&non&&non.state==='set'
      &&Math.abs(non.v)<.3&&this.nonStriker?.blend.settled('bat-stand')&&this.strides.get(this.nonStriker)?.still
      &&this.nonStriker.root.rotation.y===(non.target==='striker'?0:Math.PI)
      &&Math.abs(non.x-this.nonStriker.root.position.x)<.001&&non.z===this.nonStriker.root.position.z;
    if(this.nonStriker&&!this.debug&&(!stationary||this.runnerHand!==this.hand))
      this.poseRunner(this.nonStriker,this.batPivot2,non);
    this.runnerHand=stationary?this.hand:'';
    // Bowler: run-up/delivery clip with the hand placed at the engine's release point; then the engine's bowler agent.
    this.stepParty(s);
    const fielders=this.party.size?(s.fielders??[]).map(f=>this.party.view(f)):s.fielders??[];
    const out=this.debug?.outcome??(s.phase==='result'?s.lastResult?.outcome:undefined);
    const wicketCelebration=out==='bowled'||out==='caught'||out==='lbw'||out==='stumped'||out==='hit-wicket'||out==='run-out';
    const bowlerAgent=fielders.find(x=>x.role==='bowler');
    if(s.phase!=='complete'||this.debug)this.coatClock=0;
    if(this.bowler){
      const actor=this.bowler;
      const tl=s.bowling?.timeline,relT=s.releaseTime??RELEASE_TIME,rel=s.delivery?.release,b=this.bowler.root;
      const style = s.bowling?.style ?? 'pace';
      // A new bowler's look comes in at the mark, far from the camera. Until then (and in replays) it is the last ball's.
      const who=s.phase==='ready'&&this.walkCmd.k>=1?s.bowling?.bowler:s.delivery?.bowler??s.bowling?.bowler;
      if(who!==this.dressedAs){this.dressedAs=who;dressBowler(b,who);this.numberField(bowlerSlot(who,this.fieldingSide==='away'?AWAY:HOME));}
      if(s.phase==='ready'||s.phase==='bowling')this.numberBatters(s.atCrease);
      if(rel&&!this.debug&&(rel.y!==this.releaseFit.target||style!==this.releaseStyle))this.calibrateBowler(rel.y,style);
      // Release spot of the root (the bowling hand reaches the engine's release point at the clip's release marker).
      // Before the first delivery there is no release point yet: use the nominal release geometry (bowling.ts).
      const relX=rel?rel.x-this.bowlerOffset.x:b.position.x,relZ=(rel?rel.z:BOWLER_CREASE_Z-.025-RELEASE_BEHIND_FOOT)-this.bowlerOffset.z;
      const markZ=relZ+(tl?bowlerApproach(tl,0).offset:0);
      const runup=s.stage==='runup',drawn=bowlerAgent&&!runup&&!this.debug?this.bowlerDrawn(bowlerAgent,s,style,relX,relZ):undefined;
      const inAction=runup||((s.stage==='delivery'||s.stage==='in-play')&&(s.time<=relT||!!drawn?.run&&s.time<relT+ACTION_OVER))||!bowlerAgent;
      if(this.debug){
        const clip=this.poseBowlerAt(this.debug.bowlT??bowlClipTime(s.time,RELEASE_TIME),this.debug.bowlStyle??style);
        actor.blend.apply(clip,this.lastDt,true);
        for (const { lock } of actor.legs) lock.reset();
      }
      else if(bowlerAgent&&this.party.has(bowlerAgent.id)&&(this.party.active||s.phase==='result'))this.poseFielderActor(actor,drawn?.view??bowlerAgent,s,0,true);
      else if(s.phase==='complete'){
        // Walk to the official after the innings. Never reach across the pitch.
        const dx=-.45-b.position.x,dz=BOWLER_CREASE_Z-2.39-b.position.z;
        const distance=Math.hypot(dx,dz);
        if(distance>.035){
          const step=Math.min(distance,1.65*this.lastDt);
          b.position.x+=dx*step/distance;b.position.z+=dz*step/distance;
          b.rotation.y=Math.atan2(dx,dz);
          this.bowlerCycles+=step/cycleLength(1.65);
          if(!this.walkAt(actor,this.bowlerCycles,1.65))poseFielderWalk(actor.rig,this.bowlerCycles*.4);
        }else{
          b.rotation.y=Math.PI;
          poseBowler(actor.rig,0);
          this.coatClock+=this.lastDt;
        }
        actor.blend.apply('bowl-mark',this.lastDt);
        actor.lockGroundedFeet(this.lastDt,true);
      }
      else if(s.phase==='ready'&&tl){
        // Walk back to the mark at the progress main.tsx reports (paused during replays and pauses), then stand.
        const w=this.walkCmd;
        if(bowlerAgent)this.party.drop(bowlerAgent.id);
        if(w.id!==this.walkSeen){
          this.walkSeen=w.id;this.walkFrom.copy(b.position);this.walkYaw=b.rotation.y;
        }
        if(w.k<1){
          const k=w.k,e=k*k*(3-2*k);
          const nx=this.walkFrom.x+(relX-this.walkFrom.x)*e,nz=this.walkFrom.z+(markZ-this.walkFrom.z)*e;
          const step=Math.hypot(nx-b.position.x,nz-b.position.z),pace=this.lastDt>0?Math.min(8,step/this.lastDt):0;
          this.bowlerCycles+=step/cycleLength(pace);b.position.set(nx,0,nz);b.rotation.y=Math.PI;
          if(!(pace>RUN_FROM?this.runAt(actor,this.bowlerCycles,pace):this.walkAt(actor,this.bowlerCycles,pace)))poseFielderWalk(actor.rig,this.bowlerCycles*.4);
          const weight=blendWeight(w.k*tl.walkBack);
          const turn=Math.atan2(Math.sin(Math.PI-this.walkYaw),Math.cos(Math.PI-this.walkYaw));
          b.rotation.y=this.walkYaw+turn*weight-Math.PI*(1-blendWeight((1-w.k)*tl.walkBack));
          actor.blend.apply(pace>RUN_FROM?'bowl-jog':'bowl-walk',this.lastDt);
        }else{
          b.position.set(relX,0,markZ);b.rotation.y=0;if(!this.poseStanding(actor,1))poseBowler(actor.rig,0);
          actor.blend.apply('bowl-mark',this.lastDt);
        }
        actor.lockGroundedFeet(this.lastDt,true);
      }else if(inAction&&tl){
        const a=bowlerApproach(tl,s.time);
        // Ease any small lateral difference between the mark and this delivery's release line over the first 0.5 s.
        const x=b.position.x+(relX-b.position.x)*Math.min(1,this.lastDt*4);
        if(a.phase==='runup'||a.phase==='mark'){
          const z=relZ+a.offset;b.position.set(x,0,z);b.rotation.y=0;
          // The strides are counted back from the action, so he always arrives at it on the same foot.
          this.bowlerCycles=ACTION_STRIDE-stridesBetween(t=>bowlerApproach(tl,t).speed,s.time,tl.runup);
          this.poseBowlerRunupAt(this.bowlerCycles,a.speed);
          actor.blend.apply('RunUp',this.lastDt);
          actor.lockGroundedFeet(this.lastDt,true);
        }else{
          const clipT=bowlClipTime(s.time-tl.runup,tl.action),since=s.time-relT,run=drawn?.run,gait=run&&this.gaits();
          b.position.set(relX,0,relZ+a.offset);b.rotation.y=0;
          const clip=this.poseBowlerAt(clipT,style,s.bowling?.pace==='medium'||s.bowling?.pace==='fast-medium');
          if(run&&gait){
            // The ball has gone: out of the action into the run, the legs first. His hips go their way; the feet stand where they come down.
            const mix=this.runMix??=new PoseMix(actor.rig);
            mix.keep();
            this.runAt(actor,actor.cycles=run.cycles,Math.max(RUN_FROM+.01,run.speed));
            mix.show(legsRun(since),bodyRuns(since));
            b.rotation.y=run.yaw;
          }
          actor.blend.apply(clip,this.lastDt);
          if(run){
            const hips=actor.rig.b('pelvis').getWorldPosition(this.tmpA).sub(b.position),own=gait?1-THREE.MathUtils.smoothstep(since,STEP_THROUGH,ACTION_OVER):1;
            b.position.set(run.x-hips.x*own,0,run.z-hips.z*own);
          }
          this.lockBowlerDelivery(actor,clipT,style,relX,relZ,run?footHeld(since):undefined);
        }
      }else if(bowlerAgent&&whipBails(bowlerAgent,s))this.poseFielderActor(actor,drawn?.view??bowlerAgent,s,0,true);
      else if(wicketCelebration&&s.phase==='result'){
        poseCelebrate(actor.rig,this.idleClock);
        actor.blend.apply('bowl-celebrate',this.lastDt);
        actor.lockGroundedFeet(this.lastDt,true);
      }
      else if(bowlerAgent){if(drawn?.run)actor.cycles=drawn.run.cycles;this.poseFielderActor(this.bowler,drawn?.view??bowlerAgent,s,0,true);}
    }
    // Keeper + outfielders from the authoritative fielding state.
    const outfield=fielders.filter(x=>x.role==='fielder');
    const keeper=fielders.find(x=>x.role==='keeper');
    // Umpires: bowler's end behind the stumps (watching during run-up / delivery, signalling on result), square leg idle.
    const h=this.hand==='left'?-1:1,watching=s.phase==='bowling'&&(s.stage==='runup'||s.stage==='delivery')?1:0;
    const umpSignal=this.umpireSignalClip(s,out,wicketCelebration);
    this.umpires.forEach((u,i)=>{
      const w=this.umpireWalk;
      if(i===0){
        if(this.debug)u.root.position.set(-.45,0,BOWLER_CREASE_Z-3.4);
        else{w.step(this.lastDt,s,this.umpireCut);this.umpireCut=false;u.root.position.set(w.x,0,w.z);}
        u.root.rotation.y=this.debug?0:w.yaw;
      }
      else{u.root.position.set(14*h,0,9.2);u.root.rotation.y=-Math.PI/2*h;}
      const strolling=i===0&&!this.debug&&w.speed>.25&&!umpSignal;
      const wantClip:UmpClipName=i===0?(this.debug?.ump??umpSignal??(watching?'Ump_Watch':'Ump_Stand')):'Ump_Stand';
      const st=this.umpState[i]??(this.umpState[i]={clip:'Ump_Stand',clock:0});
      if(st.clip!==wantClip){st.clip=wantClip;st.clock=0;}
      else st.clock+=this.lastDt;
      if(this.lightPath&&st.clock>0&&(wantClip==='Ump_Stand'||wantClip==='Ump_Watch')
        &&this.phoneFrame%4!==i&&s.phase!=='complete'&&!strolling)return;
      const clipTime=this.debug?.ump&&i===0
        ?(this.debug.k??0)*this.umpClipDuration(u,wantClip,1.2)
        :wantClip==='Ump_Stand'?this.idleClock+i*1.7:st.clock;
      if(strolling&&this.raisedBall)this.raisedBall.visible=false;
      if(strolling){if(!(w.speed>RUN_FROM?this.runAt(u,w.cycles,w.speed):this.walkAt(u,w.cycles,w.speed)))poseFielderWalk(u.rig,w.cycles*.4);u.blend.apply(w.speed>RUN_FROM?'Ump_Run':'Ump_Walk',this.lastDt);if(!this.lightPath)u.lockGroundedFeet(this.lastDt,true);if(this.coat?.mesh.visible)this.coat.pose(u.rig,this.bowler?.rig,this.coatClock);return;}
      if(!this.poseUmpClipAt(u,wantClip,clipTime,wantClip==='Ump_Stand')){
        poseUmpire(u.rig,this.idleClock+i*1.7,i===0?watching:0);
      }
      u.blend.apply(wantClip,this.lastDt,!!this.debug);
      if(!this.debug&&!this.lightPath)u.lockGroundedFeet(this.lastDt,true);
      if(i===0&&this.coat?.mesh.visible)this.coat.pose(u.rig,this.bowler?.rig,this.coatClock);
    });
    this.distantActors.clear();
    this.fielders.forEach((actor,i)=>{
      if(this.debug){
        actor.poseSource='field-debug';
        for (const { lock } of actor.legs) lock.reset();
        if(i===0&&this.debug.mode==='keep-crouch'){if(!this.poseFielderClipAt(actor,'Keep_Crouch',this.idleClock,true))poseFielder(actor.rig,this.idleClock,1);}
        else if(i===0&&this.debug.mode==='keep-rise'){const k=this.debug.k??0;if(!this.poseFielderClipAt(actor,'Keep_Rise',k*this.fieldClipDuration(actor,'Keep_Rise',0.6)))poseFielder(actor.rig,this.idleClock,1-k);}
        else if(i===0&&this.debug.mode==='keep-take'){const k=this.debug.k??0;if(!this.poseFielderClipAt(actor,'Keep_Take',k*this.fieldClipDuration(actor,'Keep_Take',0.6)))poseCatch(actor.rig,new THREE.Vector3(0,1.0,0.4),this.idleClock,0);}
        else if(i===0&&(this.debug.mode==='keep-diveR'||this.debug.mode==='keep-diveL')){const k=this.debug.k??0,clip=this.debug.mode==='keep-diveR'?'Keep_DiveR':'Keep_DiveL';if(!this.poseFielderClipAt(actor,clip,k*this.fieldClipDuration(actor,clip,1.0)))poseCatch(actor.rig,new THREE.Vector3(clip==='Keep_DiveR'?-0.6:0.6,0.4,0.3),this.idleClock,0);}
        else if(i===0&&this.debug.mode==='keep-stump'){const k=this.debug.k??0;if(!this.poseFielderClipAt(actor,'Keep_Stump',k*this.fieldClipDuration(actor,'Keep_Stump',0.6)))poseCatch(actor.rig,new THREE.Vector3(0.1,0.75,0.6),this.idleClock,0);}
        else if(i===0&&this.debug.mode==='catch'){actor.root.updateMatrixWorld(true);poseCatch(actor.rig,new THREE.Vector3(0.1,1.0,0.5),this.idleClock,this.debug.k??0);}
        else if(this.debug.mode==='run'){if(!(i>0&&this.poseFielderClipAt(actor,'Field_Run',this.idleClock,true)))poseFielderRun(actor.rig,this.idleClock);}
        else if(this.debug.mode==='walk'){if(!(i>0&&this.poseFielderClipAt(actor,'Field_Walk',this.idleClock,true)))poseFielderWalk(actor.rig,this.idleClock);}
        else if(this.debug.mode==='throw'&&i===1){
          const k=this.debug.k??0;
          if(!this.poseFielderThrowAt(actor,k))poseThrow(actor.rig,k);
        }
        else if(this.debug.mode==='pickup'&&i===1){const k=this.debug.k??0;if(!this.poseFielderClipAt(actor,'Field_Pickup',k*this.fieldClipDuration(actor,'Field_Pickup',0.7)))poseCatch(actor.rig,new THREE.Vector3(-0.2,0.1,0.35),this.idleClock,0);}
        else if(this.debug.mode==='dive'&&i===1){const k=this.debug.k??0;if(!this.poseFielderClipAt(actor,'Field_Dive',k*this.fieldClipDuration(actor,'Field_Dive',1.0)))poseCatch(actor.rig,new THREE.Vector3(-0.5,0.4,0.3),this.idleClock,0);}
        else if(i===0&&this.poseFielderClipAt(actor,'Keep_Crouch',this.idleClock,true)){/* posed from clip */}
        else if(i>0&&this.poseFielderClipAt(actor,'Field_Ready',this.idleClock+i*.19,true)){/* posed from clip */}
        else if((f+i)%4===0)poseFielder(actor.rig,this.idleClock+i*.9,i===0?1:0);
        actor.blend.apply(actor.poseSource,this.lastDt,true);
        return;
      }
      const agent=i===0?keeper:outfield[i-1];
      if(agent&&this.onlyHisHat(agent)){actor.root.visible=false;for(const {lock} of actor.legs)lock.reset();return;}
      const distance2=agent ? (agent.x-this.camera.position.x)**2+(agent.z-this.camera.position.z)**2 : 0;
      const background=this.cameraFieldBudget && agent && backgroundFielder(i,agent.state,agent.hasBall,distance2);
      if(this.cameraFieldBudget && agent && s.phase==='bowling' &&
          distantFieldDetail(i,agent.state,agent.hasBall,distance2)){
        this.distantActors.add(actor);
        for(const {lock} of actor.legs)lock.reset();
      }
      // Release switches the whole field from walk-in to split. Keep the full
      // animation cadence for visible players, but don't reattach unseen rigs.
      const cullOnly=this.cameraFieldBudget && i>0 && (agent?.state==='walk-in'||agent?.state==='split');
      if((this.lightPath||background||cullOnly)&&agent&&!agent.hasBall){
        this.playerBounds.center.set(agent.x,.95,agent.z);
        if(!this.phoneFrustum.intersectsSphere(this.playerBounds)){
          // Invisible roots still traverse every bone in Three's matrix pass.
          actor.root.visible=false;
          actor.root.removeFromParent();
          for(const {lock} of actor.legs)lock.reset();
          return;
        }
      }
      if(this.phoneFrame>1&&(this.lightPath||background)&&agent&&actor.root.visible&&actor.root.parent&&!agent.hasBall
        &&(i>0||s.phase==='ready'||s.stage==='runup')
        &&(i===0||actor.root.position.distanceToSquared(this.camera.position)>12**2)
        &&(this.phoneFrame+i)%(this.leanPhone&&!background?4:2)!==0){
        actor.root.position.set(agent.x,actor.root.position.y,agent.z);
        return;
      }
      if(!actor.root.parent)this.scene.add(actor.root);
      actor.root.visible=!!agent;
      if(!agent){for (const { lock } of actor.legs) lock.reset();return;}
      this.poseFielderActor(actor,agent,s,i,false);
    });
  }

  /** The camera behind the batter looks over the keeper and the slips when they stand back: at the bottom of a wide screen there
   * was a hat without a man. Whoever is so close under it that his chest is out of the picture is left out until it is in. */
  private onlyHisHat(a:FielderView){
    if(this.debug||this.replaying||a.hasBall||this.inLobby||(this.director.state!=='batting'&&this.director.state!=='delivery'))return false;
    const eye=this.camera.position;
    return Math.hypot(a.x-eye.x,a.z-eye.z)<8&&below(this.tmpA.set(a.x,a.role==='keeper'?.7:1.15,a.z),this.camera);
  }
  /** The rendered actor for an engine fielder (keeper, bowler or the n-th outfielder, as poseAll assigns them). */
  /** Dive lean (radians about the run direction): eases into a full-length dive in ~0.2 s and back up in ~0.4 s
   * (it used to snap from 52 degrees to upright when the dive state ended). */
  private tilts=new Map<Actor,number>();
  /** When each player's last dive began (idle clock). */
  private readonly dived=new Map<Actor,{/** On this drawing's clock. */since:number;/** How long the dive had lasted (s) when it was last seen. */lay:number}>();
  private tiltActor(actor:Actor,target:number){
    const cur=this.tilts.get(actor)??0,rate=(Math.abs(target)>Math.abs(cur)?6.5:3.2)*this.lastDt;
    const next=cur+THREE.MathUtils.clamp(target-cur,-rate,rate);this.tilts.set(actor,next);actor.root.rotation.z=next;
  }
  private releaseOffset=new THREE.Vector3();private releaseOffsetK=0;
  private releaseFresh=false;
  private ballWasHeld=false;
  private readonly ballDrawn=new THREE.Vector3();
  private readonly takeOffset=new THREE.Vector3();
  private actorFor(a:FielderView,s:GameSnapshot):Actor|null{
    if(a.role==='keeper')return this.fielders[0]??null;
    if(a.role==='bowler')return this.bowler??null;
    const k=(s.fielders??[]).filter(x=>x.role==='fielder').indexOf(a);
    return k>=0?this.fielders[k+1]??null:null;
  }

  /**
   * Where the body points while a fielder gathers, throws or waits for a throw; null leaves the simulation's facing.
   * The simulation keeps the direction he last ran in, so an outfielder who ran back to the rope threw with his back to
   * the wicket (146 degrees off, tools/fieldaim.mjs).
   */
  private fieldFacing(actor:Actor,a:FielderView,s:GameSnapshot,was?:number):number|null{
    const gathering=a.state==='catch'||a.state==='collect';
    const throwing=(a.state==='prepare-throw'||a.state==='throw')&&!keepsBall(a,s);
    if(!throwing&&a.hasBall&&(a.state==='prepare-throw'||a.state==='ready')){this.throwAims.delete(actor);return was??null;}
    if(throwing||(gathering&&a.hasBall&&a.role==='fielder'&&(a.stateTime??0)>.14&&s.phase!=='result')){
      // The end is fixed once the arm starts to come over; after release the 'throw' event names it.
      const thrown=a.state==='throw'&&!a.hasBall?throwInFlight(s):null;
      let aim=this.throwAims.get(actor);
      if(thrown?.fielder===a.id&&thrown.end)aim={x:0,z:thrown.end==='striker'?WICKET_Z:-WICKET_Z};
      else if(!aim||a.state!=='throw')aim=throwTarget(a,s);
      this.throwAims.set(actor,aim);
      return bearing(a,aim);
    }
    this.throwAims.delete(actor);
    if(gathering)return was??null; // He took it facing the ball: stay square to it through the give of the hands.
    const loose=(s.ballHeld??-1)<0,speed=Math.hypot(a.vx,a.vz);
    // Between balls and while the bowler runs in, everybody watches the batter. The simulation only turns a man by running
    // him, so whoever had walked back to his place stood there with his back to the play.
    if(a.role==='fielder'&&s.stage!=='in-play'&&!a.hasBall&&speed<.6&&this.batter)return bearing(a,this.batter.root.position);
    if(s.stage!=='in-play'||a.hasBall||a.state==='dive'||a.state==='slide'||a.state==='long-barrier'||a.state==='recover'
      ||a.state==='follow-through'||a.state==='bowl'||a.state==='walk-in')return null;
    const away=Math.hypot(s.ball.x-a.x,s.ball.z-a.z);
    if(away<.6)return was??null;
    // A ball in the air is run for with the body going the way he runs, and taken facing it.
    if(a.role==='fielder'&&loose&&speed>SIDEWAYS&&(a.state==='intercept'||a.state==='chase')&&comesDown(s.ball,this.ballVel))return runsFacing(a,bearing(a,s.ball));
    const arrival=loose&&this.comingToHim(a,s)?ballArrival(a,s.ball,this.ballVel):null;
    // Somebody the ball is not going to stands still and follows it with his eyes, and with his body once it is well to one side.
    if(a.role==='fielder'&&!arrival&&a.state!=='intercept'&&a.state!=='chase'&&a.state!=='back-up'){
      if(speed>=.6||was===undefined)return null;
      return towards(was,bearing(a,s.ball),WATCH_ANGLE);
    }
    return speed<.6||(arrival&&(speed<2.2||arrival.t<.35))?bearing(a,s.ball):null;
  }

  private poseFielderActor(actor:Actor,a:FielderView,s:GameSnapshot,i:number,isBowler:boolean){
    actor.poseSource='field-ready';
    actor.lockFeet=true;
    this.sampleFielderActor(actor,a,s,i,isBowler);
    actor.blend.apply(actor.poseSource,this.lastDt);
    if((!this.lightPath&&!this.distantActors.has(actor))||isBowler||i===0)actor.lockGroundedFeet(this.lastDt,actor.lockFeet);
  }

  /** With the ball in his hands to the bails (render/whipBails.ts). */
  private breakWicket(actor:Actor,a:FielderView,s:GameSnapshot,whip:Whip):boolean{
    const {root}=actor,far=Math.hypot(a.x,a.z-whip.z),step=Math.max(0,far-1.15)*whip.reach/Math.max(far,.01);
    root.position.x-=a.x*step;root.position.z-=(a.z-whip.z)*step;root.updateMatrixWorld(true);
    const took=s.events?.filter(e=>e.type==='collect'&&e.fielder===a.id).at(-1),from=took?.x!==undefined?root.worldToLocal(new THREE.Vector3(took.x,took.y??1.1,took.z??a.z)):undefined;
    if(!this.poseFielderClipAt(actor,a.role==='keeper'?'Keep_Take':'Field_Catch',.16+Math.min(whip.since,.24),false,false,from))return false;
    root.updateMatrixWorld(true);poseWhip(actor.rig,root.worldToLocal(new THREE.Vector3(0,0,whip.z)),whip);
    actor.poseSource='At_Stumps';
    return true;
  }

  /** Who is under the ball in the air: his eyes are on it, also where the phone leaves the others' heads alone. */
  private catcher?:Actor;
  private readonly bending=new Map<Actor,{at:number;k:number}>();
  private sampleFielderActor(actor:Actor,a:FielderView,s:GameSnapshot,i:number,isBowler:boolean){
    const root=actor.root;
    if(this.catcher===actor)this.catcher=undefined;
    root.position.set(a.x,0,a.z);const stride=actor.travel(Math.hypot(a.vx,a.vz));
    const isKeeper=a.role==='keeper';
    // The simulation blends travel with the ball bearing. Preserve lateral keeper dives.
    const pitchFace=Math.atan2(-a.x,-a.z);
    // After returning the ball the simulation leaves the keeper in 'return', still facing the side he threw from, until
    // the next delivery: he crouched for the next ball looking at the side (Sai). Back at his mark he faces the pitch.
    const keepFacingPitch=isKeeper&&!this.party.has(a.id)&&(a.state==='keep'||a.state==='split'||a.state==='dive'||(a.state==='recover'&&a.action==='dived')||(a.state==='return'&&!a.hasBall));
    const unseen=this.idleClock-(this.headingAt.get(actor)??-1);
    // Out of the picture for a while (Low does not pose him there): he is already turned when he comes back into it.
    const was=unseen>.25?undefined:this.heading.get(actor);
    const whip=whipBails(a,s),aimed=whip?bearing(a,{x:0,z:whip.z}):this.fieldFacing(actor,a,s,was);
    const want=aimed??(keepFacingPitch?pitchFace:a.facing);
    // Low poses far fielders every 2nd or 4th frame: turn by the time since the last pose, not by one frame.
    const since=Math.max(unseen,this.lastDt);
    this.headingAt.set(actor,this.idleClock);
    const head=turnBody(was??want,want,since);
    this.heading.set(actor,head);root.rotation.y=head;
    if(isKeeper){
      if(a.state==='dive'){
        if(!this.keeperWasDiving){
          // Project (ball - keeper) onto keeper's local +X (left) axis: (cos(pitchFace), -sin(pitchFace)).
          const dx=s.ball.x-a.x,dz=s.ball.z-a.z;
          const localX=dx*Math.cos(pitchFace)-dz*Math.sin(pitchFace);
          const sideX=Math.abs(localX)>0.05?localX:a.vx*Math.cos(pitchFace)-a.vz*Math.sin(pitchFace);
          this.keeperDiveClip=sideX<0?'Keep_DiveR':'Keep_DiveL';
          this.keeperWasDiving=true;
        }
      }else this.keeperWasDiving=false;
    }
    const mixerEntry=this.fieldMixers.get(actor);
    const hasKeeperClips=isKeeper&&!!mixerEntry?.actions.has('Keep_Crouch');
    const useClip=!isKeeper&&!!mixerEntry;
    const hasDiveClip=isKeeper?!!mixerEntry?.actions.has(this.keeperDiveClip):useClip&&!!mixerEntry?.actions.has('Field_Dive');
    this.tiltActor(actor,a.state==='dive'&&!hasDiveClip?1.25*(a.vx>=0?-1:1):0);
    const stateTime=a.stateTime??0;
    // A wicket or a dead ball ends the simulation's dive at once. He still lands, slides and gets up before he does anything
    // else (the keeper was on his feet and jogging 0.1 s after a full-length catch).
    if(a.state==='dive')this.dived.set(actor,{since:this.idleClock-stateTime,lay:stateTime});
    else if(s.stage==='runup'||s.stage==='delivery')this.dived.delete(actor);
    const fell=this.dived.get(actor);
    // With the ball in his hand he gets up too, faster, and only then takes his arm back.
    const risen=a.hasBall&&(a.state==='collect'||a.state==='prepare-throw'&&stateTime<RISES);
    // The same if it went past his hands or out of them: nobody is on his feet the moment he has missed it.
    const missed=a.state==='recover';
    if(fell&&(missed||a.state==='return'||s.phase==='result'||risen)){
      const clip:FieldClipName=isKeeper?this.keeperDiveClip:'Field_Dive',lying=missed?fell.lay+stateTime:this.idleClock-fell.since+(a.state==='prepare-throw'?stateTime:0);
      if(lying<this.fieldClipDuration(actor,clip,1)-.02&&this.poseFielderClipAt(actor,clip,lying))return;
      this.dived.delete(actor);
    }
    if(whip&&whip.reach>0&&this.breakWicket(actor,a,s,whip))return;
    if(this.keepCatch(actor,a,s,Math.hypot(a.vx,a.vz),stride,isKeeper))return;
    if(this.party.has(a.id)){this.poseParty(actor,a,stride,i);return;}
    // As the ball is bowled only the keeper hops and the close catchers get down. The rest of the field waits still, watching.
    const nearBat=isKeeper||Math.hypot(a.x,a.z-WICKET_Z)<14;
    if(a.state==='split'&&nearBat){
      actor.poseSource='field-split';
      const spread=THREE.MathUtils.smoothstep(stateTime,0,SPLIT_STEP_SECONDS*0.55);
      const land=THREE.MathUtils.smoothstep(stateTime,SPLIT_STEP_SECONDS*0.45,SPLIT_STEP_SECONDS*0.8);
      const hop=Math.min(1,stateTime/(SPLIT_STEP_SECONDS*0.55));
      root.position.y=isKeeper?0.07*Math.sin(Math.PI*hop):0;
      actor.lockFeet=!isKeeper||hop===1;
      poseFielder(actor.rig,0,(isKeeper?0.78:0.18)+0.62*land,spread);
      return;
    }
    if(a.state==='long-barrier'){
      actor.poseSource='field-barrier';
      actor.lockFeet=false;
      const k=a.hasBall?1-THREE.MathUtils.smoothstep(stateTime,0.12,0.25):THREE.MathUtils.smoothstep(stateTime,0,0.2);
      poseLongBarrier(actor.rig,k);
      return;
    }
    if(a.state==='slide'){
      actor.poseSource='field-slide';
      actor.lockFeet=false;
      const lower=THREE.MathUtils.smoothstep(stateTime,0,0.1);
      const rise=THREE.MathUtils.smoothstep(stateTime,0.25,0.4);
      poseFielderSlide(actor.rig,lower*(1-rise));
      return;
    }
    const speed=Math.hypot(a.vx,a.vz);
    const ballDist=Math.hypot(s.ball.x-a.x,s.ball.z-a.z);
    // A ball the bat has not touched is the keeper's: the slips watch it go by.
    const ballNear=ballDist<2.2&&(isKeeper||a.state==='intercept'||a.state==='chase'||a.state==='collect'||a.state==='catch'||a.state==='dive'||!!s.events?.some(e=>e.type==='bat'||e.type==='pad'||e.type==='throw'));
    const takePoint=()=>{
      const events=s.events??[];
      let point=s.ball;
      if(a.hasBall)for(let j=events.length-1;j>=0;j--){
        const e=events[j];
        if(e.fielder===a.id&&(e.type==='catch'||e.type==='collect')&&e.x!==undefined&&e.y!==undefined&&e.z!==undefined){
          point={x:e.x,y:e.y,z:e.z};break;
        }
      }
      return root.worldToLocal(new THREE.Vector3(point.x,point.y,point.z));
    };
    const out=s.phase==='result'?s.lastResult?.outcome:undefined;
    // A throw (or, for the keeper, any ball) on its way to him: the hands go out over the last 0.16 s to the point where the ball will meet them.
    const arrival=!a.hasBall&&this.comingToHim(a,s)&&a.state!=='throw'&&a.state!=='dive'?ballArrival(a,s.ball,this.ballVel):null;
    if(arrival&&arrival.t<.16&&(isKeeper||arrival.point.y>.3)){
      const reach=root.worldToLocal(this.aimEye.set(arrival.point.x,arrival.point.y,arrival.point.z)).clone();
      if((hasKeeperClips||useClip)&&this.poseFielderClipAt(actor,isKeeper?'Keep_Take':'Field_Catch',.16-arrival.t,false,false,reach))return;
    }
    if(hasKeeperClips){
      const stumped=out==='stumped'||(s.phase==='result'&&s.lastResult?.dismissal==='stumped')||!!s.events?.some(e=>e.type==='dismissal'&&e.detail==='stumped');
      if(stumped&&this.poseFielderClipAt(actor,'Keep_Stump',this.resultClock))return;
      if((a.state==='ready'||a.state==='prepare-throw')&&keepsBall(a,s)){
        // He stands up with the ball: nothing is on.
        if(a.state==='prepare-throw'&&stateTime<.2&&this.poseFielderClipAt(actor,'Keep_Take',.41+stateTime,false,false,this.chest))return;
        if(speed<.6&&this.poseStanding(actor,0))return;
      }
      if(a.state==='throw'||a.state==='prepare-throw'){
        const k=a.state==='prepare-throw'?Math.min(0.48,0.3+(a.stateTime??0)*0.5):Math.min(1,0.48+(a.stateTime??0)/0.22*0.12+Math.max(0,(a.stateTime??0)-0.22)*0.7);
        const dur=this.fieldClipDuration(actor,'Field_Throw',0.8);
        const throwT=k<=0.6?(k/0.6)*0.45:0.45+((k-0.6)/0.4)*Math.max(0.05,dur-0.45);
        if(this.poseFielderClipAt(actor,'Field_Throw',throwT))return;
      }
      if(a.state==='dive'&&this.poseFielderClipAt(actor,this.keeperDiveClip,a.stateTime??0))return;
      if(a.state==='recover'&&a.action==='dived'&&this.poseFielderClipAt(actor,this.keeperDiveClip,0.45+(a.stateTime??0)))return;
      if((a.state==='catch'||a.state==='collect')&&this.poseFielderClipAt(actor,'Keep_Take',.16+stateTime,false,false,takePoint()))return;
      // Taken, he straightens up: half down with bent knees he waited there like a statue.
      if(s.phase==='result'&&(a.action==='caught'||(a.action==='collected'&&this.resultClock<0.22))&&speed<0.8&&this.poseFielderClipAt(actor,'Keep_Take',0.26+this.resultClock))return;
      if(speed>RUN_FROM&&this.poseFielderRunAt(actor,stride,speed))return;
      if(speed>0.6&&a.state!=='keep'&&this.poseFielderWalkAt(actor,stride,speed))return;
      const ballIncoming=(s.stage==='delivery'||(s.stage==='in-play'&&s.ball.z<=a.z+0.5))&&!a.hasBall&&(s.ballHeld??-1)<0&&s.phase!=='result';
      // The ball has been hit or has gone past: he stands up with his gloves ready and follows it, he does not squat
      // again until the next ball.
      const struck=!!s.events?.some(e=>e.type==='bat')||s.ball.z>a.z||throwInFlight(s);
      const played=struck&&s.stage==='in-play'&&!a.hasBall&&(a.state==='cover-stumps'||a.state==='intercept'||a.state==='ready');
      // He comes up at his own speed from where the ball found him, not in the frame of the hit.
      if(played)this.keeperRise=Math.min(1,this.keeperRise+this.lastDt/.3);
      if(played&&this.poseFielderClipAt(actor,'Keep_Rise',this.keeperRise*this.fieldClipDuration(actor,'Keep_Rise',.6)))return;
      if(ballIncoming){
        if(ballDist<1.65&&this.poseFielderClipAt(actor,'Keep_Take',.16*(1-ballDist/1.65),false,false,takePoint()))return;
        const startZ=THREE.MathUtils.clamp(s.delivery?.pitch?.z??s.pitchPrediction?.z??2.0,-2.0,7.0);
        if(s.ball.z>=startZ){
          const riseK=this.keeperRise=THREE.MathUtils.clamp((s.ball.z-startZ)/Math.max(2.5,a.z-0.5-startZ),0,1);
          if(this.poseFielderClipAt(actor,'Keep_Rise',riseK*this.fieldClipDuration(actor,'Keep_Rise',0.6)))return;
        }
      }
      if(s.stage!=='in-play')this.keeperRise=0;
      // He gets down as the bowler comes to the crease. Until then he is on his feet like everybody else.
      if(!this.inLobby&&!this.debug&&(s.stage==='runup'?s.time<(s.releaseTime??1)-1.5:s.stage!=='delivery'&&s.stage!=='in-play')&&this.poseStanding(actor,0))return;
      if(this.poseFielderClipAt(actor,'Keep_Crouch',this.calmClipTime(i),true,s.bowling?.style==='finger-spin'||s.bowling?.style==='wrist-spin'))return;
    }
    if(isKeeper&&s.phase==='result'&&out==='caught'&&a.hasBall===false&&a.action==='caught'){
      actor.poseSource='keeper-celebrate';actor.lockFeet=false;
      root.updateMatrixWorld(true);poseCatch(actor.rig,new THREE.Vector3(0,1.2,0.4),this.idleClock,Math.min(1,this.resultClock/0.5));return;
    }
    if((a.state==='throw'||a.state==='prepare-throw')&&!keepsBall(a,s)){
      const k=a.state==='prepare-throw'?Math.min(0.48,0.3+(a.stateTime??0)*0.5):Math.min(1,0.48+(a.stateTime??0)/0.22*0.12+Math.max(0,(a.stateTime??0)-0.22)*0.7);
      if(useClip&&this.poseFielderThrowAt(actor,k))return;
      actor.poseSource='field-throw';actor.lockFeet=false;
      poseThrow(actor.rig,k);return;
    }
    if(useClip&&a.state==='dive'&&this.poseFielderClipAt(actor,'Field_Dive',a.stateTime??0))return;
    if(useClip&&a.state==='recover'&&a.action==='dived'&&this.poseFielderClipAt(actor,'Field_Dive',0.45+(a.stateTime??0)))return;
    if(useClip&&a.state==='catch'&&this.poseFielderClipAt(actor,'Field_Catch',.16+stateTime,false,false,takePoint()))return;
    // A throw taken in the hands at the stumps is a catch to look at, not a ball picked off the grass.
    if(useClip&&a.state==='collect'){
      const took=takePoint();
      if(took.y>.55&&this.poseFielderClipAt(actor,'Field_Catch',.16+stateTime,false,false,took))return;
    }
    if(useClip&&a.state==='collect'&&this.poseFielderClipAt(actor,'Field_Pickup',0.28+(a.stateTime??0)*1.68))return;
    // Under a high ball he waits with his hands before his face; they go out to it in the last quarter of a second. Running for it, he runs,
    // and his hands come up out of the run.
    const down=useClip&&!a.hasBall&&(s.ballHeld??-1)<0&&s.phase!=='result'?comesDown(s.ball,this.ballVel):null;
    if(down&&(ballNear||under(a,down))){
      const running=speed>2.2,ready=running?.5:.26;
      this.catcher=actor;
      if(running){if(!this.poseFielderRunAt(actor,stride,speed))poseFielderRun(actor.rig,stride/4.68);}
      else{
        actor.poseSource='field-under';actor.lockFeet=false;root.updateMatrixWorld(true);
        if(speed>.4)poseTrackingStep(actor.rig,stride,(a.vx*Math.sin(head)+a.vz*Math.cos(head))/speed,(a.vx*Math.cos(head)-a.vz*Math.sin(head))/speed,true);
        else poseUnderBall(actor.rig,this.idleClock+i);
      }
      // Where the ball will be to him when it is there: he is still on the move.
      if(down.t<ready){root.updateMatrixWorld(true);receive(actor.rig,.14*(1-down.t/ready),root.worldToLocal(this.aimEye.set(down.x-a.vx*down.t,down.y,down.z-a.vz*down.t)).clone(),false);}
      return;
    }
    // He goes down for a ball along the ground while it is on its way, not in the last tenth of a second.
    const meets=useClip&&(ballNear||a.state!=='anticipate'&&a.state!=='ready')&&!a.hasBall&&(s.ballHeld??-1)<0&&s.phase!=='result'&&s.ball.y<.9?ballArrival(a,s.ball,this.aimEye.copy(this.ballVel).sub(this.tmpB.set(a.vx,0,a.vz))):null;
    const bend=meets&&meets.point.y<.55?1-meets.t/(speed>2.5?.24:.42):0;
    // Once he is on his way down he stays down: a last step sideways does not bring him up again.
    const low=this.bending.get(actor),stay=low&&this.idleClock-low.at<.2?low.k:0;
    if(useClip&&(ballNear||bend>0||stay>0)&&!a.hasBall&&(s.ballHeld??-1)<0&&s.phase!=='result'){
      const approach=THREE.MathUtils.clamp(Math.max(bend,1-ballDist/2.2,stay),0,1);
      if(ballNear||bend>0)this.bending.set(actor,{at:this.idleClock,k:approach});
      if(s.ball.y>0.55){if(this.poseFielderClipAt(actor,'Field_Catch',approach*.16,false,false,takePoint()))return;}
      else if(this.poseFielderClipAt(actor,'Field_Pickup',approach*0.30))return;
    }
    if(a.state==='catch'||a.state==='collect'||a.state==='dive'||(ballNear&&!a.hasBall&&(s.ballHeld??-1)<0&&s.phase!=='result')||(a.role==='keeper'&&(s.stage==='delivery'||s.stage==='in-play')&&s.ball.z>2&&!a.hasBall&&speed<1.5)){
      actor.poseSource='field-catch';actor.lockFeet=false;
      root.updateMatrixWorld(true);
      const local=root.worldToLocal(this.tmpB.set(s.ball.x,s.ball.y,s.ball.z));
      poseCatch(actor.rig,local,this.idleClock,0);
      return;
    }
    if(speed>.4&&(a.state==='intercept'||a.state==='chase')){
      const forward=(a.vx*Math.sin(head)+a.vz*Math.cos(head))/speed;
      const lateral=(a.vx*Math.cos(head)-a.vz*Math.sin(head))/speed;
      if(forward<.72){
        const high=s.ball.y>2;
        actor.poseSource=(forward<-.5?'field-backpedal':'field-shuffle')+(high?'-high':''); // hands up or down: blended
        actor.lockFeet=false;
        poseTrackingStep(actor.rig,stride,forward,lateral,high);return;
      }
    }
    // Run cycle from distance (Field_Run / poseFielderRun cover ~1.8 m per cycle).
    if(speed>2.2&&a.state!=='walk-in'){
      if(useClip&&this.poseFielderRunAt(actor,stride,speed))return;
      actor.poseSource='field-run';actor.lockFeet=false;
      poseFielderRun(actor.rig,stride/4.68);return;
    }
    // Walk cycle from distance (Field_Walk / poseFielderWalk: 0.66 m per step, 1.32 m per 2-step cycle).
    if(speed>0.4){
      if(useClip&&this.poseFielderWalkAt(actor,stride,speed))return;
      actor.poseSource='field-walk';
      poseFielderWalk(actor.rig,stride/3.43);return;
    }
    // Looped, Field_Ready is a 0.8 s bounce on the toes that read as players bobbing (Sai), so it is held with calm
    // breathing, and only by the men near the bat as the ball is bowled. Everyone else: the library idle (a relaxed
    // stand with natural weight shifts), each at their own phase.
    // Over the stumps with a throw on its way: knees bent, hands ready.
    if(useClip&&a.state==='cover-stumps'&&!a.hasBall&&s.phase!=='result'&&throwInFlight(s)&&this.poseFielderClipAt(actor,'Field_Ready',this.calmClipTime(i),true))return;
    if(useClip&&(s.stage!=='delivery'||!nearBat)&&this.poseStanding(actor,i))return;
    if(useClip&&this.poseFielderClipAt(actor,'Field_Ready',this.calmClipTime(i),true))return;
    if(isBowler||!actor.blend.settled(actor.poseSource)||(this.frame+i)%3===0)poseFielder(actor.rig,this.idleClock+i*.9,s.stage==='delivery'||a.role==='keeper'?1:0);
  }

  dispose(){for(const a of this.fielders)if(!a.root.parent)this.scene.add(a.root);this.disposed=true;this.effects.dispose();if(this.wicketLights)for(const l of Object.values(this.wicketLights))l.dispose();this.flags?.dispose();this.torches?.dispose();this.reviewScene.dispose();this.hairFuzz?.dispose();this.groundLight?.dispose();this.nearGrass?.dispose();this.disposeLods?.();this.disposePeople?.();this.roof?.dispose();this.ribbon?.dispose();this.batArt?.dispose();this.observer.disconnect();this.bowlMixer?.stopAllAction();this.batMixer?.stopAllAction();this.fieldMixers.forEach(e=>e.mixer.stopAllAction());this.fieldMixers.clear();this.umpMixers.forEach(e=>e.mixer.stopAllAction());this.umpMixers.clear();this.scene.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>m.dispose());}});this.contactShadows.mesh.dispose();(this.contactShadows.mesh.material as THREE.MeshBasicMaterial).map?.dispose();this.glowSprites[0]?.material.map?.dispose();for(const sprite of this.glowSprites)sprite.material.dispose();this.turfVariation?.dispose();this.ballStreak.dispose();this.bounceMark.dispose();this.crowdVatTexture?.dispose();(this.people?.material as THREE.MeshStandardMaterial|undefined)?.map?.dispose();this.skyTexture?.dispose();this.environment?.dispose();this.sun.shadow.dispose();this.ballVisibility.dispose();this.renderer.dispose();this.renderer.domElement.remove();}
}

/** Height of a spectator's origin (feet) relative to the seat pan's top (stadium_seats.bin y). */
const CROWD_SEAT_OFFSET = -0.4;

/** Graphics V3: shade a stadium material's DIRECT light by the baked sun visibility (lightmap G channel) as well as
 * its indirect light by the baked AO (R, three.js default). */
export function applyStadiumLightmap(material: THREE.MeshStandardMaterial, sunShadow: number, direct = 1): void {
  material.aoMapIntensity = 0.8;
  material.onBeforeCompile = shader => {
    shader.uniforms.lightmapSun = { value: sunShadow }; shader.uniforms.lightmapDirect = { value: direct };
    shader.fragmentShader = 'uniform float lightmapSun, lightmapDirect;\n' + shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
#ifdef USE_AOMAP
  float sunVisibility = mix(1.0, texture2D(aoMap, vAoMapUv).g, lightmapSun) * lightmapDirect;
  reflectedLight.directDiffuse *= sunVisibility;
  reflectedLight.directSpecular *= sunVisibility;
#endif`);
  };
  material.customProgramCacheKey = () => 'stadium-lightmap';
  material.needsUpdate = true;
}

/** Graphics V2: a copy of the geometry with float attributes. Meshopt-compressed assets store quantized (normalized
 * integer) positions / normals / uvs, which applyMatrix4 and mergeGeometries cannot transform or combine. */
/** Stage 8A: real seat plastics are less saturated and partly hidden by spectators; 35 % toward grey. Royal is most of the
 * bowl (measured: the blue bands in the broadcast view), so it goes further, to a slate navy. */
function seatPlastic(material: THREE.MeshStandardMaterial) {
  const c = material.color, l = c.r * .2126 + c.g * .7152 + c.b * .0722, royal = material.name === 'Stadium_SeatRoyal';
  c.lerp(new THREE.Color(l, l, l), royal ? .55 : .35).multiplyScalar(royal ? .7 : .85); material.roughness = .62;
}
export function floatGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  for (const [name, a] of Object.entries(out.attributes)) {
    if (a instanceof THREE.InterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized) {
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
      out.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
  }
  return out;
}
