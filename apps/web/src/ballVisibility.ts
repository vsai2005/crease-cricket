import * as THREE from 'three';
import { pixelRatio } from './render/graphics';
import { BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z } from '../../../packages/cricket/config';
import type { Air } from './render/airLight';
import { WebGLPostChain, type PostChain, type PostTier } from './render/postfx';
import { BALL_COLOURS, BALL_PAINT, BALL_PAINT_UNIFORMS } from './render/ballPaint';

export type BallVisibilityMode = 'natural' | 'enhanced' | 'high';

const fullscreenVertex = /* glsl */`
  varying vec2 screenUv;
  void main() {
    screenUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const displayFragment = /* glsl */`
  #include <common>
  #include <packing>
  varying vec2 screenUv;
  uniform sampler2D stadiumColor;
  uniform sampler2D stadiumDepth;
  uniform vec2 viewport;
  uniform vec3 depth; // near, far, front of ball in view-space metres
  ${BALL_PAINT_UNIFORMS}
  ${BALL_PAINT}

  void main() {
    gl_FragColor = texture2D(stadiumColor, screenUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    if (ball.w <= 0.0) return;
    vec2 delta = screenUv * viewport - ball.xy;
    if (max(abs(delta.x), abs(delta.y)) > ball.z + glow + 1.0 + length(smear)) return;
    vec4 paint = paintBall(delta);
    if (paint.a <= 0.0) return;

    float centerDistance = -perspectiveDepthToViewZ(texture2D(stadiumDepth, ball.xy / viewport).r, depth.x, depth.y);
    float sceneDistance = -perspectiveDepthToViewZ(texture2D(stadiumDepth, screenUv).r, depth.x, depth.y);
    if (min(centerDistance, sceneDistance) + 0.01 < depth.z) return;
    gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - paint.a) + paint.rgb;
  }
`;

// Low (no post chain, no MSAA): the aid is a small quad over the ball, drawn after the stadium into the same framebuffer
// and depth-tested by the hardware at the front of the drawn ball. It replaced a full-screen copy of every frame, which
// cost Low about a fifth of its frame rate at 4x CPU throttle.
const overlayVertex = /* glsl */`
  uniform vec4 ball;
  uniform vec2 viewport;
  uniform float extent;
  uniform float ndcZ;
  varying vec2 delta;
  void main() {
    delta = position.xy * extent;
    gl_Position = vec4((ball.xy + delta) / viewport * 2.0 - 1.0, ndcZ, 1.0);
  }
`;

const overlayFragment = /* glsl */`
  varying vec2 delta;
  ${BALL_PAINT_UNIFORMS}
  ${BALL_PAINT}

  void main() {
    gl_FragColor = paintBall(delta);
    if (gl_FragColor.a <= 0.0) discard;
  }
`;

/** Distance (m) of the ball from the striker's playable contact zone (CONTACT_Z..LAST_CONTACT_Z). */
export function ballCreaseDistance(position: { x: number; z: number }, incoming: boolean): number {
  const creaseDistance = Math.abs(position.z - THREE.MathUtils.clamp(position.z, CONTACT_Z, LAST_CONTACT_Z));
  return incoming ? creaseDistance : Math.hypot(position.x, creaseDistance);
}

/**
 * The drawn ball for one whose leather spans `physicalRadius` CSS px, `creaseDistance` m from the contact zone. At its true
 * size it would be a speck at the bowler's end, so it keeps a readable minimum that grows on the way to the bat and never
 * shrinks. It stays drawn near the bat, where the 3D ball alone was a smudge at the webcam-play resolution, and gives way to
 * the 3D ball only once that is large on screen.
 *
 * `enhanced` (a phone in the hand, a desk): small and sharp. It used to be ten pixels wide on a phone, wider than the
 * bowler's head beside it. What makes it easy to follow is contrast, not size: a bright ball with a thin dark edge
 * (ballPaint.ts), a trail that shows where it came from (ballStreak.ts) and its shadow on the ground.
 * A struck ball often flies straight away from the camera, where its trail is hidden behind it: it stays a little larger.
 * `high` (camera play, two metres from the screen, and whoever asks for it): the large ball.
 */
export function ballAid(physicalRadius: number, creaseDistance: number, mode: Exclude<BallVisibilityMode, 'natural'>, viewportWidth: number, struck = false) {
  const high = mode === 'high', wide = viewportWidth / 828;
  const farMinimum = high ? THREE.MathUtils.clamp(4.9 * wide, 4.6, 6) : THREE.MathUtils.clamp((struck ? 3.4 : 2.7) * wide, 2.6, struck ? 4.2 : 3.4);
  const nearMinimum = high ? Math.max(5.4, farMinimum) : THREE.MathUtils.clamp(3.9 * wide, 3.8, 4.8);
  const far = THREE.MathUtils.smoothstep(creaseDistance, 2.1, 9); // 0 within reach of the bat, 1 well before it
  const minimum = THREE.MathUtils.lerp(nearMinimum, farMinimum, far);
  const radius = Math.max(minimum, physicalRadius);
  const fade = 1 - THREE.MathUtils.smoothstep(physicalRadius, minimum, minimum + 2.5);
  return { radius, fade, glow: high ? 3.6 : 2.2 };
}

/**
 * How the ball is drawn out behind itself (px, from the ball back to where it came from): half of its own movement since the
 * last picture as this camera sees it, at most `most`; none after a jump. The camera's movement is left out: turning with a
 * hit, it pulled the ball out sideways. `was` is where the ball was (m) and is used up.
 */
export function ballSmear(out: THREE.Vector2, camera: THREE.PerspectiveCamera, was: THREE.Vector3, now: { x: number; y: number }, viewport: THREE.Vector2, most: number) {
  if (!(was.applyMatrix4(camera.matrixWorldInverse).z < -camera.near)) return out.set(0, 0); // behind the camera, or not known
  was.applyMatrix4(camera.projectionMatrix);
  out.set((was.x + 1) * viewport.x / 2 - now.x, (was.y + 1) * viewport.y / 2 - now.y).multiplyScalar(.5);
  const length = out.length();
  if (!(length < viewport.x * .25)) return out.set(0, 0);
  return length > most ? out.setLength(most) : out;
}

/** The stadium renders once at its GPU budget. The display pass adds a depth-tested aid in CSS pixels. */
export class BallVisibility {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly maxSamples: number;
  private readonly viewport = new THREE.Vector2();
  private readonly screenBall = new THREE.Vector4();
  private readonly depth = new THREE.Vector3();
  private readonly viewBall = new THREE.Vector3();
  private readonly displayScene = new THREE.Scene();
  private readonly displayCamera = new THREE.Camera();
  private readonly triangle = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly overlayScene = new THREE.Scene();
  private readonly overlay: THREE.ShaderMaterial;
  /** Graphics V3: the post chain (balanced / ultra). While it is on, it replaces this class's MSAA target and display
   * pass; the ball aid is drawn by its BallAidEffect from the same uniforms. */
  private readonly post: PostChain;
  private savedToneMapping: THREE.ToneMapping = THREE.AgXToneMapping;
  private lastDraw = 0;
  /** Graphics V2: the stadium draws the ball mesh larger than the physics ball; the aid measures what is drawn. */
  renderScale = 1;
  /** How much wider than the ball itself it was last drawn (1: the 3D ball alone). The trail behind it is that wide too. */
  drawnScale = 1;
  /** sRGB colours of the drawn ball (ballPaint.ts). */
  private readonly leatherBase = new THREE.Vector3(...BALL_COLOURS.red.base);
  private readonly leatherSpec = new THREE.Vector3(...BALL_COLOURS.red.spec);
  private readonly seamColour = new THREE.Vector3(...BALL_COLOURS.red.seam);
  private readonly surround = new THREE.Vector4(...BALL_COLOURS.red.surround);
  /** Towards the sun (world), and the same and the seam's axle as the camera sees them. */
  readonly toLight = new THREE.Vector3(.4, .8, .45);
  private readonly ballLight = new THREE.Vector3(.4, .6, .7);
  private readonly seamAxis = new THREE.Vector3(1, 0, 0);
  /** Stretch: CSS px from the drawn ball back toward where it came from (capped at 1.5 radii). */
  private readonly smear = new THREE.Vector2();
  /** Where the ball was in the last picture (m), and one more place for the sums. */
  private readonly lastPlace = new THREE.Vector3(NaN, NaN, NaN);
  private readonly tail = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const halfFloat = renderer.extensions.has('EXT_color_buffer_float');
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const samples = (format: number): Int32Array => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
    const depthSamples = samples(gl.DEPTH24_STENCIL8);
    this.maxSamples = Math.max(0, ...samples(halfFloat ? gl.RGBA16F : gl.RGBA8)
      .filter(count => count <= 4 && depthSamples.includes(count)));
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      stencilBuffer: true,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat),
    });
    this.material = new THREE.ShaderMaterial({
      name: 'Ball visibility display pass',
      uniforms: {
        stadiumColor: { value: this.target.texture },
        stadiumDepth: { value: this.target.depthTexture },
        viewport: { value: this.viewport },
        ball: { value: this.screenBall },
        depth: { value: this.depth },
        feather: { value: .55 },
        glow: { value: 0 },
        leatherBase: { value: this.leatherBase },
        leatherSpec: { value: this.leatherSpec },
        seamColour: { value: this.seamColour },
        surround: { value: this.surround },
        ballLight: { value: this.ballLight },
        seamAxis: { value: this.seamAxis },
        smear: { value: this.smear },
      },
      vertexShader: fullscreenVertex,
      fragmentShader: displayFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const screen = new THREE.Mesh(this.triangle, this.material);
    screen.frustumCulled = false;
    this.displayScene.add(screen);
    const u = this.material.uniforms;
    this.overlay = new THREE.ShaderMaterial({
      name: 'Ball visibility overlay',
      uniforms: {
        ball: u.ball, viewport: u.viewport, feather: u.feather, glow: u.glow, smear: u.smear,
        leatherBase: u.leatherBase, leatherSpec: u.leatherSpec, seamColour: u.seamColour, surround: u.surround,
        ballLight: u.ballLight, seamAxis: u.seamAxis, extent: { value: 0 }, ndcZ: { value: 0 },
      },
      vertexShader: overlayVertex,
      fragmentShader: overlayFragment,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.overlay);
    quad.frustumCulled = false;
    this.overlayScene.add(quad);
    this.post = new WebGLPostChain(renderer, {
      viewport: this.viewport, ball: this.screenBall, depth: this.depth,
      glow: this.material.uniforms.glow, feather: this.material.uniforms.feather,
      leatherBase: this.leatherBase, leatherSpec: this.leatherSpec, seamColour: this.seamColour, surround: this.surround,
      ballLight: this.ballLight, seamAxis: this.seamAxis, smear: this.smear,
    }, () => { this.savedToneMapping = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; },
    () => { renderer.toneMapping = this.savedToneMapping; });
  }

  /** The overlay has its own scene, so compiling the stadium alone misses its first use. */
  async prepareOverlay() {
    await this.renderer.compileAsync(this.overlayScene, this.displayCamera);
  }

  /** The drawn ball follows the match ball. */
  setBallColour(white: boolean) {
    const c = BALL_COLOURS[white ? 'white' : 'red'];
    this.leatherBase.set(...c.base); this.leatherSpec.set(...c.spec); this.seamColour.set(...c.seam); this.surround.set(...c.surround);
  }

  /** Post tier (postfx.ts postTierFor). Call resize afterwards. */
  setPostTier(tier: PostTier) { this.post.setTier(tier); }
  setAir(air: Air) { this.post.setAir(air); }
  get postTier(): PostTier { return this.post.tier; }
  /** The stadium is drawn straight to the screen, not into a buffer first. */
  get toScreen() { return this.post.tier === 'off' && this.target.samples === 0; }

  /** Compile the scene's shaders for the target draw() will use, so the first frame does not build them again. */
  async precompile(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.post.tier !== 'off') return this.post.precompile(scene, camera);
    const renderer = this.renderer, before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target.samples > 0 ? this.target : null);
    const work = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(before);
    await work;
  }

  setAntialias(enabled: boolean) {
    const samples = enabled ? this.maxSamples : 0;
    if (this.target.samples === samples) return;
    // Three allocates the multisample attachments when it first binds the target.
    this.target.dispose();
    this.target.samples = samples;
  }

  resize(width: number, height: number, scale: number, mode: BallVisibilityMode) {
    const stadiumPixelRatio = pixelRatio(devicePixelRatio, scale);
    this.viewport.set(width, height);
    // Stadium supplies the shared scale for both the scene and the display pass.
    this.material.uniforms.feather.value = .55 / stadiumPixelRatio;
    if (stadiumPixelRatio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(stadiumPixelRatio);
    this.renderer.setSize(width, height);
    if (this.post.tier !== 'off') {
      this.post.setSize(width, height);
      return;
    }
    if (this.target.samples > 0) {
      this.target.setSize(Math.max(1, Math.floor(width * stadiumPixelRatio)), Math.max(1, Math.floor(height * stadiumPixelRatio)));
    }
  }

  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, ballPosition: THREE.Vector3, mode: BallVisibilityMode, showAid: boolean, incoming: boolean, turn?: THREE.Quaternion) {
    const renderer = this.renderer;
    if (turn) this.seamAxis.set(1, 0, 0).applyQuaternion(turn); // world; project() turns it to the camera
    if (this.post.tier !== 'off') {
      this.screenBall.w = 0;
      if (showAid && mode !== 'natural') this.project(camera, ballPosition, mode, incoming); else this.lastPlace.setScalar(NaN);
      const now = performance.now(), dt = this.lastDraw ? Math.min(.1, (now - this.lastDraw) / 1000) : 1 / 60;
      this.lastDraw = now;
      this.post.render(scene, camera, dt);
      return;
    }
    if (this.target.samples === 0) {
      renderer.render(scene, camera);
      this.screenBall.w = 0;
      if (showAid && mode !== 'natural') this.project(camera, ballPosition, mode, incoming); else this.lastPlace.setScalar(NaN);
      if (this.screenBall.w > 0) this.drawOverlay(camera);
      return;
    }

    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    this.screenBall.w = 0;
    if (showAid && mode !== 'natural') this.project(camera, ballPosition, mode, incoming); else this.lastPlace.setScalar(NaN);
    renderer.setRenderTarget(null);
    // Keep the stadium's draw statistics when the display pass adds its single triangle.
    const autoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.render(this.displayScene, this.displayCamera);
    renderer.info.autoReset = autoReset;
  }

  private drawOverlay(camera: THREE.PerspectiveCamera) {
    const u = this.overlay.uniforms, e = camera.projectionMatrix.elements, front = this.depth.z;
    u.extent.value = this.screenBall.z + this.material.uniforms.glow.value + 1 + this.smear.length() + this.material.uniforms.feather.value;
    u.ndcZ.value = (e[14] - e[10] * front) / front; // clip z / w of a point `front` metres ahead
    const renderer = this.renderer, autoClear = renderer.autoClear, autoReset = renderer.info.autoReset;
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    renderer.render(this.overlayScene, this.displayCamera);
    renderer.autoClear = autoClear;
    renderer.info.autoReset = autoReset;
  }

  private project(camera: THREE.PerspectiveCamera, position: THREE.Vector3, mode: Exclude<BallVisibilityMode, 'natural'>, incoming: boolean) {
    this.drawnScale = this.renderScale;
    const p = this.viewBall.copy(position).applyMatrix4(camera.matrixWorldInverse), tail = this.tail.copy(this.lastPlace);
    this.lastPlace.copy(position);
    const distance = -p.z;
    if (distance <= camera.near + BALL_RADIUS || distance >= camera.far) return;

    const physicalRadius = this.renderScale * BALL_RADIUS * camera.projectionMatrix.elements[5] * this.viewport.y / (2 * distance);
    const aid = ballAid(physicalRadius, ballCreaseDistance(position, incoming), mode, this.viewport.x, !incoming);
    if (aid.fade === 0) return;
    this.drawnScale = this.renderScale * THREE.MathUtils.lerp(1, aid.radius / physicalRadius, aid.fade);
    this.material.uniforms.glow.value = aid.glow;
    this.ballLight.copy(this.toLight).transformDirection(camera.matrixWorldInverse);
    // Seen from the shaded side the ball would lose its shape: the light never goes further round than the rim.
    if (this.ballLight.z < .25) this.ballLight.setZ(.25).normalize();
    this.seamAxis.transformDirection(camera.matrixWorldInverse);

    // The aid is wider than the ball. For a ball on the turf it is lifted to stand on the grass, or its lower half would be
    // hidden by the ground in front of it.
    const wide = BALL_RADIUS * this.renderScale * aid.radius / physicalRadius, lift = Math.max(0, wide * .96 - position.y);
    if (lift > 0) p.copy(position).setY(position.y + lift).applyMatrix4(camera.matrixWorldInverse);
    p.applyMatrix4(camera.projectionMatrix);
    this.screenBall.set((p.x + 1) * this.viewport.x / 2, (p.y + 1) * this.viewport.y / 2, aid.radius, aid.fade);
    ballSmear(this.smear, camera, tail.setY(tail.y + Math.max(0, lift)), this.screenBall, this.viewport, 1.5 * aid.radius);
    // The front of the DRAWN ball (the stadium scales the mesh up to 3x), less 1 cm: at the physical radius the enlarged
    // mesh itself occluded the aid.
    this.depth.set(camera.near, camera.far, Math.max(camera.near, distance - this.renderScale * BALL_RADIUS - .01));
  }

  dispose() {
    this.post.dispose();
    this.target.dispose();
    this.triangle.dispose();
    this.material.dispose();
    this.overlay.dispose();
    (this.overlayScene.children[0] as THREE.Mesh).geometry.dispose();
  }
}
