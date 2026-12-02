import {
  BALL_PHYSICS, BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z, RELEASE_HEIGHT, RELEASE_TIME,
  RELEASE_Z, RULES, STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z,
  type Difficulty,
} from './config';

export type Point = { x: number; y: number; z: number };

export type Ball = {
  position: Point;
  velocity: Point;
  grounded: boolean;
  bounces: number;
};

export type Delivery = {
  origin: Point;
  velocity: Point;
  speed: number;
  contactTime: number;
  lastContactTime: number;
  lateWindow: number;
};

export type WicketCast = (from: Point, to: Point) => number | null;

export const WICKET_CENTER: Readonly<Point> = { x: 0, y: WICKET_HEIGHT / 2, z: WICKET_Z };
// Include the ball radius in the proxy so both backends cast the same swept volume.
export const WICKET_EXTENTS: Readonly<Point> = {
  x: WICKET_WIDTH / 2 + BALL_RADIUS,
  y: WICKET_HEIGHT / 2 + BALL_RADIUS,
  z: 0.014 + BALL_RADIUS,
};
const AXES = ['x', 'y', 'z'] as const;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export type LaunchAngles = {
  /** Horizontal angle in degrees: 0 = toward bowler (-z), positive = off side, negative = leg side. */
  horizontalAngleDeg: number;
  /** Elevation angle in degrees above horizontal. */
  elevationDeg: number;
  /** Launch speed in m/s. */
  speed: number;
};

export function ballAt(position: Point, velocity: Point): Ball {
  return { position: { ...position }, velocity: { ...velocity }, grounded: false, bounces: 0 };
}

export function mixPoint(from: Point, to: Point, fraction: number): Point {
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  };
}

/** Convert horizontal angle (deg), launch elevation (deg), and speed (m/s) into a 3D velocity vector. */
export function launchVelocity(
  horizontalAngleDeg: number,
  elevationDeg: number,
  speed: number,
  lateralSign: 1 | -1 = 1,
): Point {
  const horizontalRad = horizontalAngleDeg * DEG_TO_RAD;
  const elevationRad = elevationDeg * DEG_TO_RAD;
  const horizontalSpeed = Math.cos(elevationRad) * speed;
  return {
    x: Math.sin(horizontalRad) * horizontalSpeed * lateralSign,
    y: Math.sin(elevationRad) * speed,
    z: -Math.cos(horizontalRad) * horizontalSpeed,
  };
}

/** Decompose a 3D velocity vector into horizontal angle (deg), elevation (deg), and speed (m/s). */
export function measureLaunch(velocity: Point, lateralSign: 1 | -1 = 1): LaunchAngles {
  const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
  const speed = Math.hypot(horizontalSpeed, velocity.y);
  return {
    horizontalAngleDeg: Math.atan2(velocity.x * lateralSign, -velocity.z) * RAD_TO_DEG,
    elevationDeg: Math.atan2(velocity.y, horizontalSpeed) * RAD_TO_DEG,
    speed,
  };
}

function moveAirborne(ball: Ball, seconds: number): void {
  const { position, velocity } = ball;
  position.x += velocity.x * seconds;
  position.y += (velocity.y - BALL_PHYSICS.gravity * seconds / 2) * seconds;
  position.z += velocity.z * seconds;
  velocity.y -= BALL_PHYSICS.gravity * seconds;
}

function roll(ball: Ball, seconds: number): void {
  const { position, velocity } = ball;
  const remainingSpeed = Math.exp(-BALL_PHYSICS.groundDrag * seconds);
  const travel = (1 - remainingSpeed) / BALL_PHYSICS.groundDrag;
  position.x += velocity.x * travel;
  position.z += velocity.z * travel;
  velocity.x *= remainingSpeed;
  velocity.z *= remainingSpeed;
}

/** Advance a 120 Hz step or a substep split at release, impact, or bounce. */
export function advanceBall(ball: Ball, seconds: number, onPitch: boolean): Point | null {
  if (seconds <= 0) return null;
  if (ball.grounded) {
    roll(ball, seconds);
    return null;
  }

  const { position, velocity } = ball;
  const altitude = Math.max(0, position.y - BALL_RADIUS);
  const speedAtGround = Math.sqrt(velocity.y ** 2 + 2 * BALL_PHYSICS.gravity * altitude);
  const landing = (velocity.y + speedAtGround) / BALL_PHYSICS.gravity;
  if (landing > seconds) {
    moveAirborne(ball, seconds);
    return null;
  }

  moveAirborne(ball, landing);
  position.y = BALL_RADIUS;
  const bounce = { ...position };
  ball.bounces += 1;
  const friction = onPitch ? BALL_PHYSICS.pitchBounceFriction : BALL_PHYSICS.outfieldBounceFriction;
  velocity.x *= friction;
  velocity.z *= friction;
  velocity.y = speedAtGround * (onPitch ? BALL_PHYSICS.pitchRestitution : BALL_PHYSICS.outfieldRestitution);

  if (velocity.y < BALL_PHYSICS.minHopSpeed) {
    ball.grounded = true;
    velocity.y = 0;
    roll(ball, seconds - landing);
  } else {
    moveAirborne(ball, seconds - landing);
  }
  return bounce;
}

/** Sweep a point through the radius-expanded wicket using segment slabs. */
export const castAnalyticWicket: WicketCast = (from, to) => {
  let entry = 0;
  let exit = 1;
  for (const axis of AXES) {
    const origin = from[axis] - WICKET_CENTER[axis];
    const displacement = to[axis] - from[axis];
    const extent = WICKET_EXTENTS[axis];
    if (displacement === 0) {
      if (Math.abs(origin) > extent) return null;
      continue;
    }
    const a = (-extent - origin) / displacement;
    const b = (extent - origin) / displacement;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return null;
  }
  return entry;
};

export function wicketInRange(from: Point, to: Point): boolean {
  const min = WICKET_Z - WICKET_EXTENTS.z;
  const max = WICKET_Z + WICKET_EXTENTS.z;
  return Math.max(from.z, to.z) >= min && Math.min(from.z, to.z) <= max;
}

export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Vary line across an over so defending a straight delivery and leaving a wide one both matter.
const DELIVERY_LINES = [0, 0.34, -0.27, -0.04, 0.42, 0.04];

export function createDelivery(random: () => number, ballNumber: number, difficulty: Difficulty): Delivery {
  const rule = RULES[difficulty];
  const speed = rule.speed[0] + random() * (rule.speed[1] - rule.speed[0]);
  const origin = { x: -0.29 + random() * 0.18, y: RELEASE_HEIGHT, z: RELEASE_Z };
  const line = DELIVERY_LINES[ballNumber % DELIVERY_LINES.length] + (random() - 0.5) * 0.15;
  const bounceZ = 1.45 + random() * 2.9;
  const pitchTime = (bounceZ - origin.z) / speed;
  const velocity = {
    x: (line - origin.x) * speed / (WICKET_Z - origin.z),
    y: (BALL_RADIUS - origin.y) / pitchTime + BALL_PHYSICS.gravity * pitchTime / 2,
    z: speed,
  };

  // Predict the timing cue with the same physics used by the live ball.
  const prediction = ballAt(origin, velocity);
  let time = RELEASE_TIME;
  let contactTime = RELEASE_TIME;
  let lastContactTime = 0;
  const releaseRemainder = Math.ceil(RELEASE_TIME / STEP) * STEP - RELEASE_TIME;
  let seconds = releaseRemainder || STEP;
  while (prediction.position.z < LAST_CONTACT_Z) {
    const fromZ = prediction.position.z;
    advanceBall(prediction, seconds, true);
    const toZ = prediction.position.z;
    if (fromZ < CONTACT_Z && toZ >= CONTACT_Z) {
      contactTime = time + seconds * (CONTACT_Z - fromZ) / (toZ - fromZ);
    }
    if (toZ >= LAST_CONTACT_Z) {
      lastContactTime = time + seconds * (LAST_CONTACT_Z - fromZ) / (toZ - fromZ);
    }
    time += seconds;
    seconds = STEP;
  }
  return {
    origin, velocity, speed, contactTime, lastContactTime,
    lateWindow: Math.min(rule.late, lastContactTime - contactTime),
  };
}
