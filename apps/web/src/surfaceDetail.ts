/**
 * Stage 8A ground detail: procedural, world-space variation injected into the stadium's turf / pitch materials (no
 * texture downloads). Three scales (texture-3d-game-landscapes practice): broad patches and wear, mid-scale clumps,
 * and fine grain that fades with distance so it never shimmers. The pitch gains worn ends: the bowlers' footmarks
 * and the batters' guard area, darker and rougher, from the physical places they come from.
 */
import * as THREE from 'three';

const NOISE = `
float sd_h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float sd_n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sd_h(i),sd_h(i+vec2(1,0)),f.x),mix(sd_h(i+vec2(0,1)),sd_h(i+vec2(1,1)),f.x),f.y);}
float sd_fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*sd_n(p);p*=2.07;a*=.5;}return v;}
`;

export type SurfaceKind = 'grass' | 'pitch' | 'apron' | 'cloth';

/** The macro atlas and tiled grass normal already work on the base material. Add colour and directional sheen on
 * the higher graphics tiers, where a second colour sample is affordable. */
export function setMowingDetail(material: THREE.MeshStandardMaterial, detail?: THREE.Texture) {
  material.customProgramCacheKey = () => detail ? 'mowing-detail' : 'mowing-base';
  material.onBeforeCompile = shader => {
    if (!detail) return;
    shader.uniforms.grassDetail = { value: detail };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nturfWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 turfWorld; uniform sampler2D grassDetail;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 turf = vec2(turfWorld.x, -turfWorld.z);
        vec3 turfView = cameraPosition - turfWorld;
        float detailFade = 1. - smoothstep(16., 60., length(turfView));
        vec3 blades = texture2D(grassDetail, turf * .5).rgb;
        float turfPatch = sd_n(turf * .045);
        diffuseColor.rgb *= mix(vec3(1.), .65 + .7 * blades, detailFade) * mix(.94, 1.06, turfPatch);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Successive passes lean the blades in opposite directions along the pitch.
        float phase = (turf.x + 76.5) * (3.14159265 / 2.8);
        float lean = smoothstep(-.28, .28, sin(phase)) * 2. - 1.;
        float stripeFade = 1. - smoothstep(.35, 1.7, fwidth(phase));
        float square = 1. - smoothstep(-.8, 0., max(abs(turf.x) - 14., abs(turf.y) - 12.));
        float along = dot(turfView / max(length(turfView), .001), vec3(0., 0., -1.));
        roughnessFactor = clamp(roughnessFactor - .12 * lean * along * stripeFade * (1. - square), .64, 1.);`);
  };
  material.needsUpdate = true;
}

export function addSurfaceDetail(material: THREE.MeshStandardMaterial, kind: SurfaceKind, strength = 1): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.sdStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 sdWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nsdWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
    const body = kind === 'cloth' ? `
      // Fabric: a fine weave (faded out by its own screen-space frequency, so it never aliases) and soft folds, on the
      // bind-pose position so the pattern moves with the cloth instead of swimming across it.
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
      .replace('#include <common>', '#include <common>\nvarying vec3 sdWorld;uniform float sdStrength;' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n{' + body + '}');
    if (kind === 'pitch') shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=min(1.,roughnessFactor+.06);');
  };
  material.customProgramCacheKey = () => 'sd-' + kind;
  material.needsUpdate = true;
}
