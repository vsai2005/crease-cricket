import * as THREE from 'three';
import { BOUNDARY } from '../../../../packages/cricket/config';
import { BRANDS } from './boards';

/**
 * The boundary cushions: three-cornered foam in printed white vinyl, laid along the rope end to end, as at every televised match. The rope
 * itself lies inside them; their inner foot is where the ball meets it. One draw call, twelve hundred triangles for the whole ground.
 */
const LENGTH = 2.04, GAP = .035, HIGH = .27, /** Inner foot, ridge and outer foot, counted outwards from the middle of the rope (m). */ INNER = -.11, RIDGE = .115, OUTER = .34;
const ROWS = 6, WIDE = 512, ROW = 64;

/** Where the cushions lie: both ends of each on the oval, all of one length. */
export function cushionEnds(): [number, number, number, number][] {
  const steps = 7200, at = (i: number) => { const a = i / steps * Math.PI * 2; return [Math.cos(a) * BOUNDARY.rx, Math.sin(a) * BOUNDARY.rz] as const; };
  const along = [0]; for (let i = 1; i <= steps; i++) { const [x, z] = at(i), [px, pz] = at(i - 1); along.push(along[i - 1] + Math.hypot(x - px, z - pz)); }
  const round = along[steps], count = Math.round(round / LENGTH), out: [number, number, number, number][] = [];
  const point = (s: number) => { let lo = 0, hi = steps; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (along[mid] <= s) lo = mid; else hi = mid; } const k = (s - along[lo]) / (along[hi] - along[lo]), [ax, az] = at(lo), [bx, bz] = at(hi); return [ax + (bx - ax) * k, az + (bz - az) * k] as const; };
  for (let i = 0; i < count; i++) { const [ax, az] = point((i / count) * round + GAP / 2), [bx, bz] = point(((i + 1) / count) * round - GAP / 2); out.push([ax, az, bx, bz]); }
  return out;
}

function print(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = WIDE; canvas.height = ROW * ROWS;
  const texture = new THREE.CanvasTexture(canvas), paint = () => {
    const c = canvas.getContext('2d'); if (!c) return;
    for (let row = 0; row < ROWS; row++) {
      const y = row * ROW, brand = BRANDS[row % BRANDS.length], shade = c.createLinearGradient(0, y, 0, y + ROW);
      shade.addColorStop(0, '#f4f5f3'); shade.addColorStop(.72, '#e4e6e4'); shade.addColorStop(1, '#a9ada8'); // scuffed and green-grey at the foot
      c.fillStyle = shade; c.fillRect(0, y, WIDE, ROW);
      c.fillStyle = brand.field[0]; c.textBaseline = 'middle'; c.textAlign = 'center'; c.font = `${brand.slant ? 'italic ' : ''}800 50px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
      c.fillText(brand.name, WIDE / 2, y + ROW * .47, WIDE * .8);
      c.fillStyle = brand.hue; c.fillRect(0, y + ROW - 7, WIDE, 4);
      c.fillStyle = '#b9bcb8'; c.fillRect(0, y, 4, ROW); c.fillRect(WIDE - 4, y, 4, ROW); // the seams at both ends
    }
    texture.needsUpdate = true;
  };
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.name = 'BoundaryCushions';
  paint();
  void document.fonts?.load('800 44px "Barlow Condensed"').then(paint).catch(() => { /* The narrow stand-in stays. */ });
  return texture;
}

export function ropeCushions(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  const at: number[] = [], uv: number[] = [], normal: number[] = [];
  const quad = (p: number[][], n: THREE.Vector3, u: number[][]) => { for (const k of [0, 1, 2, 0, 2, 3]) { at.push(...p[k]); uv.push(...u[k]); normal.push(n.x, n.y, n.z); } };
  cushionEnds().forEach(([ax, az, bx, bz], i) => {
    // Outwards from the middle of the ground, square to the cushion.
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), ox = dz / l, oz = -dx / l, side = ox * ax + oz * az > 0 ? 1 : -1, nx = ox * side, nz = oz * side;
    const p = (x: number, z: number, out: number, y: number) => [x + nx * out, y, z + nz * out], rise = RIDGE - INNER, fall = OUTER - RIDGE, li = Math.hypot(HIGH, rise), lo = Math.hypot(HIGH, fall);
    const v0 = 1 - (i % ROWS + 1) / ROWS, v1 = v0 + 1 / ROWS;
    // Seen from the field the words read left to right: does the way from a to b go to the right of somebody who looks at them?
    const u = dz * nx - dx * nz > 0 ? [0, 1] : [1, 0];
    quad([p(ax, az, INNER, 0), p(bx, bz, INNER, 0), p(bx, bz, RIDGE, HIGH), p(ax, az, RIDGE, HIGH)], new THREE.Vector3(-nx * HIGH / li, rise / li, -nz * HIGH / li), [[u[0], v0], [u[1], v0], [u[1], v1], [u[0], v1]]);
    quad([p(ax, az, RIDGE, HIGH), p(bx, bz, RIDGE, HIGH), p(bx, bz, OUTER, 0), p(ax, az, OUTER, 0)], new THREE.Vector3(nx * HIGH / lo, fall / lo, nz * HIGH / lo), [[u[1], v1], [u[0], v1], [u[0], v0], [u[1], v0]]);
    for (const [x, z, way] of [[ax, az, -1], [bx, bz, 1]] as const) { const n = new THREE.Vector3(dx / l * way, 0, dz / l * way); for (const q of [p(x, z, INNER, 0), p(x, z, RIDGE, HIGH), p(x, z, OUTER, 0)]) { at.push(...q); uv.push(.004, v0 + .1 / ROWS); normal.push(n.x, n.y, n.z); } }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ name: 'BoundaryCushions', map: print(), side: THREE.DoubleSide }));
  mesh.name = 'BoundaryCushions'; mesh.matrixAutoUpdate = false; mesh.castShadow = false; mesh.receiveShadow = true;
  return mesh;
}
