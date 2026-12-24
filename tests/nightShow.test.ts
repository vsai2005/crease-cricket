import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { wallLight } from '../apps/web/src/render/boards';
import { boardBays, boardGlow, phoneTorches, RoofLights, tension, TORCHES } from '../apps/web/src/render/nightShow';
import { crowdOfPeople } from '../apps/web/src/render/crowdPeople';
import { fabricRoof } from '../apps/web/src/render/standDetail';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const compile = (material: THREE.Material) => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader: Shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
};
const bytes = readFileSync('public/assets/stadium_seats.bin'), seats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** A ring of boards as the stadium has them: board (7 x bay) mod 16 on every bay, 68 m away. */
function ring(bays = 40) {
  const at: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i < bays; i++) {
    const id = (7 * i) % 16, u = (id % 2) / 2, v = Math.floor(id / 2) / 8, n = at.length / 3;
    for (const k of [0, 1]) for (const up of [0, 1]) { const a = (i + k) / bays * Math.PI * 2; at.push(Math.cos(a) * 68, .1 + up, Math.sin(a) * 68); uv.push(u + k * .5, v + (1 - up) / 8); }
    index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
  return g;
}

describe('the lamps in the roof', () => {
  const run = (lights: RoofLights, word: '' | 'FOUR' | 'SIX' | 'OUT', seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) lights.update(word, 1 / 60); return lights.uniforms.roofGlow.value; };
  it('are red, turn gold for a six and blue for a four, and come back', () => {
    const lights = new RoofLights(), red = run(lights, '', 1).clone();
    expect(red.r).toBeGreaterThan(8 * red.g);
    const gold = run(lights, 'SIX', 1).clone(); expect(gold.g).toBeGreaterThan(.45 * gold.r); expect(gold.b).toBeLessThan(.1 * gold.r);
    const blue = run(lights, 'FOUR', 1.5).clone(); expect(blue.b).toBeGreaterThan(3 * blue.g);
    const back = run(lights, '', 6); expect(Math.abs(back.r - red.r) + Math.abs(back.g - red.g) + Math.abs(back.b - red.b)).toBeLessThan(.01);
  });
  it('never flash three times a second, the rate that can hurt people', () => {
    const lights = new RoofLights(), wave = lights.uniforms.roofWave.value;
    run(lights, 'SIX', 1);
    let turned = 0, last = wave.x;
    for (let i = 0; i < 300; i++) { lights.update('SIX', 1 / 60); turned += (wave.x - last + Math.PI * 2) % (Math.PI * 2); last = wave.x; }
    expect(turned / (Math.PI * 2) / 5).toBeLessThan(2);
    expect(wave.y).toBeLessThan(1); // it never goes dark
  });
  it('are the same lamps for the roof and for the people under it', () => {
    const lights = new RoofLights(), roof = new THREE.MeshStandardMaterial();
    fabricRoof(roof, true, lights.uniforms);
    const crowd = crowdOfPeople(new THREE.Texture(), seats.slice(0, 4000), null, true, 1, lights.uniforms);
    for (const shader of [compile(roof), compile(crowd.mesh.material as THREE.Material)]) {
      expect(shader.uniforms.roofGlow).toBe(lights.uniforms.roofGlow); expect(shader.uniforms.roofWave).toBe(lights.uniforms.roofWave);
      expect(shader.fragmentShader).toMatch(/uniform vec3 [^;]*roofWave;/);
    }
    // By day neither knows of any lamps.
    const day = compile(crowdOfPeople(new THREE.Texture(), seats.slice(0, 4000), null, false).mesh.material as THREE.Material);
    expect(day.fragmentShader).not.toMatch(/roofGlow|roofWave/); expect(day.uniforms.roofGlow).toBeUndefined();
  });
});

describe('the light of the boundary boards', () => {
  it('knows which board stands on every bay', () => {
    const bays = boardBays(ring());
    expect(bays).toHaveLength(40);
    for (const bay of bays) { const i = Math.round((((bay.a.turn + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * 40) % 40; expect(bay.id).toBe((7 * i) % 16); }
  });
  it('is the colour of what the wall shows, on the ground in front of it only, and changes with it', () => {
    const at = (glow: ReturnType<typeof boardGlow>, bay: number) => { const k = Math.round((bay + .5) / 40 * 512) * 4, c = (glow.material.uniforms.round.value as THREE.DataTexture).image.data as Uint16Array; return [0, 1, 2].map(n => THREE.DataUtils.fromHalfFloat(c[k + n])); };
    const glow = boardGlow(new THREE.Mesh(ring()), 1), p = glow.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { expect(p.getY(i)).toBeLessThan(.05); expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(68.01); }
    // Even bays hold the name, odd ones what goes with it.
    for (const [bay, odd] of [[0, false], [1, true]] as const) { const light = wallLight(1, odd); at(glow, bay).forEach((v, c) => expect(v).toBeCloseTo([light.r, light.g, light.b][c], 2)); }
    const version = (glow.material.uniforms.round.value as THREE.DataTexture).version; glow.show('SIX');
    expect(at(glow, 0)[0]).toBeGreaterThan(3 * at(glow, 0)[2]); expect((glow.material.uniforms.round.value as THREE.DataTexture).version).toBeGreaterThan(version);
  });
});

describe('phones held up in the stands', () => {
  it('stand over the seats, a few at first and most of them when it matters', () => {
    const torches = phoneTorches(seats, { crowdTime: { value: 0 } }), { share } = (torches.points.material as THREE.ShaderMaterial).uniforms;
    const p = torches.points.geometry.attributes.position; expect(p.count).toBe(TORCHES);
    for (let i = 0; i < p.count; i += 97) expect(p.getY(i)).toBeGreaterThan(1.7);
    for (let i = 0; i < 300; i++) torches.update(0, 1 / 60, 390); expect(share.value).toBeCloseTo(.16, 2);
    for (let i = 0; i < 300; i++) torches.update(1, 1 / 60, 390); expect(share.value).toBeGreaterThan(.98);
  });
  it('come out for the last runs of a chase, the last over and the end', () => {
    const s = { phase: 'ready', target: 95, score: 10, balls: 6, overs: 10 };
    expect(tension(s)).toBe(0);
    expect(tension({ ...s, score: 88 })).toBeGreaterThan(.7);
    expect(tension({ ...s, target: 0, balls: 55 })).toBeGreaterThan(.5);
    expect(tension({ ...s, phase: 'complete' })).toBe(1);
  });
});
