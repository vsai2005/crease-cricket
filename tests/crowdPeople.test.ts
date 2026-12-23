import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { crowdOfPeople, PEOPLE, seatPeople } from '../apps/web/src/render/crowdPeople';

const bytes = readFileSync('public/assets/stadium_seats.bin');
const seats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const light = new Uint8Array(readFileSync('public/assets/stadium_seats_light.bin'));
const count = seats.length / 4;

describe('crowd of pictures', () => {
  it('has a light record for every seat, with shade under the roof and open sky in front', () => {
    expect(light).toHaveLength(count * 2);
    const sun = light.filter((_, i) => i % 2 === 0), sky = light.filter((_, i) => i % 2 === 1);
    const mean = (v: Uint8Array) => v.reduce((a, b) => a + b, 0) / v.length / 255;
    expect(mean(sun)).toBeGreaterThan(.1);
    expect(mean(sun)).toBeLessThan(.9);
    expect(mean(sky)).toBeGreaterThan(.1);
    expect(Math.max(...sky)).toBeLessThan(255);
  });

  it('seats one person per seat, the same on every load, never twins side by side', () => {
    const a = seatPeople(seats, light), b = seatPeople(seats, light);
    expect(a.place).toEqual(b.place);
    expect(a.look).toEqual(b.look);
    const key = (x: number, y: number, z: number) => [x, y, z].join();
    const at = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      expect(a.look[i * 4]).toBeGreaterThanOrEqual(0);
      expect(a.look[i * 4]).toBeLessThan(PEOPLE);
      at.set(key(a.place[i * 4], a.place[i * 4 + 1], a.place[i * 4 + 2]), i);
    }
    expect(at.size).toBe(count); // every seat once
    for (let i = 1; i < count; i++) {
      const [left, right] = [i - 1, i].map(s => at.get(key(seats[s * 4], seats[s * 4 + 1], seats[s * 4 + 2]))!);
      if (a.look[left * 4] === a.look[right * 4]) throw new Error('the same person in seats ' + (i - 1) + ' and ' + i);
    }
    // The light stays with its seat through the shuffle.
    const j = at.get(key(seats[400], seats[401], seats[402]))!;
    expect(a.glow[j * 2]).toBeCloseTo(light[200] / 255, 5);
    expect(a.glow[j * 2 + 1]).toBeCloseTo(light[201] / 255, 5);
  });

  it('draws the whole crowd as one mesh of two triangles a seat, and every shader hook still exists in three.js', () => {
    const { mesh, clock, seats: placed } = crowdOfPeople(new THREE.Texture(), seats, light, false);
    expect(placed).toBe(count);
    expect((mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(count);
    expect(mesh.geometry.index!.count).toBe(6);
    const material = mesh.material as THREE.MeshStandardMaterial;
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader, fragmentShader };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms.crowdReaction).toBe(clock.crowdReaction);
    for (const text of ['attribute vec4 place', 'vMapUv = vec2((cell.x', 'vec3 objectNormal = normalize', 'vec3 transformed = place.xyz']) expect(shader.vertexShader).toContain(text);
    for (const text of ['varying vec2 vGlow', 'diffuseColor.rgb = vTint * mix(diffuseColor.rgb, colours', 'directDiffuse *= vGlow.x']) expect(shader.fragmentShader).toContain(text);
    material.onBeforeCompile(Object.assign(shader, { vertexShader, fragmentShader }) as never, undefined as never);
    const night = crowdOfPeople(new THREE.Texture(), seats, null, true).mesh.material as THREE.MeshStandardMaterial;
    expect(night.customProgramCacheKey()).not.toBe(material.customProgramCacheKey());
  });
});
