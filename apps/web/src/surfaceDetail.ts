/**
 * Stage 8A ground detail: procedural, world-space variation injected into the stadium's turf / pitch materials (no
 * texture downloads). Three scales (texture-3d-game-landscapes practice): broad patches and wear, mid-scale clumps,
 * and fine grain that fades with distance so it never shimmers. The pitch gains worn ends: the bowlers' footmarks
 * and the batters' guard area, darker and rougher, from the physical places they come from.
 */
import * as THREE from 'three';
import { FIELD_SPAN, NOISE_SIZE, noiseValues } from './render/turfMaps';

const FBM = 'float sd_fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*sd_n(p);p*=2.07;a*=.5;}return v;}\n';
const NOISE = `
float sd_h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float sd_n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sd_h(i),sd_h(i+vec2(1,0)),f.x),mix(sd_h(i+vec2(0,1)),sd_h(i+vec2(1,1)),f.x),f.y);}
${FBM}`;

let noise: THREE.DataTexture | undefined;
function noiseTexture(): THREE.DataTexture {
  if (noise) return noise;
  noise = new THREE.DataTexture(noiseValues(), NOISE_SIZE, NOISE_SIZE, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = noise.minFilter = THREE.LinearFilter; noise.unpackAlignment = 1;
  noise.needsUpdate = true;
  return noise;
}
/** The same noise read from that picture: one look-up in place of four sines and three blends. The turf and the pitch ask for
 * up to forty values a pixel, over most of the screen. Its steps are 1/255, too coarse to take a slope from: folds in cloth
 * are worked out (NOISE). */
const NOISE_READ = `
uniform sampler2D sdNoise;
float sd_n(vec2 p){vec2 i=floor(p),f=p-i;return textureLod(sdNoise,(i+f*f*(3.-2.*f)+.5)/${NOISE_SIZE}.,0.).r;}
${FBM}`;

const SHIRT_FOLDS = `
  // Diagonal folds and local creases in the shared T-pose, with arms extended along X.
  vec2 sdFoldUv = vec2(6. * sdBind.x + 9. * sdBind.y, -3. * sdBind.x + 3. * sdBind.y + 5. * sdBind.z);
  float sdFold = sd_fbm(sdFoldUv);
  float sdFoldFade = 1. - smoothstep(.4, 1.3, length(fwidth(sdFoldUv * 4.3)));
  float sdAx = abs(sdBind.x);
  float sdElbow = 1. - smoothstep(.02, .08, abs(sdAx - .458));
  float sdArmpit = (1. - smoothstep(.02, .09, abs(sdAx - .23)))
    * (1. - smoothstep(.02, .07, abs(sdBind.y - 1.39)));
  float sdWaist = 1. - smoothstep(.01, .09, abs(sdBind.y - 1.06));
  float sdShoulder = (1. - smoothstep(0., .15, abs(sdAx - .24))) * smoothstep(1.39, 1.51, sdBind.y);
  float sdKnee = 1. - smoothstep(.025,.135,abs(sdBind.y-.49));
  float sdCrease = max(max(sdKnee,sdElbow), max(sdArmpit, sdWaist)) * (1. - smoothstep(.02, .16, abs(sdFold - .48)));
  // Stagger warp and weft. Fade before a thread becomes narrower than a pixel.
  vec2 sdThread = vec2(sdBind.x+.61*sdBind.z,sdBind.y-.72*sdBind.z)*1280.;
  float sdThreadFade = 1.-smoothstep(1.,3.,max(fwidth(sdThread.x),fwidth(sdThread.y)));
  float sdYarn = sin(sdThread.x)*sin(sdThread.y+.7*cos(sdThread.x));
  float sdWeave = sdYarn*sdThreadFade;
  float sdTension = sin(146.*sdBind.y+55.*sdAx+8.*sdFold);
  float sdFoldHeight = .0016*sdTension*max(sdKnee,sdWaist) + .0042 * (sdFold - .5) + .003 * sdShoulder - .003 * sdCrease;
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
  /** Photo scan of real grass (tools/colab/job_turf.py): colour divided by its own mean, times one half. */
  scan?: THREE.Texture;
}

/** Graphics V2 (stadium-pitch-ball plan, part 3.4): the square. The baked atlas drew it as a flat straw-yellow plate
 * with a hard edge. Inside a soft-edged mask (blend over ~1 m) it becomes finer-mown grass a little lighter and drier
 * than the outfield, in faint 3.05 m pitch strips. Needs `turf` (world x, -z) in scope. */
export const SQUARE_GLSL = `
  {
    float squareMask = 1. - smoothstep(-1.1, 1.1, max(abs(turf.x) - 13.4, abs(turf.y) - 11.4));
    float strip = step(.5, fract((turf.x + 1.525) / 6.1));
    float sqNoise = fract(sin(dot(floor(turf * 1.7), vec2(12.9898, 78.233))) * 43758.5453);
    // High-end step 2: a fixed colour at 88 % read as a pale sticker in the wide shot, and the turf atlas under it holds
    // the old straw plate. The square keeps the turf's brightness (its shading and mowing) in one grass hue, a touch
    // lighter than the outfield, so it reads as finer-mown grass, not a patch.
    float turfLum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    vec3 squareGrass = vec3(.205, .30, .085) / .2643 * turfLum * 1.1 * mix(.965, 1.035, strip) * mix(.99, 1.01, sqNoise);
    // Every strip of the square has its own season behind it: some are green, some played on and gone to straw, bare at the creases.
    float stripId = floor((turf.x + 1.525) / 3.05), stripAcross = abs(fract((turf.x + 1.525) / 3.05) - .5) * 3.05;
    float played = fract(sin(stripId * 12.9898 + 4.1) * 43758.5453); played = stripId == 0. ? 0. : played > .62 ? .44 : played > .30 ? .22 : .06;
    played *= (1. - smoothstep(1.0, 1.5, stripAcross)) * (1. - smoothstep(9.9, 11.3, abs(turf.y))) * (.75 + .5 * smoothstep(1.6, .3, abs(abs(turf.y) - 8.9)));
    squareGrass = mix(squareGrass, vec3(1.40, 1.20, .68) * turfLum * 1.24, played);
    diffuseColor.rgb = mix(diffuseColor.rgb, squareGrass, squareMask);
    // Plan part 4.3: mowed blades lean along the pitch in alternate 2.8 m passes; a pass leaning away from the viewer
    // looks lighter, toward the viewer darker, so turning the camera round swaps the stripes. Outside the square.
    vec3 stripeView = cameraPosition - turfWorld;
    float stripePhase = (turf.x + 76.5) * (3.14159265 / 2.8);
    float stripeLean = smoothstep(-.28, .28, sin(stripePhase)) * 2. - 1.;
    float stripeAlong = dot(normalize(stripeView), vec3(0., 0., -1.));
    float stripeAa = 1. - smoothstep(.35, 1.7, fwidth(stripePhase));
    diffuseColor.rgb *= 1. + .07 * stripeLean * stripeAlong * stripeAa * (1. - squareMask);
  }`;

/** The 30-yard line. In the turf's picture it is two pixels wide, which close to the camera is a row of steps: there the
 * picture's line is covered with the grass beside it and a clean one is drawn. */
const RING_GLSL = `
  float ringPaint = 0.;
  {
    vec2 bow = vec2(turfWorld.x, sign(turfWorld.z) * max(0., abs(turfWorld.z) - 10.06));
    float ringR = length(bow), off = abs(ringR - 27.43), ringAa = fwidth(ringR), close_ = 1. - smoothstep(.035, .09, ringAa);
    vec2 mapDx = dFdx(vMapUv), mapDy = dFdy(vMapUv);
    if (off < .5 && close_ > 0.) {
      vec3 beside = diffuse * textureGrad(map, vMapUv + bow / ringR * ((ringR > 27.43 ? .5 : -.5) / 153.), mapDx, mapDy).rgb;
      diffuseColor.rgb = mix(diffuseColor.rgb, beside, close_ * (1. - smoothstep(.2, .5, off)));
      ringPaint = close_ * clamp((.045 - off) / max(ringAa, .012) + .5, 0., 1.);
    }
  }`;
const RING_PAINT_GLSL = 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.56, .57, .5) * (.72 + 1.6 * dot(diffuseColor.rgb, vec3(.3, .6, .1))), ringPaint * .88);';

/** How worn the ground is: patches some 6 m and 1 m across. */
const WEAR = 'sd_fbm(turf * .16) * .6 + sd_fbm(turf * .9 + 4.) * .4';
/** The same for the whole field: the large patches come with the map of lush and dry ones (turfMaps.ts), and of the small ones
 * the two layers that show. Eight look-ups a pixel, scattered over a field that runs to the horizon, cost more than they saved. */
const WEAR_READ = 'turfVar.a * .6 + .4 * (.5 * sd_n(turf * .9 + 4.) + .25 * sd_n((turf * .9 + 4.) * 2.07) + .094)';

/** Premium turf: the light and dark of real blades, tufts and worn patches. One photo scan is read at three unrelated
 * sizes and angles so it does not visibly repeat. It averages to 1, so distant turf keeps its colour. */
const scanGlsl = (wear: string) => `
  {
    vec2 scanWarp = .22 * sin(turf.yx * vec2(.83, .71)) + .6 * sin(turf.yx * .113);
    // The photo is about a metre of lawn. Read any wider it must also be read blurred (the last number), or its blades
    // are drawn as long as an arm and the field looks like fur.
    vec3 scanBlade = 2. * texture2D(turfScan, (turf + .3 * scanWarp) / 1.05).rgb;
    vec3 scanTuft = 2. * texture2D(turfScan, mat2(.8, -.6, .6, .8) * (turf + scanWarp) / 3.7, 2.).rgb;
    vec3 scanPatch = 2. * texture2D(turfScan, mat2(.39, .92, -.92, .39) * turf / 17., 3.).rgb;
    float scanWear = ${wear};
    vec3 real = pow(scanBlade, vec3(1.05)) * pow(scanTuft, vec3(.55)) * pow(scanPatch, vec3(.3));
    diffuseColor.rgb *= real;
    // The deep green of watered turf, not lime, with straw where the ground is worn.
    diffuseColor.rgb *= vec3(.66, .68, .62);
    diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.3, .6, .1)) * vec3(1.5, 1.16, .52), smoothstep(.52, .74, scanWear) * .3);
  }`;

/** The same turf for the Performance setting: the blades, and the map of lush and dry patches in place of noise functions. */
const SCAN_LIGHT_GLSL = `
  {
    vec3 scanBlade = 2. * texture2D(turfScan, (turf + .07 * sin(turf.yx * vec2(.83, .71))) / 1.05).rgb;
    vec4 patches = texture2D(turfVariation, turfWorld.xz / ${FIELD_SPAN.toFixed(1)} + .5), clumps = texture2D(turfVariation, turfWorld.zx / 23. + .3);
    diffuseColor.rgb *= pow(scanBlade, vec3(1.15)) * vec3(.66, .68, .62) * mix(.86, 1.12, patches.r) * mix(.9, 1.1, clumps.r);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 1.05, .7), max(patches.g * .5, clumps.g * .4));
  }`;

/** Low tier: the base material plus the square, and the photo scan's grass when there is one. */
function squareOnly(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, scan?: THREE.Texture, variation?: THREE.Texture) {
  if (!variation) scan = undefined;
  if (scan) { shader.uniforms.turfScan = { value: scan }; shader.uniforms.turfVariation = { value: variation }; }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nturfWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;' + (scan ? '\nuniform sampler2D turfScan, turfVariation;' : ''))
    .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 turf = vec2(turfWorld.x, -turfWorld.z);
      ${RING_GLSL}
      ${SQUARE_GLSL}
      ${scan ? SCAN_LIGHT_GLSL : ''}
      ${RING_PAINT_GLSL}`);
}

/** The macro atlas and tiled grass normal already work on the base material. Add colour and directional sheen on
 * the higher graphics tiers, where a second colour sample is affordable; Graphics V3 adds the large variation /
 * roughness map and, on Ultra, a detail normal. */
export function setMowingDetail(material: THREE.MeshStandardMaterial, opts: TurfDetail = {}) {
  const { detail, variation } = opts;
  const detailNormal = !!(opts.detailNormal && detail && material.normalMap);
  const scan = opts.scan;
  material.customProgramCacheKey = () => detail ? `mowing-detail${variation ? '-var' : ''}${detailNormal ? '-dn' : ''}${scan ? '-scan' : ''}` : `mowing-base-square${scan ? '-scan' : ''}`;
  material.onBeforeCompile = shader => {
    if (!detail) { squareOnly(shader, scan, variation); return; }
    shader.uniforms.grassDetail = { value: detail }; shader.uniforms.sdNoise = { value: noiseTexture() };
    if (variation) shader.uniforms.turfVariation = { value: variation };
    if (scan) shader.uniforms.turfScan = { value: scan };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nturfWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld; uniform sampler2D grassDetail;\n'
        + (variation ? 'uniform sampler2D turfVariation;\n#define TURF_VARIATION\n' : '') + (detailNormal ? '#define TURF_DETAIL_NORMAL\n' : '')
        + (scan ? 'uniform sampler2D turfScan;\n#define TURF_SCAN\n' : '') + NOISE_READ)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 turf = vec2(turfWorld.x, -turfWorld.z);
        ${RING_GLSL}
        vec3 turfView = cameraPosition - turfWorld;
        float detailFade = 1. - smoothstep(16., 60., length(turfView));
        // Keep the fine scan from repeating over the baked mowing pattern.
        vec2 bladeUV = turf * .5 + .24 * sin(turf.yx * vec2(.47,.39));
        // Reuse the mipmapped KTX2 grass normal for fine luminance. Preserve the atlas hue.
        vec3 blades = vec3(texture2D(grassDetail, bladeUV).g);
        #ifdef TURF_VARIATION
          vec4 turfVar = texture2D(turfVariation, turfWorld.xz / ${FIELD_SPAN.toFixed(1)} + .5);
          diffuseColor.rgb *= mix(vec3(1.), .65 + .7 * blades, detailFade) * mix(.9, 1.08, turfVar.r);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.04, .76), turfVar.g * .4);
        #else
          float turfPatch = sd_n(turf * .045);
          diffuseColor.rgb *= mix(vec3(1.), .65 + .7 * blades, detailFade) * mix(.94, 1.06, turfPatch);
        #endif
        ${SQUARE_GLSL}
        #ifdef TURF_SCAN
          ${scanGlsl(variation ? WEAR_READ : WEAR)}
        #endif
        ${RING_PAINT_GLSL}`)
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

export function addSurfaceDetail(material: THREE.MeshStandardMaterial, kind: SurfaceKind, strength = 1, tailored = false): void {
  const shirtFolds = kind === 'cloth' && (tailored || material.name === 'Batter_KitWhite');
  const varying = shirtFolds ? 'varying vec3 sdBind;' : 'varying vec3 sdWorld;';
  material.onBeforeCompile = shader => {
    shader.uniforms.sdStrength = { value: strength };
    if (kind !== 'cloth') shader.uniforms.sdNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varying)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (shirtFolds
        ? 'sdBind = position;' : 'sdWorld=(modelMatrix*vec4(transformed,1.)).xyz;'));
    const body = shirtFolds ? `
      float shade = (sdFold-.5)*sdFoldFade;
      vec3 fibre = mix(vec3(.84,.85,.87),vec3(1.04,1.015,.965),.5+shade);
      diffuseColor.rgb *= mix(vec3(1.),fibre*(1.+.075*sdWeave-.14*sdCrease*sdFoldFade),sdStrength);
    ` : kind === 'cloth' ? `
      // Fade the weave by its screen-space frequency.
      vec3 p=sdWorld;
      float w=sin(p.x*900.)*sin(p.y*900.+p.z*700.);
      float wf=1.-smoothstep(.25,.9,length(fwidth(p*900.)));
      float fold=sd_fbm(p.xy*7.+p.z*5.);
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
      .replace('#include <common>', '#include <common>\n' + varying + '\nuniform float sdStrength;' + (kind === 'cloth' ? NOISE : NOISE_READ))
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (shirtFolds ? SHIRT_FOLDS : '') + '{' + body + '}');
    if (shirtFolds) shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor + .13*(.5-sdFold)*sdFoldFade + .055*sdWeave,.48,1.);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        // Project the bind-pose height gradient onto the posed surface, over the material's normal map.
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 r1 = cross(dy, nonPerturbedNormal), r2 = cross(nonPerturbedNormal, dx);
        float det = dot(dx, r1);
        vec3 gradient = dFdx(sdFoldHeight) * r1 + dFdy(sdFoldHeight) * r2;
        gradient += .00013 * sdThreadFade * (dFdx(sdYarn)*r1 + dFdy(sdYarn)*r2);
        // Limit the perturbation at grazing angles and triangle boundaries.
        gradient *= sign(det) / max(abs(det), 1e-8);
        normal = normalize(normal - gradient * (sdStrength * sdFoldFade / (1.+2.8*length(gradient))));
      }`);
    if (kind === 'pitch') shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=min(1.,roughnessFactor+.06);');
  };
  material.customProgramCacheKey = () => shirtFolds ? 'sd-tailored' : 'sd-' + kind;
  material.needsUpdate = true;
}

/** A real pitch is rolled, dead grass on soil: straw fibres over the whole strip, rolled-in cracks, and the mown turf's own
 * blades where the strip runs out into the square. Needs `pwWorld` in scope. */
const PITCH_SCAN_GLSL = `
        {
          vec2 turf = vec2(pwWorld.x, -pwWorld.z);
          // Where the strip runs out into grass: a ragged line some 25 cm wide. (It followed the picture's own colours before,
          // whose compressed blocks showed as saw teeth.)
          float green = smoothstep(1.46, 1.74, abs(turf.x) + .22 * (sd_fbm(turf * vec2(6., 2.3)) - .5) + .12 * (sd_n(turf * 17.) - .5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.155, .203, .060), green); // the turf as it is dyed (stadium.ts)
          #ifdef PITCH_PICTURE
            float straw = 1.; pitchGreen = green; // the fibres are laid over the picture (render/phonePitch.ts)
          #else
            vec3 fibre = 2. * texture2D(turfScan, turf / vec2(1.15, 2.3)).rgb;
            vec3 fine = 2. * texture2D(turfScan, mat2(.6, .8, -.8, .6) * turf / .62).rgb;
            float straw = dot(fibre * .6 + fine * .4, vec3(.3, .59, .11));
          #endif
          vec3 soil = max(diffuseColor.rgb, diffuseColor.ggb * vec3(1.18, 1., 1.)) * vec3(1.06, 1.02, .9) * mix(1., straw, .62);
          vec2 warp = turf * 2.3 + .55 * vec2(sd_n(turf * 5.), sd_n(turf * 5. + 9.));
          float vein = abs(sd_n(warp) - .5) + .5 * abs(sd_n(warp * 2.1 + 3.) - .5);
          soil *= 1. - .34 * (1. - smoothstep(.0, .028, vein)) * smoothstep(.45, .7, sd_fbm(turf * .7 + 2.));
          // Dry and pale, as a rolled strip looks on television, with a greener tinge where the grass was left a little longer.
          soil = mix(soil, dot(soil, vec3(.3, .6, .1)) * vec3(1.14, 1., .77), .45) * mix(vec3(1.13), vec3(1.0, 1.06, .92), .5 * smoothstep(.5, .75, sd_fbm(turf * vec2(1.4, .5) + 11.)));
          // Measured beside pictures of the big games (185, 170, 133 on the screen, and even all over): pale straw, hardly orange, a little
          // greyer where it is bare.
          soil *= mix(vec3(.76, .84, .86), vec3(.90, .98, .99), smoothstep(.30, .72, sd_fbm(turf * vec2(2.1, .55) + 4.))) * (.94 + .12 * sd_n(turf * 60.));
          ${scanGlsl(WEAR)}
          diffuseColor.rgb = mix(soil, diffuseColor.rgb, green);
        }`;

/**
 * Graphics V3 step 5: the rebuilt pitch's own wear, on top of its scanned colour / normal / roughness maps.
 * - Crease wear: the batters' guard and the bowlers' landing area are scuffed to paler, dusty bare soil around each
 *   popping crease (strongest on the stump line, fading across the pitch).
 * - Footmark decals: the shared layout (packages/cricket/footmarks.ts, also read by the ball physics) drawn as darker,
 *   rougher, grainy patches with a raised rim, so a visible footmark is where the ball grips.
 * Drawn in the pitch's own shader (no decal meshes, no extra draw calls).
 */
export function addPitchWear(material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, marks: readonly { x: number; z: number; r: number; depth: number }[], creaseZ: number, strength = 1, scan?: THREE.Texture, picture = false): void {
  if (scan) material.userData.pitchScan = scan;
  const n = Math.max(1, marks.length);
  const packed = Array.from({ length: n }, (_, i) => marks[i] ? new THREE.Vector4(marks[i].x, marks[i].z, marks[i].r, marks[i].depth) : new THREE.Vector4(0, 0, 0, 0));
  material.onBeforeCompile = shader => {
    shader.uniforms.pwMarks = { value: packed };
    shader.uniforms.pwStrength = { value: strength }; shader.uniforms.sdNoise = { value: noiseTexture() };
    if (scan) shader.uniforms.turfScan = { value: scan };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 pwWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npwWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${picture ? '#define PITCH_PICTURE\nfloat pitchGreen = 0.;\n' : ''}varying vec3 pwWorld;uniform vec4 pwMarks[${n}];uniform float pwStrength;${scan ? 'uniform sampler2D turfScan;' : ''}${NOISE_READ}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pwFoot = 0., pwRim = 0.;
        for (int i = 0; i < ${n}; i++) {
          vec4 m = pwMarks[i];
          // Ragged edge: the radius wobbles with angle and noise, like a scuff, not a circle.
          vec2 d = pwWorld.xz - m.xy;
          if (dot(d, d) > 2.4 * m.z * m.z) continue; // beyond its rim at its widest
          float wob = 1. + .28 * (sd_n(d * 9. + m.xy * 3.) - .5) + .12 * sin(atan(d.y, d.x) * 3. + m.x * 7.);
          float k = 1. - length(d) / max(m.z * wob, 1e-3);
          pwFoot = max(pwFoot, m.w * smoothstep(0., .45, k));
          pwRim = max(pwRim, m.w * smoothstep(-.2, 0., k) * (1. - smoothstep(0., .22, k)));
        }
        float pwAz = abs(pwWorld.z), pwAx = abs(pwWorld.x);
        float pwCrease = (1. - smoothstep(.35, 1.1, pwAx)) * (1. - smoothstep(.0, .75, abs(pwAz - ${creaseZ.toFixed(3)})));
        pwCrease *= .55 + .45 * sd_fbm(pwWorld.xz * vec2(5., 2.5));
        float pwGrain = sd_n(pwWorld.xz * 38.);
        vec3 pwC = diffuseColor.rgb;
        pwC = mix(pwC, pwC * vec3(1.12, 1.08, 1.02) + vec3(.03), pwCrease * .6);       // dusty, paler bare soil
        pwC = mix(pwC, ${scan
          ? 'pwC * vec3(.98, .95, .91) * (.62 + .44 * pwGrain + .30 * sd_n(pwWorld.xz * 95.)), pwFoot * .52); // crumbled, part dust and part hole: rougher, hardly darker'
          : 'pwC * vec3(.66, .6, .54) * (.85 + .3 * pwGrain), pwFoot * .75); // dug-out footmark'}
        pwC = mix(pwC, pwC * 1.12, pwRim * .35);                                       // spoil thrown up at the rim
        diffuseColor.rgb = mix(diffuseColor.rgb, pwC, pwStrength);
        ${scan ? PITCH_SCAN_GLSL : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=min(1.,roughnessFactor+pwStrength*(.12*pwCrease+.22*pwFoot));');
  };
  material.customProgramCacheKey = () => 'pitch-wear-' + n + (scan ? '-scan' : '');
  material.needsUpdate = true;
}
