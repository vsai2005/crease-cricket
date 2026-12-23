import * as THREE from 'three';

/**
 * The light a player really stands in. A photograph of an open sky lit the players before: no green from the turf under a
 * chin or an arm, nothing of the stands in a helmet, no roof overhead. Once the ground is built it is photographed from the
 * middle of the pitch, all the way round, and that picture lights whoever stands on it. It is taken once, so a match pays
 * nothing for it.
 */
const EYE = new THREE.Vector3(0, 1.7, 0);
/** How strongly it lights them. As photographed (1) the shaded side of a player is as dark beside the sunlit field as it would
 * be to a camera; television opens up for the players. */
export const GROUND_LIGHT = 1.5;
export const STANDS_LIGHT = 1.35;

export class GroundLight {
  private readonly cube: THREE.WebGLCubeRenderTarget;
  private readonly camera: THREE.CubeCamera;
  private light?: THREE.WebGLRenderTarget;
  private readonly lit = new Set<THREE.MeshStandardMaterial>();

  /** `size`: pixels along an edge of the cube; the same as the sky's picture, or every shader would be built again. */
  constructor(private readonly renderer: THREE.WebGLRenderer, size: number) {
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.camera = new THREE.CubeCamera(.25, 420, this.cube);
    this.camera.position.copy(EYE);
  }

  /** Photograph the ground without `people` and whatever else moves on it. `eye` sees every layer it is drawn in. */
  take(scene: THREE.Scene, eye: THREE.Camera, people: Iterable<THREE.Object3D>) {
    this.camera.layers.mask = eye.layers.mask;
    const hidden = [...people].filter(o => o.visible), { autoClear } = this.renderer;
    for (const o of hidden) o.visible = false;
    try {
      this.renderer.autoClear = true;
      this.camera.update(this.renderer, scene);
      this.light = this.filter();
    } finally {
      this.renderer.autoClear = autoClear;
      for (const o of hidden) o.visible = true;
    }
    for (const m of this.lit) m.envMap = this.light.texture;
  }

  /** The picture as light: blurred more and more for rougher surfaces. */
  private filter(): THREE.WebGLRenderTarget {
    const maker = new THREE.PMREMGenerator(this.renderer);
    try { return maker.fromCubemap(this.cube.texture, this.light as THREE.WebGLCubeRenderTarget | undefined); } finally { maker.dispose(); }
  }

  /** Light a material by it. `strength`: 1 is the light as it was photographed. */
  shine(material: THREE.Material, strength: number) {
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    this.lit.add(material);
    material.envMapIntensity = strength;
    if (this.light) material.envMap = this.light.texture;
  }

  dispose() { this.cube.dispose(); this.light?.dispose(); this.lit.clear(); }
}
