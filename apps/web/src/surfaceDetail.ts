/**
 * Stage 8A ground detail: procedural, world-space variation injected into the stadium's turf / pitch materials (no
 * texture downloads). Three scales (texture-3d-game-landscapes practice): broad patches and wear, mid-scale clumps,
 * and fine grain that fades with distance so it never shimmers. The pitch gains worn ends: the bowlers' footmarks
 * and the batters' guard area, darker and rougher, from the physical places they come from.
 */
import * as THREE from 'three';
import { FIELD_SPAN } from './render/turfMaps';

const NOISE = `
float sd_h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float sd_n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sd_h(i),sd_h(i+vec2(1,0)),f.x),mix(sd_h(i+vec2(0,1)),sd_h(i+vec2(1,1)),f.x),f.y);}
float sd_fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*sd_n(p);p*=2.07;a*=.5;}return v;}
`;

const SHIRT_FOLDS = `
  // Diagonal folds and local creases in the batter's T-pose, with arms extended along X.
  vec2 sdFoldUv = vec2(6. * sdBind.x + 9. * sdBind.y, -3. * sdBind.x + 3. * sdBind.y + 5. * sdBind.z);
  float sdFold = sd_fbm(sdFoldUv);
  float sdFoldFade = 1. - smoothstep(.4, 1.3, length(fwidth(sdFoldUv * 4.3)));
  float sdAx = abs(sdBind.x);
  float sdElbow = 1. - smoothstep(.02, .08, abs(sdAx - .458));
  float sdArmpit = (1. - smoothstep(.02, .09, abs(sdAx - .23)))
    * (1. - smoothstep(.02, .07, abs(sdBind.y - 1.39)));
  float sdWaist = 1. - smoothstep(.01, .09, abs(sdBind.y - 1.06));
  float sdShoulder = (1. - smoothstep(0., .15, abs(sdAx - .24))) * smoothstep(1.39, 1.51, sdBind.y);
  float sdCrease = max(sdElbow, max(sdArmpit, sdWaist)) * (1. - smoothstep(.02, .16, abs(sdFold - .48)));
  float sdFoldHeight = .0025 * (sdFold - .5) + .003 * sdShoulder - .0035 * sdCrease;
`;

export type SurfaceKind = 'grass' | 'pitch' | 'apron' | 'cloth';

/** Turf detail per graphics tier (Graphics V3 step 5). */
export interface TurfDetail {
  /** Fine blade colour, tiled (balanced and ultra). */
  detail?: THREE.Texture;
  /** Whole-ground variation map (render/turfMaps.ts): R brightness, G dryness, B roughness offset. */
  variation?: THREE.Texture;
  /** Second, finer sample of the grass normal map near the camera (ultra). */
  detailNormal?: boolean;
}

/** The macro atlas and tiled grass normal already work on the base material. Add colour and directional sheen on
 * the higher graphics tiers, where a second colour sample is affordable; Graphics V3 adds the large variation /
 * roughness map and, on Ultra, a detail normal. */
export function setMowingDetail(material: THREE.MeshStandardMaterial, opts: TurfDetail = {}) {
  const { detail, variation } = opts;
  const detailNormal = !!(opts.detailNormal && detail && material.normalMap);
  material.customProgramCacheKey = () => detail ? `mowing-detail${variation ? '-var' : ''}${detailNormal ? '-dn' : ''}` : 'mowing-base';
  material.onBeforeCompile = shader => {
    if (!detail) return;
    shader.uniforms.grassDetail = { value: detail };
    if (variation) shader.uniforms.turfVariation = { value: variation };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nturfWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld; uniform sampler2D grassDetail;\n'
        + (variation ? 'uniform sampler2D turfVariation;\n#define TURF_VARIATION\n' : '') + (detailNormal ? '#define TURF_DETAIL_NORMAL\n' : '') + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 turf = vec2(turfWorld.x, -turfWorld.z);
        vec3 turfView = cameraPosition - turfWorld;
        float detailFade = 1. - smoothstep(16., 60., length(turfView));
        // Offset adjacent patches continuously so identical clumps never form a two-metre grid.
        vec2 bladeUV = turf * .5 + .24 * sin(turf.yx * vec2(.47,.39));
        vec3 blades = texture2D(grassDetail, bladeUV).rgb;
        #ifdef TURF_VARIATION
          vec4 turfVar = texture2D(turfVariation, turfWorld.xz / ${FIELD_SPAN.toFixed(1)} + .5);
          diffuseColor.rgb *= mix(vec3(1.), .65 + .7 * blades, detailFade) * mix(.76, 1.22, turfVar.r);
          diffuseColor.rgb *= vec3(.83,1.035,.84);
          // Soften the last mower pass into the darker collar beside the rope.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.077,.165,.054) * (.7 + .6*turfVar.r), turfVar.a*.54);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.04, .76), turfVar.g * .4);
        #else
          float turfPatch = sd_n(turf * .045);
          diffuseColor.rgb *= mix(vec3(1.), .65 + .7 * blades, detailFade) * mix(.94, 1.06, turfPatch);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Successive passes lean the blades in opposite directions along the pitch.
        float phase = (turf.x + 76.5) * (3.14159265 / 2.8);
        float lean = smoothstep(-.28, .28, sin(phase)) * 2. - 1.;
        float stripeFade = 1. - smoothstep(.35, 1.7, fwidth(phase));
        float square = 1. - smoothstep(-.8, 0., max(abs(turf.x) - 14., abs(turf.y) - 12.));
        float along = dot(turfView / max(length(turfView), .001), vec3(0., 0., -1.));
        #ifdef TURF_VARIATION
          roughnessFactor += (turfVar.b - .5) * .3;
        #endif
        roughnessFactor = clamp(roughnessFactor - .12 * lean * along * stripeFade * (1. - square), .64, 1.);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // Graphics V3 step 5: grass blades shadow each other, so the turf has little grazing (Fresnel) reflection. With
        // the full F90 = 1 the sky environment (step 1 IBL) washed the outfield grey toward the rope at low angles.
        material.specularF90 = .3;
        material.specularColor *= .7;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef TURF_DETAIL_NORMAL
          // Ultra: the grass normal again at 1/7 the tile size and rotated, near the camera only (it would alias far away).
          vec2 dnUv = mat2(.8, -.6, .6, .8) * turf * 2.9;
          vec3 dn = texture2D(normalMap, dnUv).xyz * 2. - 1.;
          float dnFade = 1. - smoothstep(6., 28., length(turfView));
          normal = normalize(normal + tbn * vec3(dn.xy * normalScale * .8 * dnFade, 0.));
        #endif`);
  };
  material.needsUpdate = true;
}

export function addSurfaceDetail(material: THREE.MeshStandardMaterial, kind: SurfaceKind, strength = 1): void {
  const shirtFolds = kind === 'cloth' && material.name === 'Batter_KitWhite';
  const varying = shirtFolds ? 'varying vec3 sdBind;' : 'varying vec3 sdWorld;';
  material.onBeforeCompile = shader => {
    shader.uniforms.sdStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varying)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (shirtFolds
        ? 'sdBind = position;' : 'sdWorld=(modelMatrix*vec4(transformed,1.)).xyz;'));
    const body = kind === 'cloth' ? `
      // Fade the weave by its screen-space frequency.
      vec3 p=${shirtFolds ? 'sdBind' : 'sdWorld'};
      float w=sin(p.x*900.)*sin(p.y*900.+p.z*700.);
      float wf=1.-smoothstep(.25,.9,length(fwidth(p*900.)));
      float fold=${shirtFolds ? 'mix(.5, sdFold, sdFoldFade)' : 'sd_fbm(p.xy*7.+p.z*5.)'};
      vec3 c=diffuseColor.rgb*mix(.86,1.04,fold)*(1.+w*.05*wf);
      diffuseColor.rgb=mix(diffuseColor.rgb,c,sdStrength);` : kind === 'grass' ? `
      float big=sd_fbm(sdWorld.xz*.045), mid=sd_fbm(sdWorld.xz*.9+7.3), fine=sd_n(sdWorld.xz*9.);
      float fade=1.-smoothstep(18.,60.,length(cameraPosition-sdWorld));
      vec3 c=diffuseColor.rgb;
      c*=mix(.86,1.1,big);                       // broad patches (watering, shade, wear)
      c=mix(c,c*vec3(1.08,1.04,.82),smoothstep(.62,.8,big)*.35); // drier, yellower patches
      c*=mix(.94,1.05,mid);                      // clumps
      c*=1.+(fine-.5)*.16*fade;                  // grain near the camera
      diffuseColor.rgb=mix(diffuseColor.rgb,c,sdStrength);` : kind === 'pitch' ? `
      float big=sd_fbm(sdWorld.xz*vec2(1.2,.35)), fine=sd_n(sdWorld.xz*14.);
      float az=abs(sdWorld.z), ax=abs(sdWorld.x);
      // Footmarks: bowlers land 0.3-2.2 m in front of the popping crease (|z| 6.8-8.8) just off the stump line, and
      // the batters' guard is scuffed at the crease.
      float foot=smoothstep(.15,.45,ax)*(1.-smoothstep(.9,1.4,ax))*smoothstep(6.4,7.2,az)*(1.-smoothstep(8.6,9.1,az));
      float guard=(1.-smoothstep(.12,.45,ax))*smoothstep(8.4,8.9,az)*(1.-smoothstep(9.7,10.3,az));
      float rough=clamp(foot*sd_fbm(sdWorld.xz*3.1)*1.6+guard*.7,0.,1.);
      vec3 c=diffuseColor.rgb*mix(.9,1.08,big)*(1.+(fine-.5)*.1);
      c=mix(c,c*vec3(.78,.72,.64),rough*.55);
      diffuseColor.rgb=mix(diffuseColor.rgb,c,sdStrength);` : `
      float big=sd_fbm(sdWorld.xz*.08);
      diffuseColor.rgb*=mix(1.,mix(.9,1.07,big),sdStrength);`;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + varying + '\nuniform float sdStrength;' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (shirtFolds ? SHIRT_FOLDS : '') + '{' + body + '}');
    if (shirtFolds) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        // Project the bind-pose height gradient onto the posed surface, over the material's normal map.
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 r1 = cross(dy, nonPerturbedNormal), r2 = cross(nonPerturbedNormal, dx);
        float det = dot(dx, r1);
        vec3 gradient = dFdx(sdFoldHeight) * r1 + dFdy(sdFoldHeight) * r2;
        normal = normalize(normal - gradient * (sdStrength * sdFoldFade * sign(det) / max(abs(det), 1e-8)));
      }`);
    if (kind === 'pitch') shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=min(1.,roughnessFactor+.06);');
  };
  material.customProgramCacheKey = () => shirtFolds ? 'sd-batter-shirt' : 'sd-' + kind;
  material.needsUpdate = true;
}

/**
 * Graphics V3 step 5: the rebuilt pitch's own wear, on top of its scanned colour / normal / roughness maps.
 * - Crease wear: the batters' guard and the bowlers' landing area are scuffed to paler, dusty bare soil around each
 *   popping crease (strongest on the stump line, fading across the pitch).
 * - Footmark decals: the shared layout (packages/cricket/footmarks.ts, also read by the ball physics) drawn as darker,
 *   rougher, grainy patches with a raised rim, so a visible footmark is where the ball grips.
 * Drawn in the pitch's own shader (no decal meshes, no extra draw calls).
 */
export function addPitchWear(material: THREE.MeshStandardMaterial, marks: readonly { x: number; z: number; r: number; depth: number }[], creaseZ: number, strength = 1): void {
  const n = Math.max(1, marks.length);
  const packed = Array.from({ length: n }, (_, i) => marks[i] ? new THREE.Vector4(marks[i].x, marks[i].z, marks[i].r, marks[i].depth) : new THREE.Vector4(0, 0, 0, 0));
  material.onBeforeCompile = shader => {
    shader.uniforms.pwMarks = { value: packed };
    shader.uniforms.pwStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 pwWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npwWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 pwWorld;uniform vec4 pwMarks[${n}];uniform float pwStrength;${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pwFoot = 0., pwRim = 0.;
        for (int i = 0; i < ${n}; i++) {
          vec4 m = pwMarks[i];
          // Ragged edge: the radius wobbles with angle and noise, like a scuff, not a circle.
          vec2 d = pwWorld.xz - m.xy;
          float wob = 1. + .28 * (sd_n(d * 9. + m.xy * 3.) - .5) + .12 * sin(atan(d.y, d.x) * 3. + m.x * 7.);
          float k = 1. - length(d) / max(m.z * wob, 1e-3);
          pwFoot = max(pwFoot, m.w * smoothstep(0., .45, k));
          pwRim = max(pwRim, m.w * smoothstep(-.2, 0., k) * (1. - smoothstep(0., .22, k)));
        }
        float pwAz = abs(pwWorld.z), pwAx = abs(pwWorld.x);
        float pwCrease = (1. - smoothstep(.35, 1.1, pwAx)) * (1. - smoothstep(.0, .75, abs(pwAz - ${creaseZ.toFixed(3)})));
        pwCrease *= .55 + .45 * sd_fbm(pwWorld.xz * vec2(5., 2.5));
        float pwGrain = sd_n(pwWorld.xz * 38.);
        // Eroded clay fissures follow warped contours, strongest in dry patches.
        vec2 clay = pwWorld.xz * vec2(3.6,1.75);
        float contour = sd_n(clay + .23 * sd_n(clay*4.)) + .055*(pwGrain-.5);
        float width = max(.009, fwidth(contour));
        float crack = (1.-smoothstep(.004,.004+width,abs(contour-.47))) * .009/width;
        crack *= smoothstep(.45,.66,sd_n(pwWorld.xz*1.3));
        vec3 pwC = diffuseColor.rgb * vec3(1.12,1.015,.84) * (1.-.52*crack);
        pwC = mix(pwC, pwC * vec3(1.12, 1.08, 1.02) + vec3(.03), pwCrease * .6);       // dusty, paler bare soil
        pwC = mix(pwC, pwC * vec3(.66, .6, .54) * (.85 + .3 * pwGrain), pwFoot * .92); // dug-out footmark
        pwC = mix(pwC, pwC * 1.12, pwRim * .35);                                       // spoil thrown up at the rim
        diffuseColor.rgb = mix(diffuseColor.rgb, pwC, pwStrength);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=min(1.,roughnessFactor+pwStrength*(.12*pwCrease+.22*pwFoot));');
  };
  material.customProgramCacheKey = () => 'pitch-wear-' + n;
  material.needsUpdate = true;
}
