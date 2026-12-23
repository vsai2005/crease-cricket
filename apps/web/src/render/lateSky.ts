import * as THREE from 'three';
import { fbm } from './turfMaps';

const CLOUD = 128;
function cloudNoise() {
  const data = new Uint8Array(CLOUD * CLOUD * 4);
  for (let j = 0; j < CLOUD; j++) for (let i = 0; i < CLOUD; i++) {
    const u = i / CLOUD, v = j / CLOUD, k = (i + j * CLOUD) * 4;
    data[k] = 255 * fbm(u, v, 5, 71); data[k + 1] = 255 * fbm(u, v, 5, 83); data[k + 3] = 255;
  }
  const noise = new THREE.DataTexture(data, CLOUD, CLOUD);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}
const CLOUDS = /* glsl */`
  vec3 way = normalize(vWorldDirection);
  vec2 dome = way.xz / (max(way.y, 0.) + .22); // the clouds lie on a flat ceiling: smaller towards the horizon
  vec2 broad = texture2D(cloudNoise, dome * .55).rg - .5, fine = texture2D(cloudNoise, dome * 2.1 + broad * .3).rg - .5, wisp = texture2D(cloudNoise, dome * 7.3 + fine * .4).rg - .5;
  vec2 bend = broad * .16 + fine * .11 + wisp * .05;
  way.xz += bend; way.y += (bend.x - bend.y) * .5;
  vec4 texColor = textureCube(envMap, backgroundRotation * way);
  float white = smoothstep(.5, .86, texColor.r / max(texColor.b, .001));
  float billow = broad.x * .5 + fine.x * .75 + wisp.x * .45;
  texColor.rgb *= 1. + white * billow * .75;
  // A thin veil where the photograph has empty blue next to a cloud.
  texColor.rgb = mix(texColor.rgb, vec3(max(texColor.r, max(texColor.g, texColor.b))) * vec3(.97, .99, 1.03), .5 * smoothstep(.12, .42, broad.y + fine.x * .6) * (1. - white) * smoothstep(.02, .2, way.y));
`;

/** three's own sky shader with the clouds worked into its look-up of the photograph. */
export const cloudySky = (plain: string) => plain.replace('void main() {', 'uniform sampler2D cloudNoise;\nvoid main() {')
  .replace('vec4 texColor = textureCube( envMap, backgroundRotation * vWorldDirection );', CLOUDS);

/**
 * The sky, painted after everything else and only where nothing stands before it. three.js paints it first, over the whole
 * screen, and most of it is then covered by grass and stands: on a phone that is a full screen of work for nothing.
 *
 * The photograph is 512 pixels round the whole sky, so its clouds are smudges on a screen. Noise bends their edges into
 * wisps and gives the white parts billows; the blue keeps the photograph's own colour.
 */
export function lateSky(renderer: THREE.WebGLRenderer, sky: THREE.Texture<{ height: number }>, scene: THREE.Scene) {
  const cube = new THREE.WebGLCubeRenderTarget(sky.image.height).fromEquirectangularTexture(renderer, sky);
  const { uniforms, vertexShader, fragmentShader: plain } = THREE.ShaderLib.backgroundCube, noise = cloudNoise();
  const fragmentShader = cloudySky(plain);
  const material = new THREE.ShaderMaterial({
    name: 'LateSky', uniforms: { ...THREE.UniformsUtils.clone(uniforms), cloudNoise: { value: noise } }, vertexShader, fragmentShader,
    side: THREE.BackSide, depthWrite: false, fog: false, // its depth is the far plane: `LessEqual` lets it through where nothing is
  });
  Object.defineProperty(material, 'envMap', { get: () => cube.texture });
  material.uniforms.envMap.value = cube.texture;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material), turn = new THREE.Matrix4();
  mesh.name = 'LateSky';
  mesh.renderOrder = 100;
  mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
  mesh.visible = false;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.matrixWorld.copyPosition(camera.matrixWorld);
    material.uniforms.backgroundIntensity.value = scene.backgroundIntensity;
    (material.uniforms.backgroundRotation.value as THREE.Matrix3).setFromMatrix4(turn.makeRotationFromEuler(scene.backgroundRotation)).transpose();
  };
  scene.add(mesh);
  return {
    mesh,
    dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); material.dispose(); cube.dispose(); noise.dispose(); },
  };
}
