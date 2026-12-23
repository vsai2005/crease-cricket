import * as THREE from 'three';
import { expect, it } from 'vitest';
import { GROUND_LIGHT, GroundLight } from '../apps/web/src/render/groundLight';

/** Enough of a renderer to be asked for pictures. */
function camera() {
  const seen: string[][] = [];
  const renderer = {
    autoClear: false, coordinateSystem: THREE.WebGLCoordinateSystem, xr: { enabled: false }, target: null as unknown,
    getRenderTarget() { return this.target; }, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget(t: unknown) { this.target = t; },
    render: (scene: THREE.Scene, eye: THREE.Camera) => { const names: string[] = []; scene.traverseVisible(o => { if (o.name && o.layers.test(eye.layers)) names.push(o.name); }); seen.push(names); },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, seen };
}

it('photographs the whole ground without the people on it, on every layer the game draws', () => {
  const { renderer, seen } = camera(), scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(); eye.layers.enable(3);
  const stands = new THREE.Object3D(), batter = new THREE.Object3D(), away = new THREE.Object3D();
  stands.name = 'stands'; stands.layers.set(3); batter.name = 'batter'; away.name = 'away'; away.visible = false;
  scene.add(stands, batter, away);
  const light = new GroundLight(renderer, 8);
  const map = new THREE.Texture(); (light as unknown as { filter: () => { texture: THREE.Texture } }).filter = () => ({ texture: map });
  const cloth = new THREE.MeshStandardMaterial(), sign = new THREE.MeshBasicMaterial();
  light.shine(cloth, GROUND_LIGHT); light.shine(sign, GROUND_LIGHT);
  expect(cloth.envMap).toBeNull(); // nothing photographed yet: the sky lights him as before
  light.take(scene, eye, [batter, away]);
  expect(seen).toHaveLength(6);
  for (const names of seen) expect(names).toEqual(['stands']);
  expect([batter.visible, away.visible]).toEqual([true, false]);
  expect([cloth.envMap, cloth.envMapIntensity]).toEqual([map, GROUND_LIGHT]);
  const late = new THREE.MeshStandardMaterial(); light.shine(late, 1);
  expect(late.envMap).toBe(map);
  expect('envMap' in sign && sign.envMap).toBeFalsy();
});
