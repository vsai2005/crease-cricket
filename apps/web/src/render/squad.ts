import { skinFinish, solidHair } from './characterMaterials';
import { NECK_LIFT } from './kitFit';
import * as THREE from 'three';

// Stable by fielding slot, independent of the seeded delivery simulation.
// Each player keeps the shared LOD geometry,
// shadow buffers, texture maps, uniform team colours and animation clips.
const squad = [
  [1.08, 1.04, .96, 1.04, .98], [.58, .52, .49, .96, 1.04],
  [1.35, 1.46, 1.52, 1.01, 1.02], [.83, .76, .68, 1.05, .96],
  [.47, .41, .38, 1.02, 1.01], [1.18, 1.11, 1.03, .96, .99],
  [.94, .93, .9, .98, 1.05], [1.45, 1.63, 1.76, 1.03, 1.02],
  [.74, .69, .64, .97, .96],
];

/** Up to 1: from clean-shaven to a three-day beard. From 1 to 2: a beard (render/faces.ts). Most men in a side today wear one. */
const BEARDS = [1.8, .6, 1.7, 2, .8, 1.6, .5, 1.9, 1.8] as const;

// Width, stature, sleeve end in bind metres, hair length, sun hat.
const fits = [
  [1.09,.96,.37,1,true], [.94,1.065,.76,0,false], [1.03,1.02,.54,.6,false],
  [.96,.98,.395,0,true], [1.06,1.045,.76,.8,false], [.93,.955,.55,.3,false],
  [1.04,1,.76,.7,true], [.98,1.04,.38,.1,false], [1.08,.985,.53,1,false],
] as const;

export function personaliseFielder(root: THREE.Object3D, slot: number, detailed=true) {
  const [r,g,b,width,height] = squad[slot];
  const [build,stature,,hairLength] = fits[slot];
  root.scale.multiply(new THREE.Vector3(build,stature,build));
  root.getObjectByName('Head')?.scale.multiply(new THREE.Vector3(width,height,1));
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !Array.isArray(o.material)) return;
    o.material = o.material.map(m => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m;
      if (m.name === 'Fielder_Hair' && (solidHair(m) || m.userData.crease === 'modelled')) {
        // UBC or full-detail hair: shade varies by player (dark brown to light brown); the nape growth below fits the old mesh only.
        const hair = m.clone();
        hair.color.multiplyScalar(1 + hairLength*1.6);
        return hair;
      }
      if (m.name === 'Fielder_Hair') {
        const hair = m.clone();
        hair.color.multiplyScalar(1 + hairLength*1.6);
        hair.onBeforeCompile = shader => {
          shader.uniforms.growth = { value: hairLength };
          shader.vertexShader = 'uniform float growth;\n' + shader.vertexShader.replace(
            '#include <begin_vertex>', `#include <begin_vertex>
            float nape = (1.-smoothstep(-.07,.01,position.z))*(1.-smoothstep(1.59,1.66,position.y-${NECK_LIFT}));
            float edge = .004*sin(position.x*186.+position.z*85.);
            transformed.y -= (.038*growth+edge)*nape;
            transformed.z -= .013*growth*nape;
            transformed.z -= .007*growth*(1.-smoothstep(-.085,-.055,position.z));`);
        };
        return hair;
      }
      if (!(m instanceof THREE.MeshPhysicalMaterial) || m.name !== 'Fielder_Skin') return m;
      const skin = m.clone();
      skin.color.multiply(new THREE.Color(r,g,b));
      skin.userData.stubble = BEARDS[slot];
      if(detailed)skinFinish(skin, skin.userData.stubble);
      return skin;
    });
  });
}

/** The attack as different people on the one bowler model: skin tone, then hair shade. Keys: names in bowling.ts. */
export const BOWLER_LOOKS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  'R. Okafor': [.4, .33, .3, .35],
  'D. Varga': [1.12, 1.08, 1.02, 1.5],
  'A. Lindholm': [1.3, 1.38, 1.42, 3.2],
  'T. Mehra': [.8, .72, .64, .45],
  'J. Castell': [1, .97, .92, .9],
};

/** Give the bowler the look of the one now bowling. Only colours change, so it costs nothing and undoes itself. */
export function dressBowler(root: THREE.Object3D, name: string | undefined) {
  const [r, g, b, hair] = BOWLER_LOOKS[name ?? ''] ?? [1, 1, 1, 1];
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const skin = m.name === 'Bowler_Skin';
      if (!(m instanceof THREE.MeshStandardMaterial) || !(skin || /_Hair$|eyebrow|eyelash/.test(m.name))) continue;
      const own = (m.userData.ownColor ??= m.color.clone()) as THREE.Color;
      m.color.copy(own);
      if (skin) m.color.multiply(new THREE.Color(r, g, b)); else m.color.multiplyScalar(hair);
    }
  });
}

/** Use the existing shirt draw for a contrast yoke, cuff tape or sleeve hoops.
 * Material copies retain the fabric shader and share their underlying maps. */
export function fieldingTrim(root: THREE.Object3D, slot: number, cache: Map<THREE.Material, THREE.Material>) {
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !Array.isArray(o.material)) return;
    o.material = o.material.map(m => {
      // The full-detail squad has real hats and short sleeves, in plain whites.
      if (!(m instanceof THREE.MeshPhysicalMaterial) || m.userData.crease === 'modelled') return m;
      if (m.name === 'Fielder_Cap') {
        const cap = m.clone();
        cap.color.set(['#182844','#263955','#c2531e','#152841'][slot % 4]);
        // Reshape the crown's lowest ring into an all-round brim. Sink the
        // separate peak into the crown. Outfielders use contact shadows only.
        if (slot && fits[slot-1][4]) {
          cap.color.set('#e3d8b9');
          cap.side = THREE.DoubleSide;
          cap.onBeforeCompile = shader => {
            shader.vertexShader = 'varying float hatHeight;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
              hatHeight = position.y - ${NECK_LIFT};
              if (position.z > .14) transformed = vec3(0.,1.69+${NECK_LIFT},0.);
              else if (hatHeight < 1.67) {
                transformed.x *= 1.76;
                transformed.z = .015+(position.z-.015)*1.47;
                transformed.y -= .009;
              } else if (hatHeight < 1.70) {
                transformed.xz *= 1.1;
                transformed.y -= .014;
              } else {
                transformed.xz *= 1.09;
                transformed.y -= .012*smoothstep(1.72,1.76,hatHeight);
              }`);
            shader.fragmentShader = 'varying float hatHeight;\n' + shader.fragmentShader.replace(
              '#include <color_fragment>', `#include <color_fragment>
              float edge = max(.0003,fwidth(hatHeight));
              float band = 1.-smoothstep(.009,.009+edge,abs(hatHeight-1.696));
              diffuseColor.rgb *= mix(vec3(1.),vec3(.045,.081,.155),band);`);
          };
        }
        return cap;
      }
      if (m.name !== 'Fielder_TeamKit') return m;
      const shirt = m.clone();
      shirt.customProgramCacheKey = () => m.customProgramCacheKey() + '-fielding-trim';
      shirt.onBeforeCompile = (shader,renderer) => {
        m.onBeforeCompile(shader,renderer);
        shader.uniforms.cut = { value: slot % 3 };
        // There is no underlying forearm on the outfield LOD. Taper the
        // exposed section of its sleeve into a forearm in the same draw.
        shader.uniforms.hem = { value: slot ? fits[slot-1][2] : .8 };
        const [r,g,b] = squad[Math.max(0,slot-1)];
        shader.uniforms.armTint = { value: new THREE.Color(.25*r,.096*g,.052*b) };
        shader.vertexShader = 'uniform float hem; varying vec3 kitPoint;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', `#include <begin_vertex>
          kitPoint = position;
          float bare = smoothstep(hem-.012,hem+.035,abs(position.x));
          vec2 axis = vec2(1.451,-.042);
          transformed.yz = axis + (position.yz-axis)*(1.-.23*bare);`);
        shader.fragmentShader = 'varying vec3 kitPoint; uniform float cut, hem; uniform vec3 armTint;\n' + shader.fragmentShader.replace(
          '#include <color_fragment>', `#include <color_fragment>
          float arm = abs(kitPoint.x);
          float aa = max(.001,fwidth(arm));
          float cuff = 1.-smoothstep(.013,.013+aa,abs(arm-min(.675,hem-.016)));
          float hoop = 1.-smoothstep(.012,.012+aa,abs(arm-.375));
          float yoke = smoothstep(1.458,1.48,kitPoint.y+.11*arm)*smoothstep(.065,.132,arm);
          float trim = max(cuff,cut<.5 ? hoop : cut<1.5 ? .88*yoke : 0.);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.018,.039,.083),trim*.92);
          diffuseColor.rgb = mix(diffuseColor.rgb,armTint,smoothstep(hem-aa,hem+aa,arm));`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            float exposed = smoothstep(hem-aa,hem+aa,arm);
            normal = normalize(mix(normal,nonPerturbedNormal,exposed));
            roughnessFactor = mix(roughnessFactor,.62,exposed);`);
      };
      cache.set(shirt,shirt);
      return shirt;
    });
  });
}
