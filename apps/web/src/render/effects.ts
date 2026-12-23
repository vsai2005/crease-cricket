import * as THREE from 'three';

/**
 * Things that fly for a moment: dust off the pitch, blades and earth off the outfield, splinters, the flames of a six and the fireworks
 * at the end. Every particle is given its start and left alone: where it is follows from the time, in the vertex shader. One draw call
 * for all of them, none when nothing flies.
 */
const ROOM = 3600;
/** What a particle is made of: how it is slowed by the air (1/s), pulled down (m/s2) and shown. */
export const STUFF = { dust: 0, fleck: 1, fire: 2, spark: 3 } as const;
export type Stuff = keyof typeof STUFF;
const DRAG = [3.4, .7, 1.5, 1.15], FALL = [-.12, 9.8, -2.6, 3.4]; // dust and fire rise

export interface Particle { stuff: Stuff; at: THREE.Vector3; way: THREE.Vector3; after?: number; life: number; from: number; to: number; colour: THREE.Color }

const vertex = /* glsl */`
attribute vec4 start, going, shape; attribute vec3 dye;
uniform float now; uniform vec4 drag, fall;
varying vec2 vAt; varying vec3 vDye; varying float vAge, vStuff, vSeed;
void main() {
  float t = now - start.w, age = t / going.w;
  if (t < 0. || age >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  int stuff = int(shape.z + .5);
  float k = drag[stuff], slowed = (1. - exp(-k * t)) / k;
  vec3 at = start.xyz + going.xyz * slowed;
  at.y -= fall[stuff] * (t - slowed) / k;
  at.y = max(at.y, .012);
  vAt = position.xy * 2.; vDye = dye; vAge = age; vStuff = shape.z; vSeed = shape.w;
  float turn = shape.w * 40. + (stuff == 1 ? t * 14. : t * .8) * (shape.w - .5), s = sin(turn), c = cos(turn);
  vec4 seen = modelViewMatrix * vec4(at, 1.);
  seen.xy += mat2(c, s, -s, c) * position.xy * vec2(1., stuff == 1 ? .45 : 1.) * mix(shape.x, shape.y, 1. - (1. - age) * (1. - age));
  gl_Position = projectionMatrix * seen;
}`;
const fragment = /* glsl */`
uniform vec3 daylight;
varying vec2 vAt; varying vec3 vDye; varying float vAge, vStuff, vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
void main() {
  float r = length(vAt); vec4 c;
  if (vStuff < .5) {
    float puff = cloud(vAt * 1.7 + vSeed * 31.) * .65 + cloud(vAt * 4.1 + vSeed * 57.) * .35;
    float a = smoothstep(1., .15, r + .55 * (puff - .5)) * smoothstep(0., .06, vAge) * pow(1. - vAge, 1.6) * .42;
    c = vec4(vDye * daylight * (.75 + .5 * puff) * a, a);
  } else if (vStuff < 1.5) {
    if (max(abs(vAt.x), abs(vAt.y)) > .9) discard;
    float a = 1. - smoothstep(.7, 1., vAge);
    c = vec4(vDye * daylight * a, a);
  } else if (vStuff < 2.5) {
    // Fire: white-yellow where it is young, orange, then a red wisp with smoke in it.
    float lick = cloud(vAt * vec2(1.6, 1.1) + vec2(vSeed * 40., vSeed * 23. - vAge * 3.)) * .7 + cloud(vAt * 3.7 + vSeed * 71.) * .3;
    float heat = smoothstep(1., .0, r + .9 * (lick - .45)) * (1. - vAge) * smoothstep(0., .05, vAge);
    c = vec4(vec3(1.05, .33, .02) * heat + vec3(.95, .70, .14) * heat * heat * heat, heat * .55);
  } else {
    float a = pow(max(0., 1. - r), 2.) * (1. - vAge * vAge) * (.7 + .3 * sin(vAge * 90. + vSeed * 50.));
    c = vec4(vDye * a * 2.6 + a * a * .9, 0.);
  }
  if (c.a + c.r + c.g + c.b < .004) discard;
  // Drawn straight to the screen (Performance), the colour is made ready for it by itself and thinned out after that: a faint puff
  // brightened as if it were solid was a flash of yellow.
  float full = max(c.a, max(c.r, max(c.g, c.b)));
  gl_FragColor = vec4(c.rgb / full, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * full, c.a);
}`;

export class Effects {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private next = 0;
  private last = -1;
  private now = 0;
  private readonly slots: Record<'start' | 'going' | 'shape' | 'dye', THREE.InstancedBufferAttribute>;
  private seed = 5;

  constructor(night: boolean) {
    const g = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index; g.setAttribute('position', plane.attributes.position);
    const slot = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(ROOM * n), n).setUsage(THREE.DynamicDrawUsage);
    this.slots = { start: slot(4), going: slot(4), shape: slot(4), dye: slot(3) };
    for (const [name, attribute] of Object.entries(this.slots)) g.setAttribute(name, attribute);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'Effects', vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      uniforms: { now: { value: 0 }, drag: { value: new THREE.Vector4(...DRAG) }, fall: { value: new THREE.Vector4(...FALL) }, daylight: { value: new THREE.Color(night ? '#cfd6e6' : '#fff3df') } },
    }));
    this.mesh.name = 'Effects'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 3;
  }

  /** 0 to 1, the same in every match. */
  random() { this.seed = this.seed * 16807 % 2147483647; return this.seed / 2147483647; }

  add({ stuff, at, way, after = 0, life, from, to, colour }: Particle) {
    const i = this.next; this.next = (i + 1) % ROOM;
    this.slots.start.setXYZW(i, at.x, at.y, at.z, this.now + after); this.slots.going.setXYZW(i, way.x, way.y, way.z, life);
    this.slots.shape.setXYZW(i, from, to, STUFF[stuff], this.random()); this.slots.dye.setXYZ(i, colour.r, colour.g, colour.b);
    this.last = Math.max(this.last, this.now + after + life);
    this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, i + 1);
    for (const s of Object.values(this.slots)) s.needsUpdate = true;
  }
  update(dt: number) {
    this.now += dt;
    this.mesh.material.uniforms.now.value = this.now;
    this.mesh.visible = this.now < this.last;
    if (!this.mesh.visible) { this.next = 0; this.mesh.geometry.instanceCount = 0; }
  }
  /** How many are given a place; for tests. */
  get flying() { return this.mesh.visible ? this.mesh.geometry.instanceCount : 0; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

const at = new THREE.Vector3(), way = new THREE.Vector3(), PITCH = new THREE.Color('#d9c29a'), EARTH = new THREE.Color('#5b4527'), GRASS = [new THREE.Color('#3f6a1f'), new THREE.Color('#5d8a2c'), new THREE.Color('#2e4d18')], WOOD = new THREE.Color('#d8bd8c');

/** The ball pitches or a boot comes down on the bare pitch: a low puff, drawn out the way the ball goes. `hard`: 0 to 1. */
export function pitchDust(fx: Effects, x: number, z: number, hard: number, alongX = 0, alongZ = 0) {
  for (let i = 0; i < 9 + 9 * hard; i++) {
    const a = fx.random() * 6.283, out = (.25 + .9 * fx.random()) * (.5 + hard);
    fx.add({ stuff: 'dust', at: at.set(x + .05 * Math.cos(a), .03, z + .05 * Math.sin(a)), way: way.set(Math.cos(a) * out + alongX, .35 + 1.3 * fx.random() * (.4 + hard), Math.sin(a) * out + alongZ), life: .45 + .6 * fx.random(), from: .05, to: .22 + .34 * fx.random() * (.6 + hard), colour: PITCH });
  }
  for (let i = 0; i < 7 * hard; i++) { const a = fx.random() * 6.283; fx.add({ stuff: 'fleck', at: at.set(x, .02, z), way: way.set(Math.cos(a) * 1.1 + alongX * 1.6, 1 + 1.6 * fx.random(), Math.sin(a) * 1.1 + alongZ * 1.6), life: .5 + .3 * fx.random(), from: .012, to: .012, colour: PITCH }); }
}
/** The ball or a diving man on the outfield: blades and crumbs of earth. */
export function turfFlecks(fx: Effects, x: number, z: number, hard: number, alongX = 0, alongZ = 0) {
  for (let i = 0; i < 10 + 26 * hard; i++) { const a = fx.random() * 6.283, out = .4 + 1.5 * fx.random(); fx.add({ stuff: 'fleck', at: at.set(x + .12 * Math.cos(a), .03, z + .12 * Math.sin(a)), way: way.set(Math.cos(a) * out + alongX, .9 + 2.3 * fx.random() * (.5 + hard), Math.sin(a) * out + alongZ), life: .45 + .45 * fx.random(), from: .014 + .016 * fx.random(), to: .02, colour: i % 5 === 0 ? EARTH : GRASS[i % 3] }); }
}
/** The wicket is broken: splinters of light wood and the dust it stood in. */
export function splinters(fx: Effects, z: number, onward: number) {
  pitchDust(fx, 0, z, .5, 0, onward * .6);
  for (let i = 0; i < 14; i++) { const a = fx.random() * 6.283; fx.add({ stuff: 'fleck', at: at.set(-.1 + .2 * fx.random(), .55 + .15 * fx.random(), z), way: way.set(Math.cos(a) * 1.5, 1.2 + 2 * fx.random(), Math.sin(a) * 1.2 + onward * 2), life: .5 + .4 * fx.random(), from: .016, to: .016, colour: WOOD }); }
}
/** Flames shoot up behind the boundary, three times. `places`: x, z of each burner. */
export function flames(fx: Effects, places: readonly (readonly [number, number])[]) {
  for (const [x, z] of places) for (let shot = 0; shot < 3; shot++) for (let i = 0; i < 40; i++) {
    const wide = .8, up = 17 + 7 * fx.random();
    fx.add({ stuff: 'fire', at: at.set(x, 1.1, z), way: way.set((fx.random() - .5) * wide * 2, up, (fx.random() - .5) * wide * 2), after: shot * .62 + .26 * fx.random(), life: .5 + .4 * fx.random(), from: 1.1, to: 3.4 + 1.4 * fx.random(), colour: WOOD });
  }
}
/** Shells over the stands: \`count\` of them, a few a second. */
export function fireworks(fx: Effects, count = 14) {
  const colours = ['#ffd34a', '#ff5a3c', '#5aa2ff', '#7dffb0', '#ff7de0', '#ffffff'].map(c => new THREE.Color(c));
  for (let s = 0; s < count; s++) {
    const a = fx.random() * 6.283, centre = new THREE.Vector3(Math.cos(a) * 92, 62 + 22 * fx.random(), Math.sin(a) * 92), colour = colours[Math.floor(fx.random() * 6)], after = s * .42 + .3 * fx.random(), fast = 13 + 7 * fx.random();
    for (let i = 0; i < 58; i++) {
      const u = 2 * fx.random() - 1, b = fx.random() * 6.283, r = Math.sqrt(1 - u * u), v = fast * (.85 + .15 * fx.random()), life = 1.4 + .8 * fx.random();
      // Each star drags three fainter ones behind it on the same way: its tail.
      for (let tail = 0; tail < 4; tail++) fx.add({ stuff: 'spark', at: centre, way: way.set(r * Math.cos(b) * v, u * v + 2, r * Math.sin(b) * v), after: after + tail * .055, life: life - tail * .1, from: 2.5 - .45 * tail, to: 1.3 - .25 * tail, colour });
    }
  }
}

/** Stumps and bails with lights inside, as in evening matches: they flash red the moment the wicket is broken. */
export const WICKET_FLASH = 2.6;
export class WicketLights {
  readonly group = new THREE.Group();
  private readonly light = new THREE.MeshBasicMaterial({ name: 'WicketLight', color: '#ffffff' });
  private readonly glows: { part: THREE.Mesh; glow: THREE.Mesh }[] = [];
  private age = Infinity;
  constructor(stumps: readonly THREE.Object3D[], bails: readonly THREE.Object3D[]) {
    this.light.onBeforeCompile = shader => { shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * .0022;'); };
    for (const o of [...stumps, ...bails]) {
      let part: THREE.Mesh | undefined; o.traverse(m => { if (!part && m instanceof THREE.Mesh) part = m; });
      if (!part) continue;
      const glow = new THREE.Mesh(part.geometry, this.light); // a skin of light on the wood
      glow.name = 'WicketLight'; glow.matrixAutoUpdate = glow.castShadow = glow.receiveShadow = false; glow.frustumCulled = false;
      this.glows.push({ part, glow }); this.group.add(glow);
    }
    this.group.visible = false;
  }
  flash() { this.age = 0; }
  dark() { this.age = Infinity; this.group.visible = false; }
  /** 0 dark to 1 lit: quick double flashes that slow down. */
  static level(age: number): number { return age >= 0 && age < WICKET_FLASH && Math.sin(age * (26 - 4.5 * age)) > -.25 ? 1 - .35 * age / WICKET_FLASH : 0; }
  update(dt: number) {
    this.age += dt;
    const level = WicketLights.level(this.age);
    this.group.visible = level > 0;
    if (!level) return;
    this.light.color.setRGB(1.05 * level, .004, .004); // brighter, the picture's tone curve would turn it pink
    for (const { part, glow } of this.glows) { part.updateWorldMatrix(true, false); glow.matrix.copy(part.matrixWorld); }
  }
  dispose() { this.light.dispose(); }
}
