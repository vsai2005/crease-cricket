/**
 * Graphics V2 (stadium-pitch-ball plan, part 2): a fading trail behind a fast ball, on every tier. A ring buffer of
 * the ball's last TRAIL_POINTS drawn positions (so it bends at the bounce) makes one camera-facing ribbon, built in
 * place on the CPU each frame (no per-frame allocation, one draw call). Strong for most of its length, 0 at the tail: the ball
 * itself is small (ballVisibility.ts), and this is what leads the eye to it. Long enough to show the way from the bowler's hand
 * through the bounce, as mobile cricket games draw it, and about half as wide as the ball, which must stay round in front of
 * it. The white one has a thin dark edge, because the pitch is nearly as pale as the ball. A dark red trail darkens the pitch along the
 * path of the red ball (brightness contrast is what the eye tracks), a white one follows the white ball.
 * Hidden below STREAK_SPEED_MIN. Replaces the Graphics V3 single-quad streak.
 */
import * as THREE from 'three';

export const STREAK_SPEED_MIN = 10; // m/s (~36 km/h): slower balls are easy to follow without it (club pace is ~20 m/s)
export const TRAIL_POINTS = 26;
/** The trail never reaches further back than this (m), whatever the frame rate. */
export const TRAIL_MAX_LENGTH = 11;
/** Places closer together than this (m) are not kept, so the trail is as long on a 120 Hz screen as on a 30 Hz one. */
export const TRAIL_STEP = TRAIL_MAX_LENGTH / (TRAIL_POINTS - 3);
export const HEAD_ALPHA = 0.85;
/** Of the drawn ball's width, beside it and at the tail. */
const WIDTH = { ball: .56, tail: .22 } as const;
/** The white (or red) part of the ribbon's width; the rest is its dark edge. */
const CORE = .72;

const vertex = /* glsl */`
attribute float alpha;
varying float vAlpha;
varying float vSide;
attribute float side;
void main() {
  vAlpha = alpha;
  vSide = side;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const fragment = /* glsl */`
uniform vec3 colour;
uniform float opacity;
uniform float edge;
varying float vAlpha;
varying float vSide;
void main() {
  float s = abs(vSide), core = 1. - smoothstep(.45, ${CORE.toFixed(2)}, s), rim = edge * (1. - smoothstep(${CORE.toFixed(2)}, 1., s));
  gl_FragColor = vec4(mix(vec3(.02, .03, .06), colour, core), opacity * vAlpha * max(core, rim));
}`;

/** Trail opacity for a ball speed (m/s): 0 below the threshold, ramping in over 6 m/s. */
export function streakFor(speed: number): { opacity: number } {
  if (!(speed > STREAK_SPEED_MIN)) return { opacity: 0 };
  return { opacity: Math.min(1, (speed - STREAK_SPEED_MIN) / 6) };
}

export class BallStreak {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly points = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3());
  private count = 0;
  private head = 0;
  private readonly last = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private hasLast = false;
  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly reach = new Float32Array(TRAIL_POINTS); // m from the ball back to each place
  private readonly seg = new THREE.Vector3();
  private readonly toCam = new THREE.Vector3();
  private readonly across = new THREE.Vector3();

  constructor(private readonly radius: number) {
    const g = new THREE.BufferGeometry();
    this.positions = new Float32Array(TRAIL_POINTS * 2 * 3);
    this.alphas = new Float32Array(TRAIL_POINTS * 2);
    const side = new Float32Array(TRAIL_POINTS * 2);
    for (let i = 0; i < TRAIL_POINTS; i++) { side[2 * i] = -1; side[2 * i + 1] = 1; }
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    const index: number[] = [];
    for (let i = 0; i < TRAIL_POINTS - 1; i++) { const a = 2 * i; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setIndex(index);
    const material = new THREE.ShaderMaterial({
      name: 'BallTrail', vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, // winding flips with the motion direction
      uniforms: { opacity: { value: 0 }, edge: { value: 0 }, colour: { value: new THREE.Color(0.32, 0.03, 0.04) } },
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'BallStreak';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** Dark red behind the red ball, white behind the white ball. */
  setColour(white: boolean) {
    this.mesh.material.uniforms.colour.value.setRGB(...(white ? [1, 1, .97] as const : [0.32, 0.03, 0.04] as const));
    this.mesh.material.uniforms.edge.value = white ? .4 : 0;
  }

  /** Call once per frame with the ball's drawn position, the camera and the ball's render scale.
   *  `visible`: the ball is in flight and shown. `strength`: less of it in close-ups, where the ball is big and a trail looks painted on. */
  update(position: THREE.Vector3, dt: number, visible: boolean, camera?: THREE.Camera, scale = 1, strength = 1) {
    if (this.hasLast && dt > 1e-4) this.velocity.subVectors(position, this.last).divideScalar(dt);
    const jumped = this.velocity.lengthSq() > 70 * 70; // a teleport (new delivery, replay cut) is not motion
    this.last.copy(position); this.hasLast = true;
    if (jumped || !visible) this.count = 0;
    const { opacity } = streakFor(jumped ? 0 : this.velocity.length());
    if (visible && dt > 1e-4) {
      // The newest place is always the ball's. It is kept, and a new one begun, once it is a step from the one before.
      const near = this.count > 1 && this.points[this.head].distanceTo(this.points[(this.head - 1 + TRAIL_POINTS) % TRAIL_POINTS]) < TRAIL_STEP;
      if (!near) { this.head = (this.head + 1) % TRAIL_POINTS; this.count = Math.min(TRAIL_POINTS, this.count + 1); }
      this.points[this.head].copy(position);
    }
    this.mesh.visible = visible && opacity > 0 && this.count > 1 && !!camera;
    if (!this.mesh.visible || !camera) return;
    this.mesh.material.uniforms.opacity.value = opacity * strength;
    // Walk back from the ball, stopping at TRAIL_MAX_LENGTH; unused points collapse onto the tail at alpha 0.
    let used = 1;
    this.reach[0] = 0;
    for (; used < this.count && this.reach[used - 1] < TRAIL_MAX_LENGTH; used++) {
      this.reach[used] = this.reach[used - 1] + this.points[(this.head - used + TRAIL_POINTS) % TRAIL_POINTS].distanceTo(this.points[(this.head - used + 1 + TRAIL_POINTS) % TRAIL_POINTS]);
    }
    const width = this.radius * scale / CORE, total = Math.max(1e-6, this.reach[used - 1]);
    const cam = camera.position;
    for (let i = 0; i < used; i++) {
      const p = this.points[(this.head - i + TRAIL_POINTS) % TRAIL_POINTS];
      const next = this.points[(this.head - Math.max(i - 1, 0) + TRAIL_POINTS) % TRAIL_POINTS];
      const prev = this.points[(this.head - Math.min(i + 1, this.count - 1) + TRAIL_POINTS) % TRAIL_POINTS];
      this.seg.subVectors(next, prev);
      if (this.seg.lengthSq() < 1e-10) this.seg.copy(this.velocity);
      this.toCam.subVectors(cam, p);
      this.across.crossVectors(this.seg, this.toCam).normalize();
      const t = this.reach[i] / total, w = width * (WIDTH.ball + (WIDTH.tail - WIDTH.ball) * t);
      for (const s of [0, 1]) {
        const k = (2 * i + s) * 3, sign = s ? 1 : -1;
        this.positions[k] = p.x + this.across.x * w * sign;
        this.positions[k + 1] = p.y + this.across.y * w * sign;
        this.positions[k + 2] = p.z + this.across.z * w * sign;
        this.alphas[2 * i + s] = HEAD_ALPHA * (1 - t * t);
      }
    }
    this.collapse(used);
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
  }

  private collapse(from: number) {
    for (let i = from; i < TRAIL_POINTS; i++) for (const s of [0, 1]) {
      const k = (2 * i + s) * 3, src = (2 * (from - 1) + s) * 3;
      this.positions[k] = this.positions[src]; this.positions[k + 1] = this.positions[src + 1]; this.positions[k + 2] = this.positions[src + 2];
      this.alphas[2 * i + s] = 0;
    }
  }

  /** Forget the trail (after a cut), so the next frame does not draw across the cut. */
  reset() { this.hasLast = false; this.velocity.set(0, 0, 0); this.count = 0; }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
