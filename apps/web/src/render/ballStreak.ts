/**
 * Graphics V2 (stadium-pitch-ball plan, part 2): a fading trail behind a fast ball, on every tier. A ring buffer of
 * the ball's last TRAIL_POINTS drawn positions (so it bends at the bounce) makes one camera-facing ribbon, built in
 * place on the CPU each frame (no per-frame allocation, one draw call). Strong at the ball, 0 at the tail; as wide as the
 * ball is drawn, tapering to 0: the ball itself is small (ballVisibility.ts), and this is what leads the eye to it. In the ball's colour: a dark red trail darkens the pitch along the
 * path of the red ball (brightness contrast is what the eye tracks), a white one follows the white ball.
 * Hidden below STREAK_SPEED_MIN. Replaces the Graphics V3 single-quad streak.
 */
import * as THREE from 'three';

export const STREAK_SPEED_MIN = 10; // m/s (~36 km/h): slower balls are easy to follow without it (club pace is ~20 m/s)
export const TRAIL_POINTS = 15;
/** The trail never reaches further back than this (m), whatever the frame rate. */
export const TRAIL_MAX_LENGTH = 6.5;
export const HEAD_ALPHA = 0.72;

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
varying float vAlpha;
varying float vSide;
void main() {
  float across = 1. - smoothstep(.45, 1., abs(vSide));
  gl_FragColor = vec4(colour, opacity * vAlpha * across);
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
      uniforms: { opacity: { value: 0 }, colour: { value: new THREE.Color(0.32, 0.03, 0.04) } },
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
  }

  /** Call once per frame with the ball's drawn position, the camera and the ball's render scale.
   *  `visible`: the ball is in flight and shown. */
  update(position: THREE.Vector3, dt: number, visible: boolean, camera?: THREE.Camera, scale = 1) {
    if (this.hasLast && dt > 1e-4) this.velocity.subVectors(position, this.last).divideScalar(dt);
    const jumped = this.velocity.lengthSq() > 70 * 70; // a teleport (new delivery, replay cut) is not motion
    this.last.copy(position); this.hasLast = true;
    if (jumped || !visible) this.count = 0;
    const { opacity } = streakFor(jumped ? 0 : this.velocity.length());
    if (visible && dt > 1e-4) { this.head = (this.head + 1) % TRAIL_POINTS; this.points[this.head].copy(position); this.count = Math.min(TRAIL_POINTS, this.count + 1); }
    this.mesh.visible = visible && opacity > 0 && this.count > 1 && !!camera;
    if (!this.mesh.visible || !camera) return;
    this.mesh.material.uniforms.opacity.value = opacity;
    // Walk back from the ball, stopping at TRAIL_MAX_LENGTH; unused points collapse onto the tail at alpha 0.
    let length = 0, used = 1;
    const width = this.radius * scale;
    const cam = camera.position;
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = this.points[(this.head - i + TRAIL_POINTS) % TRAIL_POINTS];
      if (i > 0) {
        if (i >= this.count || length >= TRAIL_MAX_LENGTH) { this.collapse(i); break; }
        length += p.distanceTo(this.points[(this.head - i + 1 + TRAIL_POINTS) % TRAIL_POINTS]);
        used = i + 1;
      }
      const next = this.points[(this.head - Math.max(i - 1, 0) + TRAIL_POINTS) % TRAIL_POINTS];
      const prev = this.points[(this.head - Math.min(i + 1, this.count - 1) + TRAIL_POINTS) % TRAIL_POINTS];
      this.seg.subVectors(next, prev);
      if (this.seg.lengthSq() < 1e-10) this.seg.copy(this.velocity);
      this.toCam.subVectors(cam, p);
      this.across.crossVectors(this.seg, this.toCam).normalize();
      const t = i / (TRAIL_POINTS - 1);
      const w = width * (1 - t);
      for (const s of [0, 1]) {
        const k = (2 * i + s) * 3, sign = s ? 1 : -1;
        this.positions[k] = p.x + this.across.x * w * sign;
        this.positions[k + 1] = p.y + this.across.y * w * sign;
        this.positions[k + 2] = p.z + this.across.z * w * sign;
        this.alphas[2 * i + s] = HEAD_ALPHA * (1 - t);
      }
    }
    // The fade reaches 0 at the last point actually used.
    for (let i = 0; i < used; i++) { const a = HEAD_ALPHA * (1 - i / Math.max(1, used - 1)); this.alphas[2 * i] = this.alphas[2 * i + 1] = a; }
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
