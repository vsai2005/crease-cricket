import * as THREE from 'three';
import { expect, it } from 'vitest';
import { phonePitch, PITCH_PICTURE } from '../apps/web/src/render/phonePitch';
import { addPitchWear } from '../apps/web/src/surfaceDetail';

const ground = () => {
  const scene = new THREE.Scene(), own = new THREE.MeshStandardMaterial({ name: 'Stadium_Pitch' }), strip = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 23.2).rotateX(-Math.PI / 2), own);
  scene.add(strip); addPitchWear(own, [{ x: .3, z: 8, r: .2, depth: 1 }], 8.84, 1, new THREE.Texture());
  return { scene, own, strip };
};
const compile = (m: THREE.Material, lib: 'lambert' | 'basic') => { const { vertexShader, fragmentShader } = THREE.ShaderLib[lib], shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader, fragmentShader }; m.onBeforeCompile(shader as never, null as never); return shader; };

it('swaps the pitch for its picture on the Performance setting only, and back', () => {
  const { scene, own, strip } = ground(), pitch = phonePitch(scene, { night: false })!;
  pitch.show(true); expect(strip.material).toBe(pitch.material); pitch.show(false); expect(strip.material).toBe(own);
  pitch.show(true); pitch.dispose(); expect(strip.material).toBe(own);
  expect(phonePitch(new THREE.Scene(), { night: false })).toBeUndefined();
});

it('is painted once, with the shader of the full pitch, and costs three look-ups for its colour while playing', () => {
  const { scene } = ground(), pitch = phonePitch(scene, { night: true })!, drawn: { target: THREE.WebGLRenderTarget | null; material: THREE.Material }[] = []; let target: THREE.WebGLRenderTarget | null = null;
  const renderer = { autoClear: false, getRenderTarget: () => target, setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; }, render: (room: THREE.Scene) => { drawn.push({ target, material: (room.children[0] as THREE.Mesh).material as THREE.Material }); } } as never;
  pitch.draw(renderer); pitch.draw(renderer);
  expect(drawn).toHaveLength(1); expect([drawn[0].target!.width, drawn[0].target!.height]).toEqual([...PITCH_PICTURE]); expect(target).toBeNull();
  const pen = compile(drawn[0].material, 'basic'), play = compile(pitch.material, 'lambert');
  expect(pen.fragmentShader).toContain('#define PITCH_PICTURE'); expect(pen.fragmentShader).toContain('gl_FragColor = vec4(sqrt('); expect(pen.vertexShader).toContain('pwWorld.xz - pitchPlace.xy'); // an update of three.js that renames a chunk would show here
  const colour = play.fragmentShader.slice(play.fragmentShader.indexOf('vec4 strip ='), play.fragmentShader.indexOf('kept as roots'));
  expect(colour.match(/texture2D\(/g)).toHaveLength(3); expect(play.fragmentShader).toContain('stripSheen'); expect(play.fragmentShader).not.toContain('sd_fbm');
});
