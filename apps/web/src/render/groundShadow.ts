/**
 * Players' sun shadows without a shadow map, for the phone's Performance picture: each near player is drawn once more,
 * pressed flat onto the turf along the sunlight. The ground is a plane, so the shape is exact. A stencil lets every pixel
 * darken once however many limbs cross there.
 */
import * as THREE from 'three';

const LIFT = .012; // metres above the turf
export function groundShadowMaterial(toSun: THREE.Vector3, strength: number): THREE.MeshBasicMaterial {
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
  };
  material.customProgramCacheKey = () => 'ground-shadow';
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
