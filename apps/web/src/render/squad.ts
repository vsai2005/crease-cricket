import * as THREE from 'three';

// Stable by fielding slot, independent of the seeded delivery simulation.
// Only the skin tint and head proportions vary. Keep shared LOD geometry,
// shadow buffers, texture maps, uniform team colours and animation clips.
const squad = [
  [1.08, 1.04, .96, 1.04, .98], [.58, .52, .49, .96, 1.04],
  [1.35, 1.46, 1.52, 1.01, 1.02], [.83, .76, .68, 1.05, .96],
  [.47, .41, .38, 1.02, 1.01], [1.18, 1.11, 1.03, .96, .99],
  [.94, .93, .9, .98, 1.05], [1.45, 1.63, 1.76, 1.03, 1.02],
  [.74, .69, .64, .97, .96],
];

export function personaliseFielder(root: THREE.Object3D, slot: number) {
  const [r,g,b,width,height] = squad[slot];
  root.getObjectByName('Head')?.scale.multiply(new THREE.Vector3(width,height,1));
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !Array.isArray(o.material)) return;
    o.material = o.material.map(m => {
      if (!(m instanceof THREE.MeshStandardMaterial) || m.name !== 'Fielder_Skin') return m;
      const skin = m.clone();
      skin.color.multiply(new THREE.Color(r,g,b));
      return skin;
    });
  });
}

/** Use the existing shirt draw for a contrast yoke, cuff tape or sleeve hoops.
 * Material copies retain the fabric shader and share their underlying maps. */
export function fieldingTrim(root: THREE.Object3D, slot: number, cache: Map<THREE.Material, THREE.Material>) {
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !Array.isArray(o.material)) return;
    o.material = o.material.map(m => {
      if (!(m instanceof THREE.MeshPhysicalMaterial)) return m;
      if (m.name === 'Fielder_Cap') {
        const cap = m.clone();
        cap.color.set(['#182844','#263955','#c2531e','#152841'][slot % 4]);
        return cap;
      }
      if (m.name !== 'Fielder_TeamKit') return m;
      const shirt = m.clone();
      shirt.customProgramCacheKey = () => m.customProgramCacheKey() + '-fielding-trim';
      shirt.onBeforeCompile = (shader,renderer) => {
        m.onBeforeCompile(shader,renderer);
        shader.uniforms.cut = { value: slot % 3 };
        shader.vertexShader = 'varying vec3 kitPoint;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nkitPoint = position;');
        shader.fragmentShader = 'varying vec3 kitPoint; uniform float cut;\n' + shader.fragmentShader.replace(
          '#include <color_fragment>', `#include <color_fragment>
          float arm = abs(kitPoint.x);
          float aa = max(.001,fwidth(arm));
          float cuff = 1.-smoothstep(.013,.013+aa,abs(arm-.675));
          float hoop = 1.-smoothstep(.012,.012+aa,abs(arm-.375));
          float yoke = smoothstep(1.458,1.48,kitPoint.y+.11*arm)*smoothstep(.065,.132,arm);
          float trim = max(cuff,cut<.5 ? hoop : cut<1.5 ? .88*yoke : 0.);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.018,.039,.083),trim*.92);`);
      };
      cache.set(shirt,shirt);
      return shirt;
    });
  });
}
