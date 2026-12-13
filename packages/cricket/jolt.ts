import type Jolt from 'jolt-physics/wasm-compat';
import { BAIL_X, BAIL_Y, BALL_RADIUS, BOUNDARY, STEP, STUMP_RADIUS, STUMP_SPACING, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z } from './config';
import type { Ball, Point, Quat } from './physics';
import { BAT_GEOMETRY } from './livebat';

type JoltModule = typeof Jolt;
let loading: Promise<JoltModule> | undefined;

export function initJolt(): Promise<JoltModule> {
  loading ??= import('jolt-physics/wasm-compat').then(({ default: init }) => init()).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

const STATIC = 0, WICKET = 1, BAT = 2, BALL = 3, FIELDER = 4, LAYERS = 5;
export const JOLT_BALL_MASS = 0.156;
export { BAIL_X, BAIL_Y, STUMP_RADIUS, STUMP_SPACING } from './config'; // moved to config (physics plan step 6)
export const BAT_BOX_LENGTH = 0.965;
const GROOVE_FLOOR = WICKET_HEIGHT - 0.0055;
const SPIGOT_RADIUS = 0.0058;
const FIELDER_RADIUS = 0.23;
const FIELDER_Y = 0.88;
const FIELDER_COUNT = 11;
const CONTACT_SLOP = 0.001;

export type WicketEnd = 'striker' | 'bowler';
export type BodyPose = { position: Point; rotation: Quat };

/** Unit Y axis of a body rotated by q. */
function upAxis(q: Quat): Point {
  return { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
}
/** Law 29.1 thresholds: a stump leaning more than this, or its base moved this far, is out of the ground; a bail more
 * than BAIL_DROP below its seat or BAIL_OFF from its home is no longer on top of the stumps. */
export const STUMP_OUT_TILT = 25 * Math.PI / 180, STUMP_OUT_SHIFT = 0.05, BAIL_DROP = 0.01, BAIL_OFF = 0.06;

/**
 * Law 29.1 (physics plan step 7): the wicket is broken when at least one bail is COMPLETELY removed from the top of the
 * stumps, or a stump is struck out of the ground. A bail jumping in its grooves, or still in the air above the stumps,
 * is not yet removed (it may fall back: not out); one that has dropped beside the stumps is. Stump poses are at their
 * centres (base = centre - axis x H / 2); `endZ` is the wicket's z.
 */
export function wicketDownFromPoses(p: { stumps: readonly BodyPose[]; bails: readonly BodyPose[] }, endZ: number): boolean {
  for (let i = 0; i < p.stumps.length; i++) {
    const s = p.stumps[i], up = upAxis(s.rotation);
    const tilt = Math.acos(Math.min(1, Math.max(-1, up.y)));
    const bx = s.position.x - up.x * WICKET_HEIGHT / 2, bz = s.position.z - up.z * WICKET_HEIGHT / 2;
    if (tilt > STUMP_OUT_TILT || Math.hypot(bx - (i - 1) * STUMP_SPACING, bz - endZ) > STUMP_OUT_SHIFT) return true;
  }
  for (let i = 0; i < p.bails.length; i++) {
    const b = p.bails[i].position, homeX = (i === 0 ? -1 : 1) * BAIL_X;
    if (b.y < BAIL_Y - BAIL_DROP || Math.hypot(b.x - homeX, b.z - endZ) > BAIL_OFF) return true;
  }
  return false;
}
export type WicketPoses = Record<WicketEnd, { stumps: BodyPose[]; bails: BodyPose[] }>;
export type WorldHitKind = 'rope' | 'boards' | 'fielder' | WicketEnd;
type WorldTarget = { body: Jolt.Body; kind: WorldHitKind; fielder?: number };
type FielderBody = { id: number; x: number; z: number; vx: number; vz: number };

export type JoltHit = {
  fraction: number;
  normal: Point;
  surface: Point;
};

type WorldHit = JoltHit & { target: WorldTarget; ballSurface: Point };
const ends = ['striker', 'bowler'] as const;
const readPoint = (v: Jolt.Vec3 | Jolt.RVec3): Point => ({ x: v.GetX(), y: v.GetY(), z: v.GetZ() });
const writePoint = (out: Point, v: Jolt.Vec3 | Jolt.RVec3) => { out.x = v.GetX(); out.y = v.GetY(); out.z = v.GetZ(); };

export class JoltWorld {
  private readonly cleanup: (() => void)[] = [];
  private readonly bodies: { body: Jolt.Body; added: boolean }[] = [];
  private readonly constraints: Jolt.Constraint[] = [];
  private readonly targets = new Map<number, WorldTarget>();
  private readonly fielders: Jolt.Body[] = [];
  private readonly wickets: Record<WicketEnd, { stumps: Jolt.Body[]; bails: Jolt.Body[] }> = {
    striker: { stumps: [], bails: [] }, bowler: { stumps: [], bails: [] },
  };
  private readonly interface: Jolt.JoltInterface;
  private readonly system: Jolt.PhysicsSystem;
  private readonly bodyInterface: Jolt.BodyInterface;
  private readonly query: Jolt.NarrowPhaseQuery;
  private readonly zero: Jolt.RVec3;
  private readonly position: Jolt.RVec3;
  private readonly identity: Jolt.Quat;
  private readonly rotation: Jolt.Quat;
  private readonly vec: Jolt.Vec3;
  private readonly angular: Jolt.Vec3;
  private readonly scale: Jolt.Vec3;
  private readonly matrix: Jolt.RMat44;
  private readonly ballShape: Jolt.SphereShape;
  private readonly castSettings: Jolt.ShapeCastSettings;
  private readonly collector: Jolt.CastShapeClosestHitCollisionCollector;
  private readonly broadFilter: Jolt.BroadPhaseLayerFilter;
  private readonly layerFilter: Jolt.ObjectLayerFilterJS;
  private readonly bodyFilter: Jolt.BodyFilterJS;
  private readonly shapeFilter: Jolt.ShapeFilter;
  private readonly manifold: Jolt.ContactManifold;
  private readonly contactSettings: Jolt.ContactSettings;
  private readonly response: Jolt.CollisionEstimationResult;
  private readonly wicketCollisionGroup: Jolt.CollisionGroup;
  private readonly ball: Jolt.Body;
  private readonly bat: Jolt.Body;
  private readonly batTarget: Jolt.TransformedShape;
  private readonly initial: Jolt.StateRecorderImpl;
  private readonly saved: Jolt.StateRecorderImpl[] = [];
  private readonly fielderMask = new Uint8Array(FIELDER_COUNT);
  private readonly fielderVx = new Float64Array(FIELDER_COUNT);
  private readonly fielderVz = new Float64Array(FIELDER_COUNT);
  private layers = 0;
  private disposed = false;
  private wicketChanged = false;

  constructor(private readonly j: JoltModule) {
    const pairs = new j.ObjectLayerPairFilterTable(LAYERS);
    pairs.EnableCollision(STATIC, WICKET);
    pairs.EnableCollision(WICKET, WICKET);
    const broad = new j.BroadPhaseLayerInterfaceTable(LAYERS, LAYERS);
    for (let i = 0; i < LAYERS; i++) {
      const layer = new j.BroadPhaseLayer(i);
      broad.MapObjectToBroadPhaseLayer(i, layer);
      j.destroy(layer);
    }
    const filters = new j.ObjectVsBroadPhaseLayerFilterTable(broad, LAYERS, pairs, LAYERS);
    const settings = new j.JoltSettings();
    settings.mMaxBodies = 64;
    settings.mMaxBodyPairs = 256;
    settings.mMaxContactConstraints = 128;
    settings.mMaxWorkerThreads = 0;
    settings.mBroadPhaseLayerInterface = broad;
    settings.mObjectLayerPairFilter = pairs;
    settings.mObjectVsBroadPhaseLayerFilter = filters;
    // JoltInterface owns the three filter tables.
    try {
      this.interface = new j.JoltInterface(settings);
    } catch (error) {
      j.destroy(filters);
      j.destroy(broad);
      j.destroy(pairs);
      throw error;
    } finally {
      j.destroy(settings);
    }
    this.system = this.interface.GetPhysicsSystem();
    this.bodyInterface = this.system.GetBodyInterface();
    this.query = this.system.GetNarrowPhaseQuery();
    try {
      const solver = this.system.GetPhysicsSettings();
      solver.mNumVelocitySteps = 4;
      solver.mNumPositionSteps = 1;
      this.system.SetPhysicsSettings(solver);
      this.zero = this.own(new j.RVec3(0, 0, 0));
      this.position = this.own(new j.RVec3());
      this.identity = this.own(new j.Quat(0, 0, 0, 1));
      this.rotation = this.own(new j.Quat(0, 0, 0, 1));
      this.vec = this.own(new j.Vec3());
      this.angular = this.own(new j.Vec3());
      this.scale = this.own(new j.Vec3(1, 1, 1));
      this.matrix = this.own(new j.RMat44());
      this.vec.Set(1, 0, 0); this.matrix.SetAxisX(this.vec);
      this.vec.Set(0, 1, 0); this.matrix.SetAxisY(this.vec);
      this.vec.Set(0, 0, 1); this.matrix.SetAxisZ(this.vec);
      this.castSettings = this.own(new j.ShapeCastSettings());
      this.castSettings.mUseShrunkenShapeAndConvexRadius = true;
      this.castSettings.mReturnDeepestPoint = true;
      this.collector = this.own(new j.CastShapeClosestHitCollisionCollector());
      this.broadFilter = this.own(new j.BroadPhaseLayerFilter());
      this.layerFilter = this.own(new j.ObjectLayerFilterJS());
      this.layerFilter.ShouldCollide = layer => !!(this.layers & (1 << layer));
      this.bodyFilter = this.own(new j.BodyFilterJS());
      this.bodyFilter.ShouldCollide = ptr => {
        const id = j.wrapPointer(ptr, j.BodyID).GetIndex();
        const target = this.targets.get(id);
        return target !== undefined && (target.fielder === undefined || this.fielderMask[target.fielder] === 1);
      };
      this.bodyFilter.ShouldCollideLocked = () => true;
      this.shapeFilter = this.own(new j.ShapeFilter());
      this.manifold = this.own(new j.ContactManifold());
      this.contactSettings = this.own(new j.ContactSettings());
      this.response = this.own(new j.CollisionEstimationResult());
      // The perimeter shapes have broad-phase bounds over the whole field. Only the floor
      // participates in the wicket solver. Ball casts still query both perimeter shapes.
      const groups = new j.GroupFilterTable(7);
      for (let i = 1; i <= 6; i++) groups.DisableCollision(0, i);
      // Stumps are mounted at ground level. The floor only needs to catch the bails.
      for (let i = 1; i <= 3; i++) groups.DisableCollision(i, 6);
      this.wicketCollisionGroup = this.own(new j.CollisionGroup(groups, 0, 0));

      this.ballShape = this.shape(new j.SphereShape(BALL_RADIUS));
      this.ball = this.createBody(this.ballShape, BALL, j.EMotionType_Dynamic, 0, 0, 0, 0.42, 0, JOLT_BALL_MASS, false);
      this.bat = this.createBody(this.box(0.054, BAT_BOX_LENGTH / 2, 0.03), BAT, j.EMotionType_Kinematic, 0, -5, 0, 0.4, 0.4);
      this.batTarget = this.own(new j.TransformedShape());
      const g = BAT_GEOMETRY;
      // The full-size kinematic proxy includes the grip length. Only the measured blade is box-shaped.
      this.batTarget.mShape = this.box(g.halfWidth, (g.toe - g.shoulder) / 2, g.halfDepth);
      this.batTarget.mShapePositionCOM = this.zero;
      this.batTarget.mShapeRotation = this.identity;
      this.batTarget.SetShapeScale(this.scale);
      const capsule = this.shape(new j.CapsuleShape(0.60, FIELDER_RADIUS));
      for (let id = 0; id < FIELDER_COUNT; id++) {
        const body = this.createBody(capsule, FIELDER, j.EMotionType_Kinematic, 0, -5 - id, 0, 0.65, 0.24);
        this.fielders.push(body);
        this.targets.set(body.GetID().GetIndex(), { body, kind: 'fielder', fielder: id });
      }
      this.createWickets();
      this.createBoundary();
      this.system.OptimizeBroadPhase();
      this.initial = this.own(new j.StateRecorderImpl());
      this.system.SaveState(this.initial);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private own<T>(value: T): T {
    this.cleanup.push(() => this.j.destroy(value));
    return value;
  }

  private shape<T extends Jolt.Shape>(shape: T): T {
    shape.AddRef();
    this.cleanup.push(() => shape.Release());
    return shape;
  }

  private box(x: number, y: number, z: number): Jolt.BoxShape {
    this.vec.Set(x, y, z);
    return this.shape(new this.j.BoxShape(this.vec, 0));
  }

  private cylinder(halfHeight: number, radius: number): Jolt.CylinderShape {
    return this.shape(new this.j.CylinderShape(halfHeight, radius, Math.min(0.001, halfHeight / 2)));
  }

  private compound(build: (add: (shape: Jolt.Shape, x: number, y: number, z: number, rotation?: Jolt.Quat) => void) => void): Jolt.Shape {
    const settings = new this.j.StaticCompoundShapeSettings();
    try {
      build((shape, x, y, z, rotation = this.identity) => {
        this.vec.Set(x, y, z);
        settings.AddShapeShape(this.vec, rotation, shape, 0);
      });
      const result = settings.Create();
      if (result.HasError()) throw new Error('Jolt compound shape: ' + result.GetError().c_str());
      return this.shape(result.Get());
    } finally {
      this.j.destroy(settings);
    }
  }

  private createBody(shape: Jolt.Shape, layer: number, motion: Jolt.EMotionType, x: number, y: number, z: number,
    friction: number, restitution: number, mass?: number, added = true): Jolt.Body {
    const j = this.j;
    this.position.Set(x, y, z);
    const settings = new j.BodyCreationSettings(shape, this.position, this.identity, motion, layer);
    try {
      settings.mFriction = friction;
      settings.mRestitution = restitution;
      if (mass !== undefined) {
        settings.mOverrideMassProperties = j.EOverrideMassProperties_CalculateInertia;
        settings.mMassPropertiesOverride.mMass = mass;
        settings.mLinearDamping = layer === WICKET ? 0.25 : 0;
        settings.mAngularDamping = layer === WICKET ? 0.4 : 0;
        // The ball performs CCD. A bail can travel at most 67 mm per tick against the 200 mm floor.
        if (layer === WICKET && mass < 0.1) settings.mMaxLinearVelocity = 8;
      }
      const body = this.bodyInterface.CreateBody(settings);
      this.bodies.push({ body, added });
      if (added) this.bodyInterface.AddBody(body.GetID(), j.EActivation_DontActivate);
      return body;
    } finally {
      j.destroy(settings);
    }
  }

  private setWicketGroup(body: Jolt.Body, subgroup: number): void {
    this.wicketCollisionGroup.SetSubGroupID(subgroup);
    this.bodyInterface.SetCollisionGroup(body.GetID(), this.wicketCollisionGroup);
  }

  private createWickets(): void {
    const j = this.j;
    const baseHeight = GROOVE_FLOOR / 2;
    const stumpCore = this.cylinder(baseHeight, STUMP_RADIUS);
    const lip = this.box(0.012, 0.00275, 0.0045);
    const stumpShape = this.compound(add => {
      add(stumpCore, 0, baseHeight - WICKET_HEIGHT / 2, 0);
      add(lip, 0, (WICKET_HEIGHT + GROOVE_FLOOR) / 2 - WICKET_HEIGHT / 2, -0.0105);
      add(lip, 0, (WICKET_HEIGHT + GROOVE_FLOOR) / 2 - WICKET_HEIGHT / 2, 0.0105);
    });
    const barrel = this.cylinder(0.027, 0.011);
    const longSpigot = this.cylinder(0.01775, SPIGOT_RADIUS);
    const shortSpigot = this.cylinder(0.01, SPIGOT_RADIUS);
    this.rotation.Set(0, 0, -Math.SQRT1_2, Math.SQRT1_2);
    const bailShapes = [-1, 1].map(side => this.compound(add => {
      add(barrel, -0.00675 * side, 0, 0, this.rotation);
      add(longSpigot, 0.0379 * side, 0, 0, this.rotation);
      add(shortSpigot, -0.04475 * side, 0, 0, this.rotation);
    }));
    const floor = this.createBody(this.box(85, 0.1, 85), STATIC, j.EMotionType_Static, 0, -0.1, 0, 0.6, 0.15);
    this.setWicketGroup(floor, 6);
    for (const end of ends) {
      const z = end === 'striker' ? WICKET_Z : -WICKET_Z;
      for (const x of [-STUMP_SPACING, 0, STUMP_SPACING]) {
        const stump = this.createBody(stumpShape, WICKET, j.EMotionType_Dynamic, x, WICKET_HEIGHT / 2, z, 0.45, 0.28, 0.34);
        this.wickets[end].stumps.push(stump);
        this.setWicketGroup(stump, this.wickets[end].stumps.length);
        this.targets.set(stump.GetID().GetIndex(), { body: stump, kind: end });
        const mount = new j.ConeConstraintSettings();
        try {
          this.position.Set(x, 0, z);
          mount.mSpace = j.EConstraintSpace_WorldSpace;
          mount.mPoint1 = this.position;
          mount.mPoint2 = this.position;
          this.vec.Set(0, 1, 0);
          mount.mTwistAxis1 = this.vec;
          mount.mTwistAxis2 = this.vec;
          mount.mHalfConeAngle = 85 * Math.PI / 180;
          const constraint = mount.Create(this.interface.sGetFixedToWorldBody(), stump);
          this.constraints.push(constraint);
          this.system.AddConstraint(constraint);
        } finally {
          j.destroy(mount);
        }
      }
      for (let i = 0; i < 2; i++) {
        const bail = this.createBody(bailShapes[i], WICKET, j.EMotionType_Dynamic, (i === 0 ? -1 : 1) * BAIL_X, BAIL_Y, z, 0.5, 0.18, 0.025);
        this.wickets[end].bails.push(bail);
        this.setWicketGroup(bail, i + 4);
        this.targets.set(bail.GetID().GetIndex(), { body: bail, kind: end });
      }
    }
  }

  private createBoundary(): void {
    const j = this.j;
    const oval = (theta: number, offset: number) => {
      const x = Math.sin(theta), z = -Math.cos(theta);
      const scale = Math.hypot(x / BOUNDARY.rx, z / BOUNDARY.rz);
      return { x: BOUNDARY.rx * x + offset * x / BOUNDARY.rx / scale, z: BOUNDARY.rz * z + offset * z / BOUNDARY.rz / scale };
    };
    const rope = this.compound(add => {
      for (let i = 0; i < 96; i++) {
        const a = oval(i * 2 * Math.PI / 96, 0), b = oval((i + 1) * 2 * Math.PI / 96, 0);
        const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
        this.rotation.Set(dz / length * Math.SQRT1_2, 0, -dx / length * Math.SQRT1_2, Math.SQRT1_2);
        add(this.shape(new j.CapsuleShape(length / 2, 0.11)), (a.x + b.x) / 2, 0.11, (a.z + b.z) / 2, this.rotation);
      }
    });
    const boards = this.compound(add => {
      for (let i = 2; i < 62; i++) {
        const a = oval(i * 2 * Math.PI / 64, 3.5), b = oval((i + 1) * 2 * Math.PI / 64, 3.5);
        const c = oval((i + 0.5) * 2 * Math.PI / 64, 3.5);
        const yaw = Math.atan2(a.z - b.z, b.x - a.x) / 2;
        this.rotation.Set(0, Math.sin(yaw), 0, Math.cos(yaw));
        add(this.box((Math.hypot(b.x - a.x, b.z - a.z) - 0.14) / 2, 0.6, 0.1), c.x, 0.6, c.z, this.rotation);
      }
    });
    for (const [kind, shape, friction, restitution] of [['rope', rope, 0.6, 0.28], ['boards', boards, 0.38, 0.48]] as const) {
      const body = this.createBody(shape, STATIC, j.EMotionType_Static, 0, 0, 0, friction, restitution);
      this.setWicketGroup(body, 0);
      this.targets.set(body.GetID().GetIndex(), { body, kind });
    }
  }

  private prepareCast(from: Point, to: Point): Jolt.RShapeCast {
    this.position.Set(from.x, from.y, from.z);
    this.matrix.SetTranslation(this.position);
    this.vec.Set(to.x - from.x, to.y - from.y, to.z - from.z);
    this.collector.Reset();
    // The WASM binding caches the swept shape's starting bounds in the constructor.
    return new this.j.RShapeCast(this.ballShape, this.scale, this.matrix, this.vec);
  }

  private readHit(hit: Jolt.ShapeCastResult): JoltHit {
    const normal = readPoint(hit.mPenetrationAxis);
    const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
    normal.x /= -length; normal.y /= -length; normal.z /= -length;
    return { fraction: hit.mFraction, normal, surface: readPoint(hit.mContactPointOn2) };
  }

  castBall(from: Point, to: Point, includeWickets = true, includeField = true, includeBoundary = true): WorldHit | null {
    this.layers = (includeWickets ? 1 << WICKET : 0) | (includeField ? 1 << FIELDER : 0) | (includeBoundary ? 1 << STATIC : 0);
    const cast = this.prepareCast(from, to);
    try {
      this.query.CastShape(cast, this.castSettings, this.zero, this.collector, this.broadFilter, this.layerFilter, this.bodyFilter, this.shapeFilter);
    } finally { this.j.destroy(cast); }
    if (!this.collector.HadHit()) return null;
    const hit = this.collector.mHit;
    const target = this.targets.get(hit.mBodyID2.GetIndex());
    return target ? { ...this.readHit(hit), target, ballSurface: readPoint(hit.mContactPointOn1) } : null;
  }

  setFielder(f: FielderBody, eligible: boolean): void {
    const body = this.fielders[f.id];
    if (!body) return;
    this.fielderMask[f.id] = Number(eligible);
    if (!eligible) return;
    this.position.Set(f.x, FIELDER_Y, f.z);
    this.bodyInterface.SetPositionAndRotationWhenChanged(body.GetID(), this.position, this.identity, this.j.EActivation_DontActivate);
    this.fielderVx[f.id] = f.vx;
    this.fielderVz[f.id] = f.vz;
  }

  /** The aerodynamics own velocity until contact, then Jolt solves the single CCD manifold. */
  respond(ball: Ball, from: Point, to: Point, hit: WorldHit): boolean {
    const { normal: n, fraction, target } = hit;
    const v = ball.velocity;
    const collider = target.body;
    const fielder = target.fielder;
    const vx = fielder === undefined ? 0 : this.fielderVx[fielder];
    const vz = fielder === undefined ? 0 : this.fielderVz[fielder];
    if ((v.x - vx) * n.x + v.y * n.y + (v.z - vz) * n.z >= 0 && target.kind !== 'bowler' && target.kind !== 'striker') return false;
    this.position.Set(from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction, from.z + (to.z - from.z) * fraction);
    this.vec.Set(v.x - vx, v.y, v.z - vz);
    this.angular.Set(ball.spin.x, ball.spin.y, ball.spin.z);
    this.bodyInterface.SetPositionRotationAndVelocity(this.ball.GetID(), this.position, this.identity, this.vec, this.angular);

    this.vec.Set(-n.x, -n.y, -n.z);
    this.manifold.mWorldSpaceNormal = this.vec;
    this.manifold.mBaseOffset = this.zero;
    const a = this.manifold.mRelativeContactPointsOn1, b = this.manifold.mRelativeContactPointsOn2;
    a.clear(); b.clear();
    this.vec.Set(hit.ballSurface.x, hit.ballSurface.y, hit.ballSurface.z);
    a.push_back(this.vec);
    this.vec.Set(hit.surface.x, hit.surface.y, hit.surface.z);
    b.push_back(this.vec);
    this.contactSettings.mCombinedFriction = Math.sqrt(this.ball.GetFriction() * collider.GetFriction());
    this.contactSettings.mCombinedRestitution = Math.max(this.ball.GetRestitution(), collider.GetRestitution());
    this.interface.sEstimateCollisionResponse(this.ball, collider, this.manifold, this.response, this.contactSettings, 1, 8);
    if (this.response.mContactImpulse.at(0) <= 0) return false;

    // Position at first touch; the next analytic tick resumes the flight.
    ball.position.x = this.position.GetX() + n.x * CONTACT_SLOP;
    ball.position.y = Math.max(BALL_RADIUS, this.position.GetY() + n.y * CONTACT_SLOP);
    ball.position.z = this.position.GetZ() + n.z * CONTACT_SLOP;
    writePoint(v, this.response.mLinearVelocity1);
    v.x += vx; v.z += vz;
    writePoint(ball.spin, this.response.mAngularVelocity1);
    if (v.y > 0.1) ball.grounded = false;
    ball.stopped = false;
    if (target.kind === 'striker' || target.kind === 'bowler') {
      this.bodyInterface.SetLinearAndAngularVelocity(collider.GetID(), this.response.mLinearVelocity2, this.response.mAngularVelocity2);
      this.wicketChanged = true;
      const { stumps, bails } = this.wickets[target.kind];
      const i = stumps.indexOf(collider);
      if (i === 0 || i === 1) this.bodyInterface.ActivateBody(bails[0].GetID());
      if (i === 1 || i === 2) this.bodyInterface.ActivateBody(bails[1].GetID());
    }
    return true;
  }

  /** A simulated keeper/batter removes one bail at the same instant as the rule event. */
  removeBail(end: WicketEnd): void {
    const bail = this.wickets[end].bails[0];
    const p = bail.GetPosition();
    this.position.Set(p.GetX(), p.GetY() + 0.05, p.GetZ() + (end === 'striker' ? 0.035 : -0.035));
    this.bodyInterface.SetPosition(bail.GetID(), this.position, this.j.EActivation_Activate);
    this.vec.Set(-0.018, 0.045, end === 'striker' ? 0.038 : -0.038);
    bail.AddImpulse(this.vec);
    this.wicketChanged = true;
  }

  isWicketMoving(end: WicketEnd): boolean {
    const { stumps, bails } = this.wickets[end];
    return stumps.some(body => body.IsActive()) || bails.some(body => body.IsActive());
  }

  /** Law 29 (physics plan step 7): see wicketDownFromPoses. */
  isWicketDown(end: WicketEnd): boolean {
    const poses = this.getWicketPoses()[end];
    return wicketDownFromPoses(poses, end === 'striker' ? WICKET_Z : -WICKET_Z);
  }

  moveBat(centre: Point, rotation: Quat): void {
    this.position.Set(centre.x, centre.y, centre.z);
    this.rotation.Set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.bodyInterface.MoveKinematic(this.bat.GetID(), this.position, this.rotation, STEP);
  }

  /** Cast the ball in the moving bat's local frame (linear relative travel over this interval). */
  castBat(from: Point, to: Point): JoltHit | null {
    const cast = this.prepareCast(from, to);
    try {
      this.batTarget.CastShape(cast, this.castSettings, this.zero, this.collector, this.shapeFilter);
    } finally { this.j.destroy(cast); }
    return this.collector.HadHit() ? this.readHit(this.collector.mHit) : null;
  }

  step(): void {
    if (this.wicketChanged) {
      for (const end of ends) for (const stump of this.wickets[end].stumps) {
        if (!stump.IsActive()) continue;
        const up = stump.GetRotation().RotateAxisY();
        const tiltX = up.GetX(), tiltY = up.GetY(), tiltZ = up.GetZ();
        // The socket in the turf resists small tilts. A hard strike can overcome it and tip the stump.
        if (tiltY > 0.68) {
          const spin = stump.GetAngularVelocity();
          this.vec.Set(-8 * tiltZ - spin.GetX(), 0, 8 * tiltX - spin.GetZ());
          stump.AddTorque(this.vec);
        }
      }
    }
    this.interface.Step(STEP, 1);
  }

  save(): Jolt.StateRecorderImpl | null {
    if (!this.wicketChanged) return null;
    const recorder = this.saved.pop() ?? this.own(new this.j.StateRecorderImpl());
    recorder.Clear();
    this.system.SaveState(recorder);
    return recorder;
  }

  recycle(state: Jolt.StateRecorderImpl | null): void {
    if (state) this.saved.push(state);
  }

  restore(state: Jolt.StateRecorderImpl | null): void {
    const recorder = state ?? this.initial;
    recorder.Rewind();
    this.system.RestoreState(recorder);
    this.wicketChanged = state !== null;
    this.fielderMask.fill(0);
  }

  get activeWicketBodies(): number {
    let active = 0;
    for (const end of ends) {
      for (const stump of this.wickets[end].stumps) active += Number(stump.IsActive());
      for (const bail of this.wickets[end].bails) active += Number(bail.IsActive());
    }
    return active;
  }

  getWicketPoses(): WicketPoses {
    const pose = (body: Jolt.Body): BodyPose => {
      const position = readPoint(body.GetPosition());
      const q = body.GetRotation();
      return { position, rotation: { x: q.GetX(), y: q.GetY(), z: q.GetZ(), w: q.GetW() } };
    };
    const { striker, bowler } = this.wickets;
    return {
      striker: { stumps: striker.stumps.map(pose), bails: striker.bails.map(pose) },
      bowler: { stumps: bowler.stumps.map(pose), bails: bowler.bails.map(pose) },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const constraint of this.constraints) this.system.RemoveConstraint(constraint);
    for (const { body, added } of this.bodies) {
      if (added) this.bodyInterface.RemoveBody(body.GetID());
      this.bodyInterface.DestroyBody(body.GetID());
    }
    for (let i = this.cleanup.length - 1; i >= 0; i--) this.cleanup[i]();
    this.j.destroy(this.interface);
  }
}
