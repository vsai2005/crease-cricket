import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Effects, fireworks, flames, pitchDust, splinters, turfFlecks, WICKET_FLASH, WicketLights } from '../apps/web/src/render/effects';

describe('dust, grass, flames and fireworks', () => {
  it('draw nothing until something happens, and nothing once it is over', () => {
    const fx = new Effects(false);
    fx.update(1 / 60); expect(fx.mesh.visible).toBe(false);
    pitchDust(fx, 0, 3, 1); fx.update(1 / 60);
    expect(fx.flying).toBeGreaterThan(10); expect(fx.flying).toBeLessThan(60);
    for (let i = 0; i < 120; i++) fx.update(1 / 60);
    expect([fx.mesh.visible, fx.flying]).toEqual([false, 0]);
  });
  it('have room for the largest show, and are the same in every match', () => {
    const show = () => { const fx = new Effects(true); fireworks(fx); fx.update(.01); return fx; }, a = show(), b = show();
    expect(a.flying).toBeLessThan(3600); expect(a.flying).toBeGreaterThan(2500);
    expect(Array.from(a.mesh.geometry.attributes.going.array)).toEqual(Array.from(b.mesh.geometry.attributes.going.array));
  });
  it('never hold a number that is none', () => {
    const fx = new Effects(false);
    turfFlecks(fx, 20, 30, 1, .5, 0); splinters(fx, 10.06, 1); flames(fx, [[60, 0], [0, 70]]); fx.update(.1);
    for (const name of ['start', 'going', 'shape', 'dye']) expect(Array.from(fx.mesh.geometry.attributes[name].array).every(Number.isFinite)).toBe(true);
    const going = fx.mesh.geometry.attributes.going; for (let i = 0; i < fx.flying; i++) expect(going.getW(i)).toBeGreaterThan(0); // a life, or it would divide by nothing
  });
});

describe('the lights in the wicket', () => {
  it('flash when it is broken, on every stump and bail where it lies, and go out', () => {
    const part = (x: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(.04, .7, .04).translate(.01, 0, 0)); m.position.set(x, .35, 10); return m; };
    const stumps = [part(-.1), part(0), part(.1)], lights = new WicketLights(stumps, [part(.05)]);
    lights.update(1 / 60); expect(lights.group.visible).toBe(false);
    stumps[2].rotation.z = 1; lights.flash(); lights.update(1 / 60);
    expect([lights.group.visible, lights.group.children.length]).toEqual([true, 4]);
    const middle = new THREE.Vector3(.01, 0, 0);
    stumps.forEach((s, i) => { const glow = lights.group.children[i]; expect(middle.clone().applyMatrix4(glow.matrix).distanceTo(middle.clone().applyMatrix4(s.matrixWorld))).toBeLessThan(1e-6); });
    let changes = 0, was = 1; for (let t = 0; t < WICKET_FLASH; t += 1 / 60) { const on = WicketLights.level(t) > 0 ? 1 : 0; if (on !== was) changes++; was = on; }
    expect(changes).toBeGreaterThan(6); expect(changes / WICKET_FLASH / 2).toBeLessThan(3); // under three flashes a second: safe for everybody's eyes
    lights.update(WICKET_FLASH); expect(lights.group.visible).toBe(false);
  });
});
