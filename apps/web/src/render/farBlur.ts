import * as THREE from 'three';

/**
 * The long lens of a television close-up: whoever the camera looks at is sharp, the stands behind are soft.
 *
 * Everything far away (stands, crowd, boards, sky, the men in the distance) is on a layer of its own. In a close-up that
 * layer is drawn first, at a third of the size, and blurred; then the near things are drawn at full size with the blurred picture
 * behind them. The turf is in both, and melts from one into the other with distance, so there is no edge on the ground.
 * Drawing the stands small pays for the blur almost entirely (measured: 0.4 to 0.9 ms more for a picture of 20 to 37 ms).
 * Outside close-ups nothing is done at all: in play the whole ground has to be read.
 */
export const FAR_LAYER = 3;
const NEAR = 1, FAR = 1 << FAR_LAYER; // layer masks
/** The turf is sharp up to this far behind the subject (m), and wholly the blurred picture from the second number on. */
export const MELT = [4, 10] as const;
/** Radius of the blur as a share of the picture's height. */
const RADIUS = .011;
/** The far things are drawn this many times smaller than the screen. */
const SHRINK = 3;

export const FAR_THINGS = /^(stadium_batch|PhoneShell|CrowdPeople|Crowd|LateSky|Ribbon|FloodlightGlow|BigScreen|PhoneTorches|StandSigns|Sky)/;
/** Things that stand round the ground, by name; the turf and the pitch are part of the stadium's file but lie under the players. */
export function isFar(o: THREE.Object3D): boolean {
  const material = o instanceof THREE.Mesh && !Array.isArray(o.material) ? (o.material as THREE.Material).name : '';
  return FAR_THINGS.test(o.name) && !/Grass|Pitch|PhoneTurf/.test(material);
}

const corner = 'void main() { gl_Position = vec4(position.xy, FAR_Z, 1.); }';
/** `taps` points spread evenly over a disc (a sunflower's seeds), written out: a phone compiles that faster than a loop. */
const seeds = (taps: number) => Array.from({ length: taps }, (_, i) => { const r = Math.sqrt((i + .5) / taps), a = i * 2.39996; return `vec2(${(r * Math.cos(a)).toFixed(4)}, ${(r * Math.sin(a)).toFixed(4)})`; });
const disc = (taps: number) => /* glsl */`
  uniform sampler2D picture;
  uniform vec2 texel; // of the picture that is written
  uniform vec2 reach; // radius of the disc, in the picture's own measure
  void main() {
    vec2 at = gl_FragCoord.xy * texel;
    vec3 sum = ${seeds(taps).map(seed => `texture2D(picture, at + reach * ${seed}).rgb`).join('\n      + ')};
    gl_FragColor = vec4(sum / ${taps}., 1.);
  }`;

export class FarBlur {
  /** 0 nothing is done, 1 the full blur. */
  strength = 0;
  /** Distance of the subject from the camera (m). */
  private focus = 8;
  private readonly uniforms = {
    farPicture: { value: null as THREE.Texture | null }, farTexel: { value: new THREE.Vector2(1, 1) },
    farMelt: { value: new THREE.Vector3(1, 2, 0) }, // from, to (m), on
  };
  private targets?: { linear: boolean; sharp: THREE.WebGLRenderTarget; half: THREE.WebGLRenderTarget; soft: THREE.WebGLRenderTarget };
  private readonly size = new THREE.Vector2();
  private readonly passes = [disc(12), disc(7)].map(fragmentShader => new THREE.ShaderMaterial({
    name: 'FarBlur', vertexShader: corner, fragmentShader, defines: { FAR_Z: '0.' }, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { picture: { value: null }, texel: { value: new THREE.Vector2() }, reach: { value: new THREE.Vector2() } },
  }));
  private readonly sheet: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flat = new THREE.Camera();
  /** The blurred picture behind the near things: painted last, and only where nothing stands before it. */
  private readonly backdrop: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly moved = new Set<THREE.Object3D>();
  private sorted = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    const cover = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.sheet = new THREE.Mesh(cover, this.passes[0]);
    this.backdrop = new THREE.Mesh(cover, new THREE.ShaderMaterial({
      name: 'FarBackdrop', vertexShader: corner, defines: { FAR_Z: '.9999999' }, depthWrite: false, toneMapped: false, uniforms: this.uniforms,
      fragmentShader: 'uniform sampler2D farPicture; uniform vec2 farTexel; void main() { gl_FragColor = vec4(texture2D(farPicture, gl_FragCoord.xy * farTexel).rgb, 1.); }',
    }));
    this.sheet.frustumCulled = this.backdrop.frustumCulled = false;
    this.backdrop.name = 'FarBackdrop';
    this.backdrop.renderOrder = 99;
    this.backdrop.visible = false;
    scene.add(this.backdrop);
  }

  /** Ground that melts into the blurred picture with distance. Call it last: it keeps what the material's shader already does. */
  melt<M extends THREE.Material>(material: M): M {
    const before = material.onBeforeCompile, own = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : undefined;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D farPicture; uniform vec2 farTexel; uniform vec3 farMelt;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          if (farMelt.z > 0.) gl_FragColor.rgb = mix(gl_FragColor.rgb, texture2D(farPicture, gl_FragCoord.xy * farTexel).rgb, smoothstep(farMelt.x, farMelt.y, length(vViewPosition)));`);
    };
    material.customProgramCacheKey = () => (own?.call(material) ?? '') + '-melt';
    return material;
  }

  /**
   * How strong the blur is in this picture. `focus`: distance of the subject (m), 0 when this is no close-up; after a cut it
   * is there at once, otherwise it comes and goes within a third of a second.
   */
  aim(focus: number, cut: boolean, dt: number) {
    const want = focus > 0 ? 1 : 0;
    if (focus > 0) this.focus = focus;
    this.strength = cut ? want : THREE.MathUtils.clamp(this.strength + Math.sign(want - this.strength) * dt * 3, 0, 1);
  }

  /** Is something at this distance from the camera (m) part of the blurred picture? */
  far(distance: number) { return this.strength > 0 && distance > this.focus + (MELT[0] + MELT[1]) / 2 + 1; }

  /** Move a man and all he wears to the far layer, or back. */
  send(root: THREE.Object3D, far: boolean) {
    if (far) this.moved.add(root); else if (!this.moved.delete(root)) return;
    // Meshes for the shadow map alone have their own layer and keep it.
    root.traverse(o => { if (o.layers.mask === (far ? NEAR : FAR)) o.layers.mask = far ? FAR : NEAR; });
  }

  /** Stands and crowd arrive while the game is already on the screen, so this is done again whenever something was added. */
  private sort() {
    if (this.sorted === this.scene.children.length) return;
    this.sorted = this.scene.children.length;
    for (const o of this.scene.children) {
      if ((o as THREE.Light).isLight) o.layers.enable(FAR_LAYER);
      else if (/^stadium_batch|^PhoneTurf/.test(o.name) && !isFar(o)) o.layers.enable(FAR_LAYER); // turf and pitch: in both
      else if (isFar(o)) o.traverse(c => c.layers.set(FAR_LAYER));
    }
  }

  private make(linear: boolean) {
    const { renderer, size } = this, w = Math.max(1, Math.round(size.x / SHRINK)), h = Math.max(1, Math.round(size.y / SHRINK));
    if (this.targets?.linear !== linear) {
      this.targets?.sharp.dispose(); this.targets?.half.dispose(); this.targets?.soft.dispose();
      const target = (depth: boolean) => {
        const t = new THREE.WebGLRenderTarget(w, h, { type: linear ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: depth, stencilBuffer: depth, generateMipmaps: false });
        if (!linear) {
          // The game draws straight to the screen. Marked like this the picture is written exactly as the screen would be, tone
          // curve and all, with the shaders that are already compiled for the screen.
          t.texture.colorSpace = renderer.outputColorSpace as THREE.ColorSpace;
          (t as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
        }
        return t;
      };
      this.targets = { linear, sharp: target(true), half: target(false), soft: target(false) };
    }
    const t = this.targets!;
    for (const one of [t.sharp, t.half, t.soft]) one.setSize(w, h);
    return t;
  }

  /**
   * Draws the far things and leaves the camera set for the near ones; call `done` after drawing those. `toScreen`: the near
   * things go straight to the screen, not into a buffer in linear light.
   */
  before(camera: THREE.PerspectiveCamera, toScreen: boolean) {
    camera.layers.mask |= NEAR | FAR;
    this.sort();
    if (this.strength <= 0) return;
    const { renderer, scene, uniforms } = this;
    renderer.getDrawingBufferSize(this.size);
    const { sharp, half, soft } = this.make(!toScreen);
    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    renderer.autoClear = true;
    this.backdrop.visible = false;
    uniforms.farMelt.value.z = 0;
    camera.layers.mask = FAR;
    renderer.setRenderTarget(sharp);
    renderer.render(scene, camera);
    const from = [sharp, half], to = [half, soft], radius = RADIUS * this.strength;
    this.passes.forEach((pass, i) => {
      const r = radius * (i ? .42 : 1);
      pass.uniforms.picture.value = from[i].texture;
      pass.uniforms.texel.value.set(1 / to[i].width, 1 / to[i].height);
      pass.uniforms.reach.value.set(r * this.size.y / this.size.x, r);
      this.sheet.material = pass;
      renderer.setRenderTarget(to[i]);
      renderer.render(this.sheet, this.flat);
    });
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
    uniforms.farPicture.value = soft.texture;
    uniforms.farTexel.value.set(1 / this.size.x, 1 / this.size.y);
    uniforms.farMelt.value.set(this.focus + MELT[0], this.focus + MELT[1], 1);
    this.backdrop.visible = true;
    camera.layers.mask = NEAR;
  }

  /** Everything the first close-up needs, made ready while the menu is up: without it that picture came 0.4 s late. */
  async warm(camera: THREE.PerspectiveCamera, toScreen: boolean) {
    const { renderer } = this, was = this.strength;
    renderer.getDrawingBufferSize(this.size);
    const target = renderer.getRenderTarget(), work: Promise<unknown>[] = [];
    renderer.setRenderTarget(this.make(!toScreen).half);
    for (const pass of this.passes) { this.sheet.material = pass; work.push(renderer.compileAsync(this.sheet, this.flat)); }
    renderer.setRenderTarget(target);
    await Promise.all(work);
    // Once for real: some drivers finish a shader only when it is first drawn into a new kind of picture.
    this.strength = 1;
    this.before(camera, toScreen); this.done(camera);
    this.strength = was;
  }

  done(camera: THREE.Camera) {
    if (!this.backdrop.visible) return;
    this.backdrop.visible = false;
    this.uniforms.farMelt.value.z = 0;
    camera.layers.mask = NEAR | FAR;
  }

  /** Every man back where he belongs. */
  gather() { for (const root of [...this.moved]) this.send(root, false); }

  dispose() {
    if (this.targets) { this.targets.sharp.dispose(); this.targets.half.dispose(); this.targets.soft.dispose(); }
    this.passes.forEach(p => p.dispose());
    this.backdrop.material.dispose(); this.backdrop.geometry.dispose(); this.backdrop.removeFromParent();
  }
}
