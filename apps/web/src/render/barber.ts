import { MathUtils, SkinnedMesh, Vector3, type BufferAttribute, type BufferGeometry, type Object3D } from 'three';

/**
 * A short back and sides. The modelled hair lay two centimetres thick over the temples, thicker than on the crown, and came down over the
 * forehead: a wig, above all on the bowler, who plays without a cap. Every hair corner keeps its direction from the middle of the head; how
 * far it stands off the scalp is cut to what a barber leaves there, and the fringe goes up to a hairline. Done once, before anybody is dressed.
 */

/** The middle of the head in the pose it was modelled in. */
const MIDDLE = new Vector3(0, 1.655, 0);
const TURNS = 36, UPS = 19, STEP = 10;
/** Where the hair begins above the forehead (degrees up from the middle of the head). */
export const HAIRLINE = 20;

/** How long the hair may stand (m), `up` degrees above the ears and `turn` degrees from the face: a shadow at the nape and the temples, longest on top, a little more in front. */
export function length(up: number, turn: number): number {
  const s = MathUtils.smoothstep, back = s(Math.abs(turn), 100, 160), front = 1 - s(Math.abs(turn), 20, 60);
  const sides = MathUtils.lerp(.0016, .0045, s(up, -20, 28)) + .0012 * back * s(up, -10, 20), top = .0095 + .0045 * front;
  return MathUtils.lerp(sides, top, s(up, 26, 58));
}

const way = (out: Vector3, p: BufferAttribute, i: number) => out.fromBufferAttribute(p, i).sub(MIDDLE);
const turnOf = (v: Vector3) => Math.atan2(v.x, v.z) * MathUtils.RAD2DEG, upOf = (v: Vector3, r: number) => Math.asin(MathUtils.clamp(v.y / r, -1, 1)) * MathUtils.RAD2DEG;

/** The scalp: how far it is from the middle of the head in every direction (the ears do not count). */
export function scalp(skins: readonly BufferAttribute[]): (turn: number, up: number) => number {
  const grid = Array.from({ length: UPS }, () => new Array<number>(TURNS).fill(0)), v = new Vector3();
  for (const p of skins) for (let i = 0; i < p.count; i++) {
    way(v, p, i); const r = v.length(); if (r > .15 || r < .04 || Math.abs(v.x) > .079) continue;
    const a = MathUtils.euclideanModulo(Math.round(turnOf(v) / STEP), TURNS), e = Math.round(upOf(v, r) / STEP) + 9; grid[e][a] = Math.max(grid[e][a], r);
  }
  // A direction without a corner of its own takes the mean of its neighbours, round after round.
  for (let round = 0; round < 12; round++) for (let e = 0; e < UPS; e++) for (let a = 0; a < TURNS; a++) if (!grid[e][a]) {
    let sum = 0, n = 0; for (const [de, da] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const r = grid[e + de]?.[MathUtils.euclideanModulo(a + da, TURNS)]; if (r) { sum += r; n++; } } if (n) grid[e][a] = sum / n;
  }
  return (turn, up) => {
    const a = turn / STEP, e = MathUtils.clamp(up / STEP + 9, 0, UPS - 1.001), a0 = Math.floor(a), e0 = Math.floor(e), at = (y: number, x: number) => grid[y][MathUtils.euclideanModulo(x, TURNS)];
    return MathUtils.lerp(MathUtils.lerp(at(e0, a0), at(e0, a0 + 1), a - a0), MathUtils.lerp(at(e0 + 1, a0), at(e0 + 1, a0 + 1), a - a0), e - e0);
  };
}

/** Cuts one head of hair. */
export function cut(hair: BufferGeometry, skull: (turn: number, up: number) => number): void {
  const p = hair.attributes.position as BufferAttribute, v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    way(v, p, i); const r = v.length(), turn = turnOf(v); let up = upOf(v, r); const thick = r - skull(turn, up);
    // The fringe: what hangs over the forehead goes up to the hairline, higher at the corners.
    const front = 1 - MathUtils.smoothstep(Math.abs(turn), 38, 66), line = HAIRLINE + 6 * MathUtils.smoothstep(Math.abs(turn), 16, 40);
    if (front > 0 && up < line + 14) up = MathUtils.lerp(up, line + Math.max(0, up - 8) * 14 / (line + 6) * .6, front * (1 - MathUtils.smoothstep(up, line, line + 14)));
    const most = length(up, turn), edge = front * (1 - MathUtils.smoothstep(up, line - 1, line + 12));
    // Thick hair is cut down to its length; what lay close stays close, in the same order.
    const left = thick <= 0 ? thick : most * (1 - Math.exp(-thick / most)) * (1 - .75 * edge), far = skull(turn, up) + left, flat = Math.cos(up * MathUtils.DEG2RAD), a = turn * MathUtils.DEG2RAD;
    p.setXYZ(i, MIDDLE.x + Math.sin(a) * flat * far, MIDDLE.y + Math.sin(up * MathUtils.DEG2RAD) * far, MIDDLE.z + Math.cos(a) * flat * far);
  }
  p.needsUpdate = true;
  hair.computeVertexNormals();
}

/** Cuts the hair of everybody in the squad's file, under caps and without. Returns how many heads were cut. */
export function barber(squad: Object3D): number {
  let heads = 0;
  const cutAlready = squad.userData.barbered; if (cutAlready) return 0;
  for (const who of ['ash', 'oak', 'elm']) {
    const skins: BufferAttribute[] = []; squad.getObjectByName(`Squad_Skin_${who}`)?.traverse(o => { if (o instanceof SkinnedMesh) skins.push(o.geometry.attributes.position as BufferAttribute); });
    if (!skins.length) continue;
    const skull = scalp(skins);
    for (const name of [`Squad_Hair_${who}`, `Squad_HairCap_${who}`]) squad.getObjectByName(name)?.traverse(o => { if (o instanceof SkinnedMesh) { cut(o.geometry as BufferGeometry, skull); heads++; } });
  }
  squad.userData.barbered = true;
  return heads;
}
