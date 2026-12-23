/**
 * Players' sun shadows without a shadow map, for the phone's Performance picture: each near player is drawn once more,
 * pressed flat onto the turf along the sunlight. The ground is a plane, so the shape is exact. A stencil lets every pixel
 * darken once however many limbs cross there.
 */
import * as THREE from 'three';
import { LAMPS } from '../stadiumDressing';
import { ROOF_SPAN, ROOF_SUN, roofUniforms, type RoofShade } from './roofShade';

const LIFT = .012; // metres above the turf
/** Under floodlights a player throws one faint shadow away from each of the four towers. Their light comes from a place, not
 * a direction, so the pattern changes as he crosses the ground. One draw: `fourTimes` holds the body once per tower. */
export function floodlitShadowMaterial(strength: number): THREE.MeshBasicMaterial {
  const material = groundShadowMaterial(new THREE.Vector3(0, 1, 0), strength), towers = LAMPS.map(l => new THREE.Vector3(...l));
  material.onBeforeCompile = shader => {
    shader.uniforms.towers = { value: towers };
    shader.vertexShader = 'uniform vec3 towers[4];\nattribute float tower;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 stand = modelMatrix * vec4(transformed, 1.);
      vec3 beam = towers[int(tower + .5)] - stand.xyz;
      stand.xyz -= beam * (max(stand.y - ${LIFT}, 0.) / beam.y);
      stand.y = ${LIFT};
      vec4 mvPosition = viewMatrix * stand;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => 'ground-shadow-floodlit';
  return material;
}
const four = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
export function fourTimes(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const made = four.get(source); if (made) return made;
  const out = new THREE.BufferGeometry(), index = source.index!, count = source.attributes.position.count;
  // Only the vertices this simplified body still uses.
  const slot = new Int32Array(count).fill(-1), used: number[] = [];
  for (let i = 0; i < index.count; i++) { const v = index.getX(i); if (slot[v] < 0) { slot[v] = used.length; used.push(v); } }
  for (const name of ['position', 'skinIndex', 'skinWeight']) {
    const a = source.attributes[name] as THREE.BufferAttribute, n = a.itemSize, data = name === 'skinIndex' ? new Uint16Array(used.length * 4 * n) : new Float32Array(used.length * 4 * n);
    for (let k = 0; k < 4; k++) for (let i = 0; i < used.length; i++) for (let c = 0; c < n; c++) data[(k * used.length + i) * n + c] = a.getComponent(used[i], c);
    out.setAttribute(name, new THREE.BufferAttribute(data, n));
  }
  const tower = new Float32Array(used.length * 4), tris = new (used.length * 4 > 65535 ? Uint32Array : Uint16Array)(index.count * 4);
  for (let k = 0; k < 4; k++) { tower.fill(k, k * used.length, (k + 1) * used.length); for (let i = 0; i < index.count; i++) tris[k * index.count + i] = k * used.length + slot[index.getX(i)]; }
  out.setAttribute('tower', new THREE.BufferAttribute(tower, 1)); out.setIndex(new THREE.BufferAttribute(tris, 1));
  out.boundingSphere = source.boundingSphere;
  four.set(source, out);
  return out;
}

export function groundShadowMaterial(toSun: THREE.Vector3, strength: number, roof?: RoofShade): THREE.MeshBasicMaterial {
  const sun = toSun.clone().normalize();
  const material = new THREE.MeshBasicMaterial({
    name: 'GroundShadow', color: '#0b1220', transparent: true, opacity: strength, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.toSun = { value: sun };
    shader.vertexShader = 'uniform vec3 toSun;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 stand = modelMatrix * vec4(transformed, 1.);
      stand.xyz -= toSun * (max(stand.y - ${LIFT}, 0.) / toSun.y);
      stand.y = ${LIFT};
      vec4 mvPosition = viewMatrix * stand;
      gl_Position = projectionMatrix * mvPosition;`);
    if (!roof) return;
    // In the shade of the roof there is no sun to be shaded from.
    Object.assign(shader.uniforms, roofUniforms(roof));
    shader.vertexShader = 'varying vec2 vRoof;\n' + shader.vertexShader.replace('vec4 mvPosition = viewMatrix * stand;', `vRoof = stand.xz * ${(1 / ROOF_SPAN).toFixed(6)} + .5;
      vec4 mvPosition = viewMatrix * stand;`);
    shader.fragmentShader = `varying vec2 vRoof;\n${ROOF_SUN}` + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= roofSun(vRoof);');
  };
  material.customProgramCacheKey = () => 'ground-shadow' + (roof ? '-roof' : '');
  return material;
}

/** A second drawing of `mesh` on the ground, sharing its skeleton. Its geometry is set before each draw. */
export function groundShadow(mesh: THREE.SkinnedMesh, material: THREE.Material): THREE.SkinnedMesh {
  const shadow = new THREE.SkinnedMesh(mesh.geometry, material);
  shadow.name = 'GroundShadow';
  shadow.castShadow = shadow.receiveShadow = false;
  shadow.frustumCulled = false; // the shadow can be in view when the player is not
  shadow.renderOrder = 1;
  shadow.visible = false;
  mesh.add(shadow);
  shadow.bind(mesh.skeleton, mesh.bindMatrix);
  return shadow;
}
