// Graphics V3 step 2: post-processing chain (pmndrs postprocessing + N8AO), behind a small interface (PostChain) so a
// later WebGPU renderer can supply its own implementation.
//   off      : no composer (low tier, camera play). BallVisibility's own MSAA / display pass draws as before.
//   balanced : RenderPass -> EffectPass(bloom, AgX tone mapping, LUT grade, ball aid) -> EffectPass(SMAA)
//   ultra    : as balanced + N8AO (half resolution) after the RenderPass, SMAA without a second AA stage.
//   Replays look like live play. They had camera motion blur and depth of field on the ball (Graphics V3 step 8), which
//   left the batter and stumps soft in close-ups and cost 13 calls; removed on the owner's request (2026-12-20).
// The renderer itself stays at NoToneMapping while the chain is on (tone mapping happens in the chain).
import * as THREE from 'three';
import { GRADE, toneCurve } from '../stadiumLighting';
import {
  BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, LookupTexture, LUT3DEffect,
  RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

export type PostTier = 'off' | 'balanced' | 'ultra';

/** Shared with BallVisibility: the screen-space ball aid (same uniforms as its display pass). */
export interface BallAidUniforms {
  viewport: THREE.Vector2;   // CSS px
  ball: THREE.Vector4;       // centre (CSS px), radius (CSS px), fade
  rimStyle: THREE.Vector2;   // inner light / outer dark rim widths (CSS px)
  depth: THREE.Vector3;      // near, far, front of the ball (view-space m)
  glow: { value: number };   // halo width (CSS px)
  feather: { value: number };
  leatherBase: THREE.Vector3; // sRGB leather colour and its highlight (red or white ball)
  leatherSpec: THREE.Vector3;
  smear: THREE.Vector2;      // CSS px from the ball back along its screen motion (stretch)
}

/** What the renderer needs from a post chain; implemented below for WebGLRenderer. */
export interface PostChain {
  readonly tier: PostTier;
  setTier(tier: PostTier): void;
  setSize(width: number, height: number): void;
  render(scene: THREE.Scene, camera: THREE.Camera, deltaSeconds: number): void;
  /** Compile the scene's and the passes' shaders for this chain without blocking (load time). */
  precompile(scene: THREE.Scene, camera: THREE.Camera): Promise<void>;
  dispose(): void;
}

export function postTierFor(quality: string, cameraPlay: boolean): PostTier {
  if (cameraPlay || quality === 'low') return 'off';
  return quality === 'ultra' ? 'ultra' : 'balanced';
}

const ballAidFragment = /* glsl */`
uniform vec2 viewport;
uniform vec4 ball;
uniform vec2 rimStyle;
uniform vec3 ballDepth;
uniform float glow;
uniform vec3 leatherBase, leatherSpec;
uniform vec2 smear;
uniform float feather;

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (ball.w <= 0.0) return;
  vec2 delta = uv * viewport - ball.xy;
  // Graphics V2: stretched along its on-screen motion (smear: head to tail, CSS px) instead of motion blur.
  if (max(abs(delta.x), abs(delta.y)) > ball.z + glow + 1.0 + length(smear)) return;
  float smearLength = dot(smear, smear);
  float along = smearLength > 0.0 ? clamp(dot(delta, smear) / smearLength, 0.0, 1.0) : 0.0;
  float r = length(delta - smear * along);
  float edge = feather;
  float outer = 1.0 - smoothstep(ball.z - edge, ball.z + edge, r);
  float halo = glow > 0.0 ? (1.0 - smoothstep(ball.z, ball.z + glow, r)) : 0.0;
  if (outer <= 0.0 && halo <= 0.0) return;
  float centerDistance = -getViewZ(readDepth(ball.xy / viewport));
  float sceneDistance = -getViewZ(depth);
  if (min(centerDistance, sceneDistance) + 0.01 < ballDepth.z) return;
  float leatherRadius = ball.z - rimStyle.x - rimStyle.y;
  float leather = 1.0 - smoothstep(leatherRadius - edge, leatherRadius + edge, r);
  float lightRim = 1.0 - smoothstep(ball.z - rimStyle.y - edge, ball.z - rimStyle.y + edge, r);
  float highlight = 1.0 - smoothstep(0.0, 0.55, length(delta / leatherRadius - vec2(-0.30, 0.40))); // Graphics V2: a small specular spot, not a lit disc
  vec3 red = mix(leatherBase, leatherSpec, highlight);
  vec3 dark = mix(vec3(0.14, 0.047, 0.055), vec3(0.055, 0.018, 0.025), step(1.0, rimStyle.y));
  vec3 light = mix(vec3(0.99, 0.88, 0.76), vec3(1.0, 0.96, 0.86), step(1.0, rimStyle.y));
  vec3 rim = mix(dark, light, lightRim);
  // The chain runs in linear light; the aid's palette was designed in sRGB (BallVisibility display pass).
  outputColor.rgb = mix(outputColor.rgb, toLinear(vec3(1.0, 0.92, 0.38)), halo * halo * 0.65 * ball.w);
  outputColor.rgb = mix(outputColor.rgb, toLinear(mix(rim, red, leather)), outer * ball.w);
}
`;

/** The ball-visibility aid as a depth-aware effect, after tone mapping (display-referred, like the display pass). */
class BallAidEffect extends Effect {
  constructor(u: BallAidUniforms) {
    super('BallAidEffect', ballAidFragment, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['viewport', new THREE.Uniform(u.viewport)], ['ball', new THREE.Uniform(u.ball)],
        ['rimStyle', new THREE.Uniform(u.rimStyle)], ['ballDepth', new THREE.Uniform(u.depth)],
        ['glow', u.glow as THREE.Uniform], ['feather', u.feather as THREE.Uniform],
        ['leatherBase', new THREE.Uniform(u.leatherBase)], ['leatherSpec', new THREE.Uniform(u.leatherSpec)],
        ['smear', new THREE.Uniform(u.smear)],
      ]),
    });
  }
}

/** Gently compress contrast after AgX while preserving the black and white endpoints. */
export function gradeLut(): LookupTexture {
  const lut = LookupTexture.createNeutral(32);
  const data = lut.image.data as Float32Array | Uint8Array;
  const scale = data instanceof Uint8Array ? 255 : 1;
  // Broadcast grade (Sai, 2026-12-19: vivid like modern mobile cricket games, the ball easier to see): a firmer S-curve
  // (darks down, lights up: the dark red ball against the bright pitch) and 15 % more saturation (red against green).
  const curve = (value: number) => value - GRADE.curve * value * (1 - value) * (1 - 2 * value);
  for (let i = 0; i < data.length; i += 4) {
    let r = curve(data[i] / scale), g = curve(data[i + 1] / scale), b = curve(data[i + 2] / scale);
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = l + (r - l) * GRADE.saturation; g = l + (g - l) * GRADE.saturation; b = l + (b - l) * GRADE.saturation;
    data[i] = Math.min(1, Math.max(0, r)) * scale;
    data[i + 1] = Math.min(1, Math.max(0, g)) * scale;
    data[i + 2] = Math.min(1, Math.max(0, b)) * scale;
  }
  lut.needsUpdate = true;
  return lut;
}

export class WebGLPostChain implements PostChain {
  tier: PostTier = 'off';
  private composer?: EffectComposer;
  private renderPass?: RenderPass;
  private ao?: InstanceType<typeof N8AOPostPass>;
  private lut?: LookupTexture;
  private size = { width: 1, height: 1 };
  private bufferMaterials: THREE.Material[] = [];
  private screenMaterials: THREE.Material[] = [];
  private scene?: THREE.Scene;
  private camera?: THREE.Camera;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly aid: BallAidUniforms, private readonly toneMappingOff: () => void, private readonly toneMappingOn: () => void) {}

  setTier(tier: PostTier) {
    if (tier === this.tier) return;
    this.tier = tier;
    this.teardown();
    // The composer switches the renderer's own clearing off for good. Without it the plain renderer drew each picture against
    // the depths of the one before: once the camera left the batter, turf and stands were missing.
    if (tier === 'off') { this.toneMappingOn(); this.renderer.autoClear = true; return; }
    this.toneMappingOff();
  }

  setSize(width: number, height: number) {
    this.size = { width, height };
    this.composer?.setSize(width, height, false);
  }

  private build(scene: THREE.Scene, camera: THREE.Camera) {
    const ultra = this.tier === 'ultra';
    const composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0, stencilBuffer: true /* shadows pressed onto the turf darken once (groundShadow.ts) */ });
    this.renderPass = new RenderPass(scene, camera);
    (this.renderPass as unknown as { clearPass: { setClearFlags(color: boolean, depth: boolean, stencil: boolean): void } }).clearPass.setClearFlags(true, true, true); // the stencil too, or last picture's shadows mask this one's
    composer.addPass(this.renderPass);
    if (ultra) {
      const ao = new N8AOPostPass(scene, camera, this.size.width, this.size.height);
      ao.autosetGamma = false;
      // Graphics V3 step 3: no transparency-aware AO. N8AO hides non-transparent objects for its two transparency passes
      // with `visible = old && material.transparent && ...`; on the merged characters `material` is an array, so that
      // yields `undefined` (not false) and three.js drew every character again (150 extra draw calls on ultra). The
      // scene's only transparent objects (contact shadows, pitch marker, floodlight sprites) write no depth.
      (ao as unknown as { autoDetectTransparency: boolean }).autoDetectTransparency = false; // public field, missing from the typings
      Object.assign(ao.configuration, { transparencyAware: false, halfRes: true, gammaCorrection: false, aoRadius: 1.6, distanceFalloff: 0.6, intensity: 2.2, aoSamples: 8, denoiseSamples: 4, denoiseRadius: 10 });
      composer.addPass(ao);
      this.ao = ao;
    }
    const bloom = new BloomEffect({ luminanceThreshold: 1.05, luminanceSmoothing: 0.18, intensity: 0.25, mipmapBlur: true, radius: 0.42 });
    // A phone-sized view needs half the blur chain (8 -> 4 levels: 15 full-screen passes -> 7).
    if (Math.min(innerWidth, innerHeight) < 500) bloom.mipmapBlurPass.levels = 4;
    const curve = toneCurve();
    const tone = new ToneMappingEffect({ mode: curve === 'neutral' ? ToneMappingMode.NEUTRAL : curve === 'aces' ? ToneMappingMode.ACES_FILMIC : ToneMappingMode.AGX });
    this.lut = gradeLut();
    const lut = new LUT3DEffect(this.lut, { blendFunction: BlendFunction.NORMAL });
    const smaa = new SMAAEffect({ preset: ultra ? SMAAPreset.HIGH : SMAAPreset.MEDIUM });
    const grade = new EffectPass(camera, bloom, tone, lut, new BallAidEffect(this.aid)), last = new EffectPass(camera, smaa);
    composer.addPass(grade);
    composer.addPass(last);
    const blur = bloom.mipmapBlurPass as unknown as { downsamplingMaterial: THREE.Material; upsamplingMaterial: THREE.Material };
    const aa = smaa as unknown as { edgeDetectionPass: { fullscreenMaterial: THREE.Material }; weightsPass: { fullscreenMaterial: THREE.Material } };
    this.bufferMaterials = [bloom.luminancePass.fullscreenMaterial, blur.downsamplingMaterial, blur.upsamplingMaterial,
      grade.fullscreenMaterial, aa.edgeDetectionPass?.fullscreenMaterial, aa.weightsPass?.fullscreenMaterial].filter(m => m instanceof THREE.Material);
    this.screenMaterials = [last.fullscreenMaterial];
    composer.setSize(this.size.width, this.size.height, false);
    this.composer = composer;
    this.scene = scene;
    this.camera = camera;
  }

  /** A shader depends on where it draws: this chain renders the scene into a linear buffer without tone mapping. Compiled for
   * the canvas instead, all of them were built again, one by one, in the first frame (35 programs, a 2 s freeze). */
  async precompile(scene: THREE.Scene, camera: THREE.Camera) {
    if (!this.composer || scene !== this.scene || camera !== this.camera) { this.teardown(); this.build(scene, camera); }
    const renderer = this.renderer, quad = new THREE.PlaneGeometry(2, 2);
    quad.deleteAttribute('normal'); // the passes draw a triangle without normals; with them it is another program
    const buffer = new THREE.Scene(), screen = new THREE.Scene();
    for (const m of this.bufferMaterials) buffer.add(new THREE.Mesh(quad, m));
    for (const m of this.screenMaterials) screen.add(new THREE.Mesh(quad, m));
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.composer!.inputBuffer);
    const work = [renderer.compileAsync(scene, camera), renderer.compileAsync(buffer, camera)];
    renderer.setRenderTarget(null);
    work.push(renderer.compileAsync(screen, camera));
    renderer.setRenderTarget(before);
    await Promise.all(work);
    quad.dispose();
  }

  render(scene: THREE.Scene, camera: THREE.Camera, deltaSeconds: number) {
    if (this.tier === 'off') throw new Error('post chain is off');
    if (!this.composer || scene !== this.scene || camera !== this.camera) { this.teardown(); this.build(scene, camera); }
    // Count the whole frame (scene + every post pass): with autoReset each composer pass would reset the counters.
    this.renderer.info.reset();
    const autoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.composer!.render(deltaSeconds);
    this.renderer.info.autoReset = autoReset;
  }

  private teardown() {
    this.composer?.dispose();
    this.lut?.dispose();
    this.composer = undefined; this.renderPass = undefined; this.ao = undefined; this.lut = undefined;
    this.bufferMaterials = []; this.screenMaterials = [];
    this.scene = undefined; this.camera = undefined;
  }

  dispose() { this.teardown(); }
}
