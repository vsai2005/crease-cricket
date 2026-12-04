import * as THREE from 'three';
import { BALL_RADIUS, CONTACT_Z, LAST_CONTACT_Z } from '../../../packages/cricket/config';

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
  uniform vec3 depth; // near, far, front of ball in view-space metres

  void main() {
    gl_FragColor = texture2D(stadiumColor, screenUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    if (ball.w <= 0.0) return;
    vec2 delta = screenUv * viewport - ball.xy;
    if (max(abs(delta.x), abs(delta.y)) > ball.z + 1.0) return;
    float r = length(delta);
    float edge = max(0.15, 0.5 * fwidth(r));
    float outer = 1.0 - smoothstep(ball.z - edge, ball.z + edge, r);
    if (outer <= 0.0) return;

    float sceneDistance = -perspectiveDepthToViewZ(texture2D(stadiumDepth, screenUv).r, depth.x, depth.y);
    if (sceneDistance + 0.004 < depth.z) return;

    float leatherRadius = ball.z - 1.6;
    float leather = 1.0 - smoothstep(leatherRadius - edge, leatherRadius + edge, r);
    float lightRim = 1.0 - smoothstep(ball.z - 0.9 - edge, ball.z - 0.9 + edge, r);
    float highlight = 1.0 - smoothstep(0.0, 1.4, length(delta / leatherRadius - vec2(-0.30, 0.40)));
    vec3 red = mix(vec3(0.53, 0.055, 0.08), vec3(0.93, 0.24, 0.21), highlight);
    vec3 rim = mix(vec3(0.11, 0.045, 0.05), vec3(1.0, 0.86, 0.72), lightRim);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(rim, red, leather), outer * ball.w);
  }
`;

/** The stadium renders once at its GPU budget. The display pass adds a depth-tested aid in CSS pixels. */
export class BallVisibility {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly viewport = new THREE.Vector2();
  private readonly screenBall = new THREE.Vector4();
  private readonly depth = new THREE.Vector3();
  private readonly viewBall = new THREE.Vector3();
  private readonly displayScene = new THREE.Scene();
  private readonly displayCamera = new THREE.Camera();
  private readonly triangle = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer, antialias: boolean) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
      samples: antialias ? Math.min(4, renderer.capabilities.maxSamples) : 0,
    });
    this.material = new THREE.ShaderMaterial({
      name: 'Ball visibility display pass',
      uniforms: {
        stadiumColor: { value: this.target.texture },
        stadiumDepth: { value: this.target.depthTexture },
        viewport: { value: this.viewport },
        ball: { value: this.screenBall },
        depth: { value: this.depth },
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
  }

  resize(width: number, height: number, stadiumPixelRatio: number) {
    this.viewport.set(width, height);
    this.target.setSize(Math.max(1, Math.floor(width * stadiumPixelRatio)), Math.max(1, Math.floor(height * stadiumPixelRatio)));
    const displayPixelRatio = window.devicePixelRatio;
    if (displayPixelRatio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(displayPixelRatio);
    this.renderer.setSize(width, height);
  }

  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, ballPosition: THREE.Vector3, showAid: boolean) {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    this.screenBall.w = 0;
    if (showAid) this.project(camera, ballPosition);
    renderer.setRenderTarget(null);
    // Keep the stadium's draw statistics when the display pass adds its single triangle.
    const autoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.render(this.displayScene, this.displayCamera);
    renderer.info.autoReset = autoReset;
  }

  private project(camera: THREE.PerspectiveCamera, position: THREE.Vector3) {
    const p = this.viewBall.copy(position).applyMatrix4(camera.matrixWorldInverse);
    const distance = -p.z;
    if (distance <= camera.near + BALL_RADIUS || distance >= camera.far) return;

    // Behind the stumps and across the playable bat path, the 3D ball alone shows the contact edge.
    const strikerDistance = Math.hypot(position.x, position.z - THREE.MathUtils.clamp(position.z, CONTACT_Z, LAST_CONTACT_Z));
    const contactFade = THREE.MathUtils.smoothstep(strikerDistance, 1.8, 4.2);
    if (contactFade === 0) return;

    const physicalRadius = BALL_RADIUS * camera.projectionMatrix.elements[5] * this.viewport.y / (2 * distance);
    const minimumRadius = THREE.MathUtils.clamp(4.5 * this.viewport.x / 828, 4, 5);
    // When the leather itself is large enough, let its geometry and rotating seam come through.
    const fade = contactFade * (1 - THREE.MathUtils.smoothstep(physicalRadius, minimumRadius - 1.6, minimumRadius));
    if (fade === 0) return;

    p.applyMatrix4(camera.projectionMatrix);
    this.screenBall.set((p.x + 1) * this.viewport.x / 2, (p.y + 1) * this.viewport.y / 2, minimumRadius, fade);
    this.depth.set(camera.near, camera.far, distance - BALL_RADIUS);
  }

  dispose() {
    this.target.dispose();
    this.triangle.dispose();
    this.material.dispose();
  }
}
