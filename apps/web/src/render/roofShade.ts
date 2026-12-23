import * as THREE from 'three';

/**
 * The shadow of the stadium on its own field. The sun stands still, so the shadow is drawn once while the game loads: every
 * roof, wall and floodlight tower pressed along the sunlight onto the turf, seen from above, with a soft edge.
 *
 * Whatever stands on the field uses the same picture. A point above the ground lies in the shade when the sunbeam through
 * it lands in the shade, so a fielder walks through the edge of the shadow with his legs lit before his head.
 */
export const ROOF_SPAN = 164;
const SPAN = ROOF_SPAN, SIZE = 1024; // metres across, pixels: 16 cm each, and the edge is softened over more than that

export interface RoofShade { readonly map: THREE.Texture; /** The same, small and blurred more and more (mipmaps), for the light in the air. */ readonly soft: THREE.Texture; readonly slope: THREE.Vector2; dispose(): void }

export function drawRoofShade(renderer: THREE.WebGLRenderer, casters: readonly THREE.Mesh[], toSun: THREE.Vector3): RoofShade {
  const slope = new THREE.Vector2(toSun.x / toSun.y, toSun.z / toSun.y);
  const target = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { format: THREE.RedFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  const hard = target(), soft = target(), scene = new THREE.Scene(), camera = new THREE.Camera();
  const press = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { slope: { value: slope } },
    vertexShader: `uniform vec2 slope; void main() { vec4 at = modelMatrix * vec4(position, 1.); gl_Position = vec4((at.xz - slope * at.y) * ${(2 / SPAN).toFixed(6)}, 0., 1.); }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0., 0., 0., 1.); }',
  });
  // The sun is half a degree wide, which blurs the edge of a roof 45 m away by about 40 cm. A little more hides the pixels.
  const blur = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { hard: { value: hard.texture } },
    vertexShader: 'varying vec2 at; void main() { at = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D hard; varying vec2 at; void main() {
      float sum = 0.;
      for (int i = 0; i < 32; i++) { float r = sqrt((float(i) + .5) / 32.) * ${(.75 / SPAN).toFixed(6)}, a = float(i) * 2.39996; sum += texture2D(hard, at + r * vec2(cos(a), sin(a))).r; }
      gl_FragColor = vec4(sum / 32., 0., 0., 1.); }`,
  });
  for (const caster of casters) {
    const mesh = new THREE.Mesh(caster.geometry, press);
    mesh.matrixAutoUpdate = mesh.frustumCulled = false;
    mesh.matrix.copy(caster.matrixWorld);
    scene.add(mesh);
  }
  const before = renderer.getRenderTarget(), colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
  renderer.autoClear = true;
  renderer.setClearColor('#ffffff', 1);
  renderer.setRenderTarget(hard); renderer.render(scene, camera);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur);
  sheet.frustumCulled = false;
  renderer.setRenderTarget(soft); renderer.render(sheet, camera);
  const air = new THREE.WebGLRenderTarget(256, 256, { format: THREE.RedFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  renderer.setRenderTarget(air); renderer.render(sheet, camera);
  renderer.setRenderTarget(before); renderer.setClearColor(colour, alpha); renderer.autoClear = auto;
  sheet.geometry.dispose(); press.dispose(); blur.dispose(); hard.dispose();
  return { map: soft.texture, soft: air.texture, slope, dispose: () => { soft.dispose(); air.dispose(); } };
}

/** Shader text for a material that wants to know: `roofPlace(world)` in the vertex shader, `roofSun(place)` for 0 shade to 1 sun. */
export const ROOF_PLACE = 'uniform vec2 roofSlope;\nvec2 roofPlace(vec3 world) { return (world.xz - roofSlope * world.y) * ' + (1 / SPAN).toFixed(6) + ' + .5; }\n';
export const ROOF_SUN = 'uniform sampler2D roofShade;\nfloat roofSun(vec2 place) { return texture2D(roofShade, place).r; }\n';
export const roofUniforms = (roof: RoofShade) => ({ roofShade: { value: roof.map }, roofSlope: { value: roof.slope } });

/** The share of the sun's light that the pale roof lets through. */
export const THROUGH_ROOF = .1;

/** The camera's own soft light (the second directional light) does not come from above the roof. The line before took it away
 * with the sun, which left faces in the shade almost black. Stronger there, as a camera opens up when it follows a man into the shade. */
const cameraLight = (sky: number) => `
        reflectedLight.indirectDiffuse *= mix(${sky.toFixed(2)}, 1., roofLit);
        #if NUM_DIR_LIGHTS > 1
          reflectedLight.directDiffuse += 1.7 * (1. - roofShare) * saturate(dot(normal, directionalLights[1].direction)) * directionalLights[1].color * BRDF_Lambert(material.diffuseColor);
        #endif`;

const under = new WeakSet<THREE.Material>();
/** Takes the sun off a lit material where the roof is in the way. Call it last: it keeps what the material's shader already does.
 * `person`: for players, how much stronger the light of the sky is on them in the shade (1 as it is); 0 for the ground. */
export function underRoof<M extends THREE.Material>(material: M, roof: RoofShade | undefined, person = 0): M {
  if (!roof || under.has(material)) return material;
  under.add(material);
  const before = material.onBeforeCompile, own = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : undefined;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, roofUniforms(roof));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROOF_PLACE}varying vec2 vRoof;`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoof = roofPlace((modelMatrix * vec4(transformed, 1.)).xyz);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define ROOF_SHADE\n${ROOF_SUN}varying vec2 vRoof;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float roofLit = roofSun(vRoof), roofShare = mix(${THROUGH_ROOF.toFixed(2)}, 1., roofLit);
        reflectedLight.directDiffuse *= roofShare; reflectedLight.directSpecular *= roofShare;${person ? cameraLight(person) : ''}`);
  };
  material.customProgramCacheKey = () => (own ? own.call(material) : String(before)) + (person ? '-roof-person' + person : '-roof');
  material.needsUpdate = true;
  return material;
}
/** For a material whose shader is written anew (the turf, when the setting changes). */
export const againUnderRoof = (material: THREE.Material, roof: RoofShade | undefined) => { under.delete(material); return underRoof(material, roof); };
