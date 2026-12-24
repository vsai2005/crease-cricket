import * as THREE from 'three';
import type { ShellLight } from './phoneLods';
import { addPitchWear } from '../surfaceDetail';
import { FOOTMARKS } from '../../../../packages/cricket/footmarks';
import { STRIKER_CREASE_Z } from '../../../../packages/cricket/config';

/** The picture: across and along the strip. A dot is 7 mm, about what a phone shows at the near crease; the fibres are drawn over it. */
export const PITCH_PICTURE = [512, 3072] as const;
/** The light a pitch throws back like any surface: a formula in place of the reflections, fitted to the full material. */
const SHEEN = { day: ['.020,.019,.020', '.050,.046,.044'], night: ['.016,.016,.018', '.034,.034,.036'] };

/**
 * The pitch for the Performance setting. Its cracks, dust, footmarks and ragged edge are some forty look-ups a pixel and never change: they
 * are drawn once into a picture, by the very same shader, and only the straw's fibres are added while playing.
 */
export function phonePitch(scene: THREE.Scene, light?: Pick<ShellLight, 'night'>) {
  const strip = scene.children.find((o): o is THREE.Mesh<THREE.BufferGeometry, THREE.Material> => o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'Stadium_Pitch'), own = strip?.material;
  if (!light || !strip || !(own instanceof THREE.MeshStandardMaterial)) return;
  const scan = own.userData.pitchScan as THREE.Texture | undefined;
  if (!scan) return;
  strip.geometry.computeBoundingBox();
  const { min, max } = strip.geometry.boundingBox!, place = { value: new THREE.Vector4(min.x, min.z, max.x - min.x, max.z - min.z) };
  const picture = new THREE.WebGLRenderTarget(...PITCH_PICTURE, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  const matte = new THREE.MeshLambertMaterial({ name: 'PhonePitch', side: own.side, normalMap: own.normalMap });
  matte.normalScale.copy(own.normalScale);
  const [flat, low] = SHEEN[light.night ? 'night' : 'day'];
  // What the ground's own material does besides its colour (the shadow of the roof) is wrapped round this one by the caller.
  matte.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { pitchPicture: { value: picture.texture }, pitchPlace: place, turfScan: { value: scan } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 stripAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nstripAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 stripAt; uniform sampler2D pitchPicture, turfScan; uniform vec4 pitchPlace;')
      .replace('#include <map_fragment>', `
        vec4 strip = texture2D(pitchPicture, (stripAt.xz - pitchPlace.xy) / pitchPlace.zw);
        vec2 turf = vec2(stripAt.x, -stripAt.z);
        float straw = dot(2. * texture2D(turfScan, turf / vec2(1.15, 2.3)).rgb * .6 + 2. * texture2D(turfScan, mat2(.6, .8, -.8, .6) * turf / .62).rgb * .4, vec3(.3, .59, .11));
        diffuseColor.rgb = strip.rgb * strip.rgb * mix(1., straw, mix(.62, .95, strip.a)); // kept as roots: finer steps in the dark`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float stripLow = 1. - normalize(cameraPosition - stripAt).y; stripLow *= stripLow; stripLow *= stripLow;
        vec3 stripSheen = vec3(${flat}) + stripLow * vec3(${low});
        #ifdef ROOF_SHADE
          stripSheen *= mix(.35, 1., roofLit);
        #endif
        reflectedLight.indirectDiffuse += stripSheen;`);
  };
  matte.customProgramCacheKey = () => 'phone-pitch' + (light.night ? '-night' : '');
  let drawn = false;
  return {
    material: matte,
    show(on: boolean) { strip.material = on ? matte : own; },
    /** Draws the picture, the first time there is a graphics card to draw with. */
    draw(renderer: THREE.WebGLRenderer) {
      if (drawn) return;
      drawn = true;
      const pen = new THREE.MeshBasicMaterial({ map: own.map, color: own.color, vertexColors: own.vertexColors, side: THREE.DoubleSide, blending: THREE.NoBlending, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
      addPitchWear(pen, FOOTMARKS, STRIKER_CREASE_Z, 1, scan, true);
      const colour = pen.onBeforeCompile;
      pen.onBeforeCompile = (shader, r) => {
        colour.call(pen, shader, r);
        shader.uniforms.pitchPlace = place;
        // Pressed flat into the picture, seen from above.
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 pitchPlace;')
          .replace('#include <project_vertex>', 'vec4 mvPosition = vec4(0., 0., -1., 1.); gl_Position = vec4((pwWorld.xz - pitchPlace.xy) / pitchPlace.zw * 2. - 1., 0., 1.);');
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(sqrt(clamp(diffuseColor.rgb, 0., 1.)), pitchGreen);');
      };
      pen.customProgramCacheKey = () => 'pitch-picture';
      const mesh = new THREE.Mesh(strip.geometry, pen), room = new THREE.Scene(), before = renderer.getRenderTarget(), auto = renderer.autoClear;
      mesh.matrixAutoUpdate = mesh.frustumCulled = false; mesh.matrix.copy(strip.matrixWorld); room.add(mesh);
      renderer.autoClear = true;
      renderer.setRenderTarget(picture); renderer.render(room, new THREE.Camera()); renderer.setRenderTarget(before);
      renderer.autoClear = auto; pen.dispose();
    },
    dispose() { strip.material = own; matte.dispose(); picture.dispose(); },
  };
}
