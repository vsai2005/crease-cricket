import * as THREE from 'three';
import { type OnWall, wallLight } from './boards';
import { ribbonFaces, type RibbonWord } from './ribbon';
import { membraneGlow } from './standDetail';

/**
 * What a night match has and a day match has not: lamps in the roof that answer to the game, the light of the boundary boards on the grass
 * in front of them, and phones held up in the dark stands. By day the sun drowns all three, and none of it is made.
 */

/** The roof lamps in the colour of the moment, on the cloth and on the people under it. Shared by every material that draws either. */
const MOMENT: Record<Exclude<RibbonWord, ''>, readonly [number, number, number]> = { FOUR: [.035, .13, .62], SIX: [.62, .33, .02], OUT: [.62, .05, .02] };
export type RoofLamps = RoofLights['uniforms'];
export class RoofLights {
  readonly uniforms = {
    roofGlow: { value: membraneGlow(true) },
    /** Where the wave of light is on its way round the roof, how deep it is, and how far a celebration has taken over (0 to 1). */
    roofWave: { value: new THREE.Vector3(0, .1, 0) },
  };
  private readonly calm = membraneGlow(true);
  private readonly hue = new THREE.Color();
  private readonly next = new THREE.Color();
  update(word: RibbonWord, dt: number) {
    const wave = this.uniforms.roofWave.value, on = word !== '';
    if (on) { this.next.setRGB(...MOMENT[word]); if (wave.z < .05) this.hue.copy(this.next); else this.hue.lerp(this.next, 1 - Math.exp(-dt * 5)); }
    wave.z += ((on ? 1 : 0) - wave.z) * (1 - Math.exp(-dt * (on ? 7 : 1.6)));
    if (wave.z < 1e-3 && !on) wave.z = 0;
    // Under two waves a second go past any one place, well below the three flashes that can hurt people.
    wave.x = (wave.x + dt * (.5 + 8.5 * wave.z)) % (Math.PI * 2);
    wave.y = .1 + .62 * wave.z;
    this.uniforms.roofGlow.value.copy(this.calm).lerp(this.hue, wave.z);
  }
}

/** How far from the boards their light is drawn (m), and how high a strip of light they are (m). */
const REACH = 18, TALL = 1.6;
/** What the lit grass sends back of a colour (green mostly, so little of a blue board), and how strongly its wet blades mirror. */
const BLADES = [.5, .8, .24] as const, DEW = .5;
/** Steps round the ground in which the colours of the boards are kept: about 0.85 m each. */
const ROUND = 512;

/** The bays of the ring of boards, in order round the ground, each with its board (render/boards.ts: two to a row of the sheet, eight rows). */
export function boardBays(g: THREE.BufferGeometry) {
  const count = (g.userData.once as number | undefined) ?? g.index?.count ?? g.attributes.position.count, { position, uv } = g.attributes;
  const order = Uint32Array.from({ length: count }, (_, i) => g.index?.getX(i) ?? i);
  return ribbonFaces(position.array, order).sort((a, b) => a.a.turn - b.a.turn).map(face => {
    let best = Infinity, id = 0; const x = (face.a.x + face.b.x) / 2, z = (face.a.z + face.b.z) / 2;
    for (let t = 0; t < order.length; t += 3) {
      const mean = (get: (i: number) => number) => (get(order[t]) + get(order[t + 1]) + get(order[t + 2])) / 3;
      const far = Math.hypot(mean(i => position.getX(i)) - x, mean(i => position.getZ(i)) - z);
      if (far < best) { best = far; id = Math.min(1, Math.max(0, Math.floor(mean(i => uv.getX(i)) * 2))) + 2 * Math.min(7, Math.max(0, Math.floor(mean(i => uv.getY(i)) * 8))); }
    }
    return { ...face, id };
  });
}

/**
 * The light of the boards on the ground before them, as one band round the ground: what the grass scatters, which fades within a few
 * metres, and what its wet blades mirror, a streak of the board's colour that runs towards whoever looks.
 */
export function boardGlow(boards: THREE.Mesh, on: OnWall = 0): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> & { show(on: OnWall): void } {
  const bays = boardBays(boards.geometry), colours = new Uint16Array(ROUND * 4), whole = Math.PI * 2;
  const show = (what: OnWall) => {
    const lights = [wallLight(what), wallLight(what, true)];
    for (const { a, b, id } of bays) {
      const light = lights[id % 2], from = Math.round(a.turn / whole * ROUND), to = Math.round(b.turn / whole * ROUND);
      for (let k = from; k < to; k++) [light.r, light.g, light.b, 1].forEach((v, c) => { colours[((k % ROUND + ROUND) % ROUND) * 4 + c] = THREE.DataUtils.toHalfFloat(v); });
    }
  };
  show(on);
  const round = new THREE.DataTexture(colours, ROUND, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  round.minFilter = round.magFilter = THREE.LinearFilter; round.wrapS = THREE.RepeatWrapping; round.needsUpdate = true;
  const at: number[] = [], edge: number[] = [], index: number[] = [];
  bays.forEach(({ a, b }) => {
    const v = at.length / 3;
    for (const p of [a, b]) { const r = Math.hypot(p.x, p.z); for (const d of [0, REACH]) { at.push(p.x * (1 - d / r), .03, p.z * (1 - d / r)); edge.push(r); } }
    index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1)); geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    name: 'BoardGlow', transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    uniforms: { round: { value: round } },
    vertexShader: 'attribute float edge; varying vec2 vAt; varying float vEdge; void main() { vAt = position.xz; vEdge = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`
      uniform sampler2D round; varying vec2 vAt; varying float vEdge;
      vec3 boardAt(vec2 p) { return textureLod(round, vec2(atan(p.y, p.x) * ${(1 / whole).toFixed(6)}, .5), 0.).rgb; }
      void main() {
        // What a long upright strip of light sends to the level ground before it.
        float away = vEdge - length(vAt), fade = smoothstep(${REACH.toFixed(1)}, ${(REACH * .4).toFixed(1)}, away);
        vec3 more = boardAt(vAt) * (1. - away / sqrt(away * away + ${(TALL * TALL).toFixed(2)})) * vec3(${BLADES.map(c => c.toFixed(2)).join(', ')});
        // The look that is thrown back by the ground goes on to the ring of boards and meets it at some height.
        vec2 look = vAt - cameraPosition.xz; float far = length(look); look /= max(far, .01);
        float b = dot(vAt, look), on = sqrt(max(b * b - dot(vAt, vAt) + vEdge * vEdge, 0.)) - b, slope = cameraPosition.y / max(far, .01), high = on * slope;
        float grazing = 1. - slope / sqrt(1. + slope * slope); grazing *= grazing * grazing * grazing;
        more += boardAt(vAt + look * on) * grazing * exp(-high * high * 1.1 - on * .13) * ${DEW.toFixed(2)};
        more *= fade;
        // Performance adds to a picture that is already in the screen's own values: by as much as this light changes floodlit grass there.
        const vec3 grass = vec3(.07, .16, .035);
        gl_FragColor = vec4(linearToOutputTexel(vec4(grass + more, 1.)).rgb - linearToOutputTexel(vec4(grass, 1.)).rgb, 1.);
      }`,
  });
  material.addEventListener('dispose', () => round.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'BoardGlow'; mesh.frustumCulled = mesh.matrixAutoUpdate = false; mesh.renderOrder = 1;
  return Object.assign(mesh, { show: (what: OnWall) => { show(what); round.needsUpdate = true; } });
}

/** Phones held up with their lamps on, swaying together. A few are always out; when it matters the stands are full of them. */
export const TORCHES = 2000;
export function phoneTorches(seats: Float32Array, clock: { crowdTime: { value: number } }) {
  const all = seats.length / 4, at = new Float32Array(TORCHES * 3), who = new Float32Array(TORCHES * 2);
  let state = 4242;
  const random = () => { state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39 | 0; return (state >>> 0) / 2 ** 32; };
  for (let k = 0; k < TORCHES; k++) {
    const i = Math.floor(random() * all) * 4;
    at.set([seats[i], seats[i + 1] + 1.75 + random() * .3, seats[i + 2]], k * 3); who.set([(k + .5) / TORCHES, random()], k * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3)); geometry.setAttribute('who', new THREE.BufferAttribute(who, 2));
  const uniforms = { crowdTime: clock.crowdTime, share: { value: .16 }, tall: { value: 720 } };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    name: 'PhoneTorches', uniforms, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec2 who; uniform float crowdTime, share, tall; varying float vLit;
      void main() {
        vec3 across = normalize(vec3(-position.z, 0., position.x));
        vec4 eye = modelViewMatrix * vec4(position + across * .28 * sin(crowdTime * 2.1 + who.y * .9) + vec3(0., .05 * sin(crowdTime * 4.2 + who.y * 6.), 0.), 1.);
        // A hand is never quite still: the beam points at the camera, then past it.
        vLit = smoothstep(who.x - .02, who.x, share) * (.55 + .45 * sin(crowdTime * (1.3 + who.y) + who.y * 40.));
        gl_Position = projectionMatrix * eye;
        gl_PointSize = vLit > .01 ? clamp(1.1 * tall * projectionMatrix[1][1] * .5 / -eye.z, 6., 40.) : 0.;
        if (vLit <= .01) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: /* glsl */`
      varying float vLit;
      void main() {
        float r = length(gl_PointCoord - .5) * 2., core = smoothstep(.3, .1, r), halo = (1. - r) * (1. - r) * step(r, 1.);
        gl_FragColor = vec4(vec3(.86, .93, 1.) * (core * 2.6 + halo * .34) * vLit, 1.);
      }`,
  }));
  points.name = 'PhoneTorches'; points.frustumCulled = points.matrixAutoUpdate = false; points.renderOrder = 2;
  let share = .16;
  return {
    points,
    /** `much`: how much it matters right now, 0 to 1. `tall`: height of the picture in pixels. */
    update(much: number, dt: number, tall: number) {
      share += (.16 + .84 * much - share) * (1 - Math.exp(-dt * 1.4));
      uniforms.share.value = share; uniforms.tall.value = tall;
    },
    dispose() { geometry.dispose(); points.material.dispose(); },
  };
}

/** How much hangs on the next ball, 0 to 1: the last runs of a chase, the last over of an innings, and the end of the match. */
export function tension(s: { phase: string; target: number; score: number; balls: number; overs?: number }): number {
  if (s.phase === 'complete') return 1;
  const need = s.target > 0 ? s.target - s.score : Infinity, left = (s.overs ?? Infinity) * 6 - s.balls;
  return Math.max(need > 0 ? THREE.MathUtils.clamp(1.25 - need / 16, 0, 1) : 0, left <= 6 ? .55 : 0);
}
