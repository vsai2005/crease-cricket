// How the arms go with the bat in every batting stroke (apps/web/src/render/armStyle.json).
//
// The recorded strokes have the bat's way right and the hands on it the wrong way round (see battingGrip.ts). With the hands as a batter has
// them, this looks for what the recording leaves open: how far the bat is rolled about its own handle out of the stance and in the finish
// (never while the ball is met), where the elbows are, and how steeply the handle lies across each palm; so that the wrists stay within what
// wrists do, the elbows outside the body, and everything moves smoothly from one moment to the next.
//
//   node tools/arm_style.mjs [arms.json]   the shoulders and the bat of every stroke as recorded, from tools/arm_data.mjs: [{ shot, k, sl, sr, chest, pelvis, o, q }]
import fs from 'node:fs';
import * as THREE from 'three';

const grip = JSON.parse(fs.readFileSync(new URL('./cricket/batting_grip.json', import.meta.url), 'utf8')), rows = JSON.parse(fs.readFileSync(process.argv[2] ?? new URL('./data/arms.json', import.meta.url), 'utf8'));
const D = Math.PI / 180, V = (...a) => new THREE.Vector3(...a), A = a => V(...a), clamp = THREE.MathUtils.clamp, smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const UPPER = .246, FORE = .238, PALM_Y = grip.handleEnd - grip.gloveHalfWidth - grip.gloveClearance, SWIVELS = 48, TILTS = [-24, -12, 0, 12];
/** As `stanceRoll` in apps/web/src/poses.ts. */
const rolled = k => -97 * (1 - smooth(k, .05, .29));
for (const r of rows) { const q = new THREE.Quaternion().fromArray(r.q); r.X = V(1, 0, 0).applyQuaternion(q); r.U = V(0, 1, 0).applyQuaternion(q); r.N = V(0, 0, 1).applyQuaternion(q); }

/** One arm for one moment: every place its elbow can have (a chest is 45 cm wide with the arms, and 31 deep), for every slant of the handle in the palm, and what each costs. */
function places(r, roll, top) {
  const out = [], a = (top ? grip.hold.top : grip.hold.bottom) * D, c = Math.cos(roll * D), s = Math.sin(roll * D), X = r.X.clone().multiplyScalar(c).addScaledVector(r.N, -s), N = r.N.clone().multiplyScalar(c).addScaledVector(r.X, s);
  const across = X.multiplyScalar(Math.cos(a)).addScaledVector(N, Math.sin(a)), palm = across.clone().cross(r.U).multiplyScalar(top ? -1 : 1), S = A(top ? r.sl : r.sr), toe = r.U.clone().negate(), pel = A(r.pelvis), chest = A(r.chest), body = new THREE.Line3(pel, chest.clone().addScaledVector(chest.clone().sub(pel).normalize(), .15)), on = V(), wide = A(r.sl).sub(A(r.sr)).normalize();
  for (const tilt of TILTS) {
    const d = (grip.hold.along + tilt) * D, f = across.clone().multiplyScalar(Math.cos(d)).addScaledVector(r.U, -Math.sin(d)), W = A(r.o).addScaledVector(r.U, PALM_Y - (top ? 0 : grip.spacing)).addScaledVector(palm, -grip.palmRadius - .012).addScaledVector(f, -.082 - grip.hold.seat);
    const v = W.clone().sub(S), L = v.length(), e = v.clone().normalize(), l = Math.min(L, UPPER + FORE - .001), wrist = S.clone().addScaledVector(e, l), x = (UPPER ** 2 - FORE ** 2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, UPPER ** 2 - x * x)), mid = S.clone().addScaledVector(e, x), t = toe.clone().addScaledVector(f, -toe.dot(f)).normalize();
    const b1 = V(1, 0, 0).addScaledVector(e, -e.x), one = b1.normalize(), two = e.clone().cross(one);
    for (let i = 0; i < SWIVELS; i++) {
      const ph = i / SWIVELS * 2 * Math.PI, way = one.clone().multiplyScalar(Math.cos(ph)).addScaledVector(two, Math.sin(ph)), E = mid.clone().addScaledVector(way, h), F = wrist.clone().sub(E).normalize();
      const bend = Math.acos(clamp(F.dot(f), -1, 1)) / D, flex = Math.asin(clamp(F.dot(palm), -1, 1)) / D, dev = Math.atan2(-F.dot(t), F.dot(f)) / D, off = E.clone().sub(body.closestPointToPoint(E, true, on)), side = off.dot(wide), far = Math.hypot(side / .225, Math.sqrt(Math.max(0, off.lengthSq() - side * side)) / .155);
      // Towards the thumb a wrist goes 25 degrees, towards the little finger 35, up and down 65; the elbow stays off the ribs and below the ear.
      const cost = (bend / 45) ** 2 + (Math.max(0, Math.abs(flex) - 55) / 12) ** 2 + (Math.max(0, dev - 30) / 14) ** 2 + (Math.max(0, -dev - 38) / 14) ** 2 + (Math.max(0, 1 - far) / .1) ** 2 + (Math.max(0, E.y - S.y - .1) / .05) ** 2 + Math.max(0, L - UPPER - FORE) * 40 + (tilt / 30) ** 2 * .3;
      out.push({ cost, bend, flex, dev, far, E, way, tilt });
    }
  }
  return out;
}
/** The cheapest smooth way through the moments of a stroke. `first` holds its beginning. */
function path(all, first, near) {
  const best = all.map(p => p.map(() => Infinity)), from = all.map(p => p.map(() => 0));
  all[0].forEach((p, j) => { best[0][j] = first === undefined || j === first ? p.cost : Infinity; });
  for (let i = 1; i < all.length; i++) for (let j = 0; j < all[i].length; j++) for (let m = 0; m < all[i - 1].length; m++) {
    if (best[i - 1][m] === Infinity) continue;
    const c = best[i - 1][m] + all[i][j].cost + near(all[i - 1][m], all[i][j]); if (c < best[i][j]) { best[i][j] = c; from[i][j] = m; }
  }
  let j = best.at(-1).indexOf(Math.min(...best.at(-1))); const way = []; for (let i = all.length - 1; i >= 0; i--) { way.unshift(j); j = from[i][j]; } return way;
}
const step = (p, q) => (p.E.distanceTo(q.E) / .06) ** 2 + ((p.tilt - q.tilt) / 12) ** 2 * .4;
const cheapest = (r, roll) => [true, false].reduce((c, top) => c + Math.min(...places(r, roll, top).map(p => p.cost)), 0);

const shots = [...new Set(rows.map(r => r.shot))].filter(s => s !== 'stance'), stance = rows.find(r => r.shot === 'stance'), out = { samples: 31, shots: {} }, wait = [true, false].map(top => { const p = places(stance, -97, top); return p.indexOf(p.reduce((a, b) => b.cost < a.cost ? b : a)); });
const ROLLS = Array.from({ length: 25 }, (_, i) => -180 + i * 15);
for (const shot of shots) {
  const R = rows.filter(r => r.shot === shot);
  // First the roll: none while the ball is met, then what suits both wrists best, turning no faster than wrists do.
  const costs = R.map(r => ROLLS.map(q => r.k < .47 ? (q === 0 ? 0 : Infinity) : cheapest(r, rolled(r.k) + q) + Math.abs(q) / 90)), hold = path(costs.map(c => c.map((cost, j) => ({ cost, q: ROLLS[j] }))), undefined, (p, q) => Math.abs(p.q - q.q) > 30 ? 1e6 : ((p.q - q.q) / 25) ** 2).map(j => ROLLS[j]);
  const even = hold.map((q, i) => i && i < hold.length - 1 ? (hold[i - 1] + 2 * q + hold[i + 1]) / 4 : q).map((q, i) => R[i].k <= .47 ? 0 : q);
  const arms = [true, false].map((top, n) => { const all = R.map((r, i) => places(r, rolled(r.k) + even[i], top)); return path(all, wait[n], step).map((j, i) => all[i][j]); });
  // The elbows a little smoother still than the grid they were looked for on.
  const soft = (list, get) => list.map((p, i) => { const v = get(p).clone().multiplyScalar(2); if (!i) return v.normalize(); // the stance, which all of them share
    v.add(get(list[i - 1])); if (i < list.length - 1) v.add(get(list[i + 1])); return v.normalize(); });
  out.shots[shot] = { roll: even.map(q => Math.round(q)), top: soft(arms[0], p => p.way).map(v => v.toArray().map(n => +n.toFixed(2))), bottom: soft(arms[1], p => p.way).map(v => v.toArray().map(n => +n.toFixed(2))), slant: arms.map(a => a.map((p, i) => !i ? p.tilt : Math.round(((a[i - 1] ?? p).tilt + 2 * p.tilt + (a[i + 1] ?? p).tilt) / 4))) };
  const show = a => a.filter((_, i) => i % 2 === 0).map(p => p.bend.toFixed(0)).join(' ');
  console.log(shot.padEnd(11), 'roll  ', even.filter((_, i) => i % 2 === 0).join(' ')); for (const [n, a] of arms.entries()) console.log(''.padEnd(11), n ? 'bottom' : 'top   ', show(a), '| off the body', Math.min(...a.map(p => p.far)).toFixed(2), '(1 = touching), most in a step', Math.max(...a.slice(1).map((p, i) => p.E.distanceTo(a[i].E))).toFixed(2), 'm');
}
fs.writeFileSync(new URL('../apps/web/src/render/armStyle.json', import.meta.url), JSON.stringify(out) + '\n');
console.log('armStyle.json', JSON.stringify(out).length, 'bytes');
