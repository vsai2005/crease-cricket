import * as THREE from 'three';
import { pixelRatio } from './render/graphics';
import { BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z } from '../../../packages/cricket/config';
import { WebGLPostChain, type PostChain, type PostTier } from './render/postfx';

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
  uniform vec4 ball; // center in CSS pixels, radius in CSS pixels, fade
  uniform vec2 rimStyle; // inner and outer rim widths in CSS pixels
  uniform float feather;
  uniform vec3 depth; // near, far, front of ball in view-space metres
  uniform float glow; // width (CSS px) of a soft warm halo outside the ball; 0 = none
  uniform vec2 smear;
  uniform vec3 leatherBase, leatherSpec; // sRGB: cherry for the red ball, cream for the white ball

  void main() {
    gl_FragColor = texture2D(stadiumColor, screenUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    if (ball.w <= 0.0) return;
    vec2 delta = screenUv * viewport - ball.xy;
    // Graphics V2: stretched along its on-screen motion (smear: head to tail, CSS px) instead of motion blur.
    if (max(abs(delta.x), abs(delta.y)) > ball.z + glow + 1.0 + length(smear)) return;
    float smearLength = dot(smear, smear);
    float along = smearLength > 0.0 ? clamp(dot(delta, smear) / smearLength, 0.0, 1.0) : 0.0;
    float r = length(delta - smear * along);
    float edge = feather;
    float outer = 1.0 - smoothstep(ball.z - edge, ball.z + edge, r);
    float halo = glow > 0.0 ? (1.0 - smoothstep(ball.z, ball.z + glow, r)) : 0.0;
    if (outer <= 0.0 && halo <= 0.0) return;

    float centerDistance = -perspectiveDepthToViewZ(texture2D(stadiumDepth, ball.xy / viewport).r, depth.x, depth.y);
    float sceneDistance = -perspectiveDepthToViewZ(texture2D(stadiumDepth, screenUv).r, depth.x, depth.y);
    if (min(centerDistance, sceneDistance) + 0.01 < depth.z) return;

    float leatherRadius = ball.z - rimStyle.x - rimStyle.y;
    float leather = 1.0 - smoothstep(leatherRadius - edge, leatherRadius + edge, r);
    float lightRim = 1.0 - smoothstep(ball.z - rimStyle.y - edge, ball.z - rimStyle.y + edge, r);
    float highlight = 1.0 - smoothstep(0.0, 0.55, length(delta / leatherRadius - vec2(-0.30, 0.40))); // Graphics V2: a small specular spot, not a lit disc
    vec3 red = mix(leatherBase, leatherSpec, highlight);
    vec3 dark = mix(vec3(0.14, 0.047, 0.055), vec3(0.055, 0.018, 0.025), step(1.0, rimStyle.y));
    vec3 light = mix(vec3(0.99, 0.88, 0.76), vec3(1.0, 0.96, 0.86), step(1.0, rimStyle.y));
    vec3 rim = mix(dark, light, lightRim);
    // Halo first (outside the ball), then the ball itself over it.
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.92, 0.38), halo * halo * 0.65 * ball.w);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(rim, red, leather), outer * ball.w);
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
  uniform vec4 ball;
  uniform vec2 rimStyle;
  uniform float feather;
  uniform float glow;
  uniform vec2 smear;
  uniform vec3 leatherBase, leatherSpec;

  void main() {
    float smearLength = dot(smear, smear);
    float along = smearLength > 0.0 ? clamp(dot(delta, smear) / smearLength, 0.0, 1.0) : 0.0;
    float r = length(delta - smear * along);
    float edge = feather;
    float outer = 1.0 - smoothstep(ball.z - edge, ball.z + edge, r);
    float halo = glow > 0.0 ? (1.0 - smoothstep(ball.z, ball.z + glow, r)) : 0.0;
    if (outer <= 0.0 && halo <= 0.0) discard;
    float leatherRadius = ball.z - rimStyle.x - rimStyle.y;
    float leather = 1.0 - smoothstep(leatherRadius - edge, leatherRadius + edge, r);
    float lightRim = 1.0 - smoothstep(ball.z - rimStyle.y - edge, ball.z - rimStyle.y + edge, r);
    float highlight = 1.0 - smoothstep(0.0, 0.55, length(delta / leatherRadius - vec2(-0.30, 0.40)));
    vec3 red = mix(leatherBase, leatherSpec, highlight);
    vec3 dark = mix(vec3(0.14, 0.047, 0.055), vec3(0.055, 0.018, 0.025), step(1.0, rimStyle.y));
    vec3 light = mix(vec3(0.99, 0.88, 0.76), vec3(1.0, 0.96, 0.86), step(1.0, rimStyle.y));
    vec3 rim = mix(dark, light, lightRim);
    // Same layering as the display pass (halo, then the ball), as premultiplied alpha.
    float a1 = halo * halo * 0.65 * ball.w, a2 = outer * ball.w;
    gl_FragColor = vec4(vec3(1.0, 0.92, 0.38) * a1 * (1.0 - a2) + mix(rim, red, leather) * a2, 1.0 - (1.0 - a1) * (1.0 - a2));
  }
`;

/** Distance (m) of the ball from the striker's playable contact zone (CONTACT_Z..LAST_CONTACT_Z). */
export function ballCreaseDistance(position: { x: number; z: number }, incoming: boolean): number {
  const creaseDistance = Math.abs(position.z - THREE.MathUtils.clamp(position.z, CONTACT_Z, LAST_CONTACT_Z));
  return incoming ? creaseDistance : Math.hypot(position.x, creaseDistance);
}

/**
 * The display-pass aid for a ball whose leather spans `physicalRadius` CSS px, `creaseDistance` m from the contact zone.
 * Far from the bat the aid is enlarged to a readable minimum. Within reach of the bat it shrinks to the TRUE size (the
 * leather radius equals the physical radius; only a thin rim lies outside it), so contact is judged from the real ball,
 * but it stays drawn at display resolution. Playability V4: it used to switch off there, leaving only the 3D ball at
 * the camera-play render scale (a ~1 px smudge at 0.33). It gives way to the 3D ball only when that is large on screen.
 */
export function ballAid(physicalRadius: number, creaseDistance: number, mode: Exclude<BallVisibilityMode, 'natural'>, viewportWidth: number) {
  const high = mode === 'high';
  const minimumRadius = high ? THREE.MathUtils.clamp(6.5 * viewportWidth / 828, 6, 7.5) : THREE.MathUtils.clamp(4.5 * viewportWidth / 828, 4, 5);
  const far = THREE.MathUtils.smoothstep(creaseDistance, 2.1, 4.4); // 0 within reach of the bat, 1 well before it
  // Graphics V2 (stadium-pitch-ball plan, part 2): at least 10 px across at the batter on a phone. This replaces the
  // Playability V4 rule that drew the ball at its true size within reach of the bat.
  const nearMinimum = high ? 5.5 : 5;
  // Rims outside the leather (display shader: rimStyle.x = inner LIGHT ring, rimStyle.y = outer DARK ring; the palette
  // switches at an outer width of 1 px, so each mode keeps its outer width on one side of 1 throughout the flight).
  // Graphics V2 (plan part 3, red ball): a brighter, wider light rim while far, where the dark ball meets the grass.
  const rimLight = THREE.MathUtils.lerp(.6, high ? 1.4 : 1.15, far), rimDark = high ? THREE.MathUtils.lerp(1.0, 1.2, far) : .8;
  const trueRadius = physicalRadius + rimDark + rimLight;
  const radius = Math.max(THREE.MathUtils.lerp(nearMinimum, minimumRadius, far), trueRadius);
  // Far: as before, fade out once the leather alone is large enough to show its seam. Near: keep the crisp true-size
  // ball until the 3D ball is big on screen (radius 7 px and up).
  // The two weights are complementary (far + near = 1), so they add: a max dipped to 0.5 between the zones.
  const farFade = far * (1 - THREE.MathUtils.smoothstep(physicalRadius, minimumRadius - (high ? 2.5 : 1.6), minimumRadius));
  const nearFade = (1 - far) * (1 - THREE.MathUtils.smoothstep(physicalRadius, 5, 7));
  // High visibility (camera play's default): a soft warm halo makes the small red ball findable on the pitch, grass and
  // sightscreen alike (first human test: "hard to watch the ball"). Narrower within reach of the bat.
  const glow = high ? THREE.MathUtils.lerp(3, 4.5, far) : 0;
  return { radius, fade: Math.min(1, farFade + nearFade), rimLight, rimDark, leatherRadius: radius - rimDark - rimLight, glow };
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
  private readonly rimStyle = new THREE.Vector2();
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
  /** sRGB leather colour of the aid and its highlight. */
  private readonly leatherBase = new THREE.Vector3(.46, .018, .028);
  private readonly leatherSpec = new THREE.Vector3(.86, .16, .12);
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
        rimStyle: { value: this.rimStyle },
        feather: { value: .55 },
        glow: { value: 0 },
        leatherBase: { value: this.leatherBase },
        leatherSpec: { value: this.leatherSpec },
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
        ball: u.ball, viewport: u.viewport, rimStyle: u.rimStyle, feather: u.feather, glow: u.glow, smear: u.smear,
        leatherBase: u.leatherBase, leatherSpec: u.leatherSpec, extent: { value: 0 }, ndcZ: { value: 0 },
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
      viewport: this.viewport, ball: this.screenBall, rimStyle: this.rimStyle, depth: this.depth,
      glow: this.material.uniforms.glow, feather: this.material.uniforms.feather,
      leatherBase: this.leatherBase, leatherSpec: this.leatherSpec, smear: this.smear,
    }, () => { this.savedToneMapping = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; },
    () => { renderer.toneMapping = this.savedToneMapping; });
  }

  /** The overlay has its own scene, so compiling the stadium alone misses its first use. */
  async prepareOverlay() {
    await this.renderer.compileAsync(this.overlayScene, this.displayCamera);
  }

  /** The aid follows the match ball: deep cherry (red ball) or cream (white ball). */
  setBallColour(white: boolean) {
    if (white) { this.leatherBase.set(.94, .92, .86); this.leatherSpec.set(1, 1, .98); }
    else { this.leatherBase.set(.46, .018, .028); this.leatherSpec.set(.86, .16, .12); }
  }

  /** Post tier (postfx.ts postTierFor). Call resize afterwards. */
  setPostTier(tier: PostTier) { this.post.setTier(tier); }
  get postTier(): PostTier { return this.post.tier; }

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

  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, ballPosition: THREE.Vector3, mode: BallVisibilityMode, showAid: boolean, incoming: boolean) {
    const renderer = this.renderer;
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
    const p = this.viewBall.copy(position).applyMatrix4(camera.matrixWorldInverse), tail = this.tail.copy(this.lastPlace);
    this.lastPlace.copy(position);
    const distance = -p.z;
    if (distance <= camera.near + BALL_RADIUS || distance >= camera.far) return;

    const physicalRadius = this.renderScale * BALL_RADIUS * camera.projectionMatrix.elements[5] * this.viewport.y / (2 * distance);
    const aid = ballAid(physicalRadius, ballCreaseDistance(position, incoming), mode, this.viewport.x);
    if (aid.fade === 0) return;
    this.rimStyle.set(aid.rimLight, aid.rimDark);
    this.material.uniforms.glow.value = aid.glow;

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
