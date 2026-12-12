/**
 * Graphics V3 step 8: a soft, velocity-aligned streak behind a fast ball (what the eye and a broadcast camera see),
 * on every tier. One camera-facing ribbon (a quad) from the ball back along its screen-space motion, tapering and
 * fading toward the tail. Drawn under the existing ball aids (they stay unchanged). Hidden below SPEED_MIN.
 */
import * as THREE from 'three';

export const STREAK_SPEED_MIN = 14; // m/s (~50 km/h): slower balls are easy to follow without it
/** Streak length = speed x this exposure (s), capped. */
const EXPOSURE = 1 / 30;
const MAX_LENGTH = 2.2;

const vertex = /* glsl */`
attribute float side;  // -1 / +1 across the ribbon
attribute float along; // 0 at the ball, 1 at the tail
uniform vec3 head, tail;
uniform float radius;
varying vec2 vRib;
void main() {
  vec3 p = mix(head, tail, along);
  vec4 hv = viewMatrix * vec4(head, 1.), tv = viewMatrix * vec4(tail, 1.);
  vec3 dir = tv.xyz - hv.xyz;
  vec3 across = normalize(cross(dir, vec3(0., 0., 1.)) + vec3(1e-5, 0., 0.));
  vec4 v = viewMatrix * vec4(p, 1.);
  v.xyz += across * side * radius * mix(1., .35, along);
  vRib = vec2(side, along);
  gl_Position = projectionMatrix * v;
}`;

const fragment = /* glsl */`
uniform float opacity;
uniform vec3 colour;
varying vec2 vRib;
void main() {
  float across = 1. - smoothstep(.2, 1., abs(vRib.x));
  float along = pow(1. - vRib.y, 1.6);
  gl_FragColor = vec4(colour, opacity * across * along);
}`;

/** Streak length (m) and opacity for a ball speed (m/s): 0 below the threshold, ramping in over 6 m/s. */
export function streakFor(speed: number): { length: number; opacity: number } {
  if (!(speed > STREAK_SPEED_MIN)) return { length: 0, opacity: 0 };
  const ramp = Math.min(1, (speed - STREAK_SPEED_MIN) / 6);
  return { length: Math.min(MAX_LENGTH, speed * EXPOSURE), opacity: 0.5 * ramp };
}

export class BallStreak {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly last = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private hasLast = false;

  constructor(radius: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3)); // unused (vertex shader places it)
    g.setAttribute('side', new THREE.Float32BufferAttribute([-1, 1, -1, 1], 1));
    g.setAttribute('along', new THREE.Float32BufferAttribute([0, 0, 1, 1], 1));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    const material = new THREE.ShaderMaterial({
      name: 'BallStreak', vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, // winding flips with the motion direction
      uniforms: { head: { value: new THREE.Vector3() }, tail: { value: new THREE.Vector3() }, radius: { value: radius * 0.9 }, opacity: { value: 0 }, colour: { value: new THREE.Color(1, 0.93, 0.86) } },
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'BallStreak';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** Call once per frame with the ball's drawn position. `visible`: the ball is in flight and shown. */
  update(position: THREE.Vector3, dt: number, visible: boolean, scale = 1) {
    if (this.hasLast && dt > 1e-4) this.velocity.subVectors(position, this.last).divideScalar(dt);
    // A teleport (new delivery, replay cut) is not motion.
    const jumped = this.velocity.lengthSq() > 70 * 70;
    this.last.copy(position); this.hasLast = true;
    const { length, opacity } = streakFor(jumped ? 0 : this.velocity.length());
    this.mesh.visible = visible && opacity > 0;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u.head.value.copy(position);
    u.tail.value.copy(position).addScaledVector(this.velocity, -length * scale / this.velocity.length());
    u.opacity.value = opacity;
  }

  /** Forget the last position (after a cut), so the next frame does not draw a streak across the cut. */
  reset() { this.hasLast = false; this.velocity.set(0, 0, 0); }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
