import {
  BALL_PHYSICS, BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z, RELEASE_HEIGHT, RELEASE_TIME,
  RELEASE_Z, RULES, STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z,
  type Difficulty,
} from './config';

export const DELIVERY_TYPES = ['inswing', 'outswing', 'seam', 'straight'] as const;
export type DeliveryType = typeof DELIVERY_TYPES[number];

export type Point = { x: number; y: number; z: number };

export type Ball = {
  position: Point;
  velocity: Point;
  grounded: boolean;
  bounces: number;
  swing: number;
  pitchDeviation: number;
};

export type Delivery = {
  origin: Point;
  velocity: Point;
  speed: number;
  contactTime: number;
  lastContactTime: number;
  lateWindow: number;
  type: DeliveryType;
  swing: number;
  pitchDeviation: number;
};

export type WicketCast = (from: Point, to: Point) => number | null;

export const WICKET_CENTER: Readonly<Point> = { x: 0, y: WICKET_HEIGHT / 2, z: WICKET_Z };
// Include the ball radius in the proxy so both backends cast the same swept volume.
export const WICKET_EXTENTS: Readonly<Point> = {
  x: WICKET_WIDTH / 2 + BALL_RADIUS,
  y: WICKET_HEIGHT / 2 + BALL_RADIUS,
  z: 0.014 + BALL_RADIUS,
};
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const BALL_AREA = Math.PI * BALL_RADIUS * BALL_RADIUS;
const SWING_FACTOR = (BALL_PHYSICS.airDensity * BALL_AREA) / (2 * BALL_PHYSICS.mass);
const DRAG_FACTOR = SWING_FACTOR * BALL_PHYSICS.dragCoefficient;
const STEP_ROLL_DECAY = Math.exp(-BALL_PHYSICS.groundDrag * STEP);
const STEP_ROLL_TRAVEL = (1 - STEP_ROLL_DECAY) / BALL_PHYSICS.groundDrag;

export type LaunchAngles = {
  /** Horizontal angle in degrees: 0 = toward bowler (-z), positive = off side, negative = leg side. */
  horizontalAngleDeg: number;
  /** Elevation angle in degrees above horizontal. */
  elevationDeg: number;
  /** Launch speed in m/s. */
  speed: number;
};

export function copyPoint(out: Point, source: Point): Point {
  out.x = source.x;
  out.y = source.y;
  out.z = source.z;
  return out;
}

export function resetBall(
  ball: Ball,
  position: Point,
  velocity: Point,
  swing = 0,
  pitchDeviation = 0,
): Ball {
  copyPoint(ball.position, position);
  copyPoint(ball.velocity, velocity);
  ball.grounded = false;
  ball.bounces = 0;
  ball.swing = swing;
  ball.pitchDeviation = pitchDeviation;
  return ball;
}

export function ballAt(
  position: Point,
  velocity: Point,
  swing = 0,
  pitchDeviation = 0,
): Ball {
  return {
    position: { ...position },
    velocity: { ...velocity },
    grounded: false,
    bounces: 0,
    swing,
    pitchDeviation,
  };
}

export function mixPointInto(out: Point, from: Point, to: Point, fraction: number): Point {
  out.x = from.x + (to.x - from.x) * fraction;
  out.y = from.y + (to.y - from.y) * fraction;
  out.z = from.z + (to.z - from.z) * fraction;
  return out;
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
  out?: Point,
): Point {
  const horizontalRad = horizontalAngleDeg * DEG_TO_RAD;
  const elevationRad = elevationDeg * DEG_TO_RAD;
  const horizontalSpeed = Math.cos(elevationRad) * speed;
  const x = Math.sin(horizontalRad) * horizontalSpeed * lateralSign;
  const y = Math.sin(elevationRad) * speed;
  const z = -Math.cos(horizontalRad) * horizontalSpeed;
  if (out) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  }
  return { x, y, z };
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
  const vx0 = velocity.x;
  const vy0 = velocity.y;
  const vz0 = velocity.z;
  const swingTerm = ball.bounces === 0 ? SWING_FACTOR * ball.swing : 0;

  const speed0 = Math.hypot(vx0, vy0, vz0);
  const drag0 = -DRAG_FACTOR * speed0;
  const ax0 = drag0 * vx0 + swingTerm * speed0 * speed0;
  const ay0 = drag0 * vy0 - BALL_PHYSICS.gravity;
  const az0 = drag0 * vz0;

  const half = seconds * 0.5;
  const midVx = vx0 + ax0 * half;
  const midVy = vy0 + ay0 * half;
  const midVz = vz0 + az0 * half;

  const midSpeed = Math.hypot(midVx, midVy, midVz);
  const midDrag = -DRAG_FACTOR * midSpeed;
  const ax1 = midDrag * midVx + swingTerm * midSpeed * midSpeed;
  const ay1 = midDrag * midVy - BALL_PHYSICS.gravity;
  const az1 = midDrag * midVz;

  position.x += midVx * seconds;
  position.y += midVy * seconds;
  position.z += midVz * seconds;
  velocity.x = vx0 + ax1 * seconds;
  velocity.y = vy0 + ay1 * seconds;
  velocity.z = vz0 + az1 * seconds;
}

function roll(ball: Ball, seconds: number): void {
  const { position, velocity } = ball;
  const remainingSpeed = seconds === STEP ? STEP_ROLL_DECAY : Math.exp(-BALL_PHYSICS.groundDrag * seconds);
  const travel = seconds === STEP ? STEP_ROLL_TRAVEL : (1 - remainingSpeed) / BALL_PHYSICS.groundDrag;
  position.x += velocity.x * travel;
  position.z += velocity.z * travel;
  velocity.x *= remainingSpeed;
  velocity.z *= remainingSpeed;
}

/** Advance a 120 Hz step or a substep split at release, impact, or bounce. */
export function advanceBall(ball: Ball, seconds: number, onPitch: boolean, bounceOut?: Point): Point | null {
  if (seconds <= 0) return null;
  if (ball.grounded) {
    roll(ball, seconds);
    return null;
  }

  const { position, velocity } = ball;
  const x0 = position.x;
  const y0 = position.y;
  const z0 = position.z;
  const vx0 = velocity.x;
  const vy0 = velocity.y;
  const vz0 = velocity.z;

  moveAirborne(ball, seconds);
  if (position.y > BALL_RADIUS) {
    return null;
  }

  const ay = (velocity.y - vy0) / seconds;
  position.x = x0;
  position.y = y0;
  position.z = z0;
  velocity.x = vx0;
  velocity.y = vy0;
  velocity.z = vz0;

  const altitude = Math.max(0, y0 - BALL_RADIUS);
  let landing: number;
  if (altitude === 0 && vy0 <= 0) {
    landing = 0;
  } else if (ay < -1e-6) {
    const discriminant = Math.max(0, vy0 * vy0 - 2 * ay * altitude);
    landing = Math.min(seconds, Math.max(0, (vy0 + Math.sqrt(discriminant)) / (-ay)));
  } else {
    landing = vy0 < 0 ? Math.min(seconds, Math.max(0, -altitude / vy0)) : seconds;
  }

  if (landing > 0) {
    moveAirborne(ball, landing);
  }
  position.y = BALL_RADIUS;
  const bounce = bounceOut
    ? copyPoint(bounceOut, position)
    : { x: position.x, y: position.y, z: position.z };
  ball.bounces += 1;

  const friction = onPitch ? BALL_PHYSICS.pitchBounceFriction : BALL_PHYSICS.outfieldBounceFriction;
  const restitution = onPitch ? BALL_PHYSICS.pitchRestitution : BALL_PHYSICS.outfieldRestitution;
  const impactSpeed = Math.max(0, -velocity.y);
  velocity.x *= friction;
  velocity.z *= friction;
  if (onPitch && ball.bounces === 1) {
    velocity.x += ball.pitchDeviation;
  }
  velocity.y = impactSpeed * restitution;

  const remaining = seconds - landing;
  if (velocity.y < BALL_PHYSICS.minHopSpeed) {
    ball.grounded = true;
    velocity.y = 0;
    if (remaining > 0) roll(ball, remaining);
  } else if (remaining > 0) {
    moveAirborne(ball, remaining);
    if (position.y < BALL_RADIUS) {
      position.y = BALL_RADIUS;
    }
  }
  return bounce;
}

/** Sweep a point through the radius-expanded wicket using segment slabs. */
export const castAnalyticWicket: WicketCast = (from, to) => {
  let entry = 0;
  let exit = 1;

  const ox = from.x - WICKET_CENTER.x;
  const dx = to.x - from.x;
  const ex = WICKET_EXTENTS.x;
  if (dx === 0) {
    if (Math.abs(ox) > ex) return null;
  } else {
    const a = (-ex - ox) / dx;
    const b = (ex - ox) / dx;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return null;
  }

  const oy = from.y - WICKET_CENTER.y;
  const dy = to.y - from.y;
  const ey = WICKET_EXTENTS.y;
  if (dy === 0) {
    if (Math.abs(oy) > ey) return null;
  } else {
    const a = (-ey - oy) / dy;
    const b = (ey - oy) / dy;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return null;
  }

  const oz = from.z - WICKET_CENTER.z;
  const dz = to.z - from.z;
  const ez = WICKET_EXTENTS.z;
  if (dz === 0) {
    if (Math.abs(oz) > ez) return null;
  } else {
    const a = (-ez - oz) / dz;
    const b = (ez - oz) / dz;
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

const MOVEMENT_SCRATCH = { swing: 0, pitchDeviation: 0 };
const SIM_BALL: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
const SIM_BOUNCE: Point = { x: 0, y: 0, z: 0 };
const SIM_RESULT = { contactTime: 0, lastContactTime: 0, wicketX: 0 };

function sampleDeliveryMovement(
  type: DeliveryType,
  random: () => number,
): { swing: number; pitchDeviation: number } {
  switch (type) {
    case 'inswing':
      MOVEMENT_SCRATCH.swing = -(0.1 + random() * 0.14);
      MOVEMENT_SCRATCH.pitchDeviation = -0.25 + random() * 0.4;
      return MOVEMENT_SCRATCH;
    case 'outswing':
      MOVEMENT_SCRATCH.swing = 0.1 + random() * 0.14;
      MOVEMENT_SCRATCH.pitchDeviation = -0.15 + random() * 0.4;
      return MOVEMENT_SCRATCH;
    case 'seam': {
      const direction = random() < 0.5 ? -1 : 1;
      MOVEMENT_SCRATCH.swing = (random() - 0.5) * 0.12;
      MOVEMENT_SCRATCH.pitchDeviation = direction * (0.3 + random() * 0.4);
      return MOVEMENT_SCRATCH;
    }
    case 'straight':
      MOVEMENT_SCRATCH.swing = (random() - 0.5) * 0.1;
      MOVEMENT_SCRATCH.pitchDeviation = (random() - 0.5) * 0.36;
      return MOVEMENT_SCRATCH;
  }
}

function simulateDelivery(
  origin: Point,
  velocity: Point,
  swing: number,
  pitchDeviation: number,
): { contactTime: number; lastContactTime: number; wicketX: number } {
  const prediction = resetBall(SIM_BALL, origin, velocity, swing, pitchDeviation);
  let time = RELEASE_TIME;
  let contactTime = RELEASE_TIME;
  let lastContactTime = RELEASE_TIME;
  let wicketX = origin.x;
  const releaseRemainder = Math.ceil(RELEASE_TIME / STEP) * STEP - RELEASE_TIME;
  let seconds = releaseRemainder || STEP;

  while (prediction.position.z < WICKET_Z && time < RELEASE_TIME + 5) {
    const fromX = prediction.position.x;
    const fromZ = prediction.position.z;
    advanceBall(prediction, seconds, true, SIM_BOUNCE);
    const toX = prediction.position.x;
    const toZ = prediction.position.z;
    if (toZ > fromZ) {
      if (fromZ < CONTACT_Z && toZ >= CONTACT_Z) {
        contactTime = time + seconds * (CONTACT_Z - fromZ) / (toZ - fromZ);
      }
      if (fromZ < LAST_CONTACT_Z && toZ >= LAST_CONTACT_Z) {
        lastContactTime = time + seconds * (LAST_CONTACT_Z - fromZ) / (toZ - fromZ);
      }
      if (toZ >= WICKET_Z) {
        wicketX = fromX + (toX - fromX) * (WICKET_Z - fromZ) / (toZ - fromZ);
      }
    }
    time += seconds;
    seconds = STEP;
  }

  SIM_RESULT.contactTime = contactTime;
  SIM_RESULT.lastContactTime = lastContactTime;
  SIM_RESULT.wicketX = wicketX;
  return SIM_RESULT;
}

export function createDelivery(
  random: () => number,
  ballNumber: number,
  difficulty: Difficulty,
  out?: Delivery,
): Delivery {
  const rule = RULES[difficulty];
  const speed = rule.speed[0] + random() * (rule.speed[1] - rule.speed[0]);
  const originX = -0.29 + random() * 0.18;
  const origin = out ? out.origin : { x: originX, y: RELEASE_HEIGHT, z: RELEASE_Z };
  if (out) {
    origin.x = originX;
    origin.y = RELEASE_HEIGHT;
    origin.z = RELEASE_Z;
  }
  const line = DELIVERY_LINES[ballNumber % DELIVERY_LINES.length] + (random() - 0.5) * 0.15;
  const bounceZ = 1.45 + random() * 2.9;
  const type = DELIVERY_TYPES[Math.floor(random() * DELIVERY_TYPES.length)];
  const { swing, pitchDeviation } = sampleDeliveryMovement(type, random);

  const pitchTime = (bounceZ - origin.z) / speed;
  const postBounceTime = (WICKET_Z - bounceZ) / (speed * BALL_PHYSICS.pitchBounceFriction);
  const effectiveTime = pitchTime + BALL_PHYSICS.pitchBounceFriction * postBounceTime;
  const vx = (line - origin.x) / effectiveTime;
  const vy = (BALL_RADIUS - origin.y) / pitchTime + BALL_PHYSICS.gravity * pitchTime / 2;
  const velocity = out ? out.velocity : { x: vx, y: vy, z: speed };
  if (out) {
    velocity.x = vx;
    velocity.y = vy;
    velocity.z = speed;
  }

  // Probe and compensate release line for drag, swing, and seam deviation, then predict timing cues.
  const probe = simulateDelivery(origin, velocity, swing, pitchDeviation);
  velocity.x += (line - probe.wicketX) / effectiveTime;
  const { contactTime, lastContactTime } = simulateDelivery(origin, velocity, swing, pitchDeviation);
  const lateWindow = Math.min(rule.late, lastContactTime - contactTime);

  if (out) {
    out.speed = speed;
    out.contactTime = contactTime;
    out.lastContactTime = lastContactTime;
    out.lateWindow = lateWindow;
    out.type = type;
    out.swing = swing;
    out.pitchDeviation = pitchDeviation;
    return out;
  }

  return {
    origin,
    velocity,
    speed,
    contactTime,
    lastContactTime,
    lateWindow,
    type,
    swing,
    pitchDeviation,
  };
}
