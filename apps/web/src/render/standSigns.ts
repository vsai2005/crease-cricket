import * as THREE from 'three';

/** The way out: sixteen tunnels in the back wall of the lower tier, each with its lit passage and a sign over it. One mesh, one picture. */
export const TUNNELS = 16;
const WIDE = 3.2, LOW = 6.8, LINTEL = 8.7, HIGH = 9.18;
/** Oval of the field side of the stands and how far outside it the back wall stands (tools/cricket/stadium.py). */
const OVAL = [64, 70] as const, WALL = 21.0;
const PICTURE = { wide: 1024, high: 1024, passage: 512, sign: 64 } as const;

/** Where tunnel `i` opens: the middle of the opening, the way along the wall, and the way into the ground (both length 1). */
export function tunnelAt(i: number) {
  const t = i / TUNNELS * Math.PI * 2, nx = Math.cos(t) / OVAL[0], nz = Math.sin(t) / OVAL[1], l = Math.hypot(nx, nz), out = [nx / l, nz / l] as const;
  return { x: OVAL[0] * Math.cos(t) + WALL * out[0], z: OVAL[1] * Math.sin(t) + WALL * out[1], along: [-out[1], out[0]] as const, inward: [-out[0], -out[1]] as const };
}

function paint(c: CanvasRenderingContext2D) {
  const { wide, passage, sign } = PICTURE;
  // The passage, seen straight on: walls that run together to a bright concourse, a row of lamps under the ceiling, people coming up.
  const fade = (x0: number, y0: number, x1: number, y1: number, ...stops: string[]) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const near = [0, 0, wide, passage], far = [wide * .34, passage * .24, wide * .66, passage * .74];
  const side = (fill: string | CanvasGradient, ...p: number[]) => { c.fillStyle = fill; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.fill(); };
  side(fade(0, 0, far[0], 0, '#23272c', '#8d8778'), near[0], near[1], far[0], far[1], far[0], far[3], near[0], near[3]);
  side(fade(wide, 0, far[2], 0, '#1f2328', '#857f71'), near[2], near[1], far[2], far[1], far[2], far[3], near[2], near[3]);
  side(fade(0, 0, 0, far[1], '#14171a', '#6d685c'), near[0], near[1], near[2], near[1], far[2], far[1], far[0], far[1]);
  side(fade(0, passage, 0, far[3], '#15181b', '#6a6456'), near[0], near[3], near[2], near[3], far[2], far[3], far[0], far[3]);
  c.fillStyle = fade(0, far[1], 0, far[3], '#fff3d8', '#d8c7a0', '#9a8c6e'); c.fillRect(far[0], far[1], far[2] - far[0], far[3] - far[1]);
  c.fillStyle = '#2d5fa8'; c.fillRect(far[0], far[1] + 46, far[2] - far[0], 22);
  for (let i = 0; i < 4; i++) { const k = 1 - (i + .4) / 4.2, half = 20 + 90 * k * k, y = far[1] * (1 - k * k * .92) - 4; c.fillStyle = '#fffbe9'; c.fillRect(wide / 2 - half, y, half * 2, 4 + 9 * k); }
  c.fillStyle = 'rgba(255,255,255,.14)'; for (const s of [0, 1]) { const x = s ? wide - 1 : 1; side('rgba(230,170,40,.55)', x, passage * .62, s ? far[2] : far[0], far[3] - 90, s ? far[2] : far[0], far[3] - 82, x, passage * .67); }
  for (const [x, tall, coat] of [[.42, 190, '#25324e'], [.55, 215, '#3b2a24'], [.61, 176, '#6b2a20']] as const) {
    const foot = far[3] + tall * .32, at = x * wide; c.fillStyle = coat;
    c.beginPath(); c.ellipse(at, foot - tall * .60, tall * .125, tall * .25, 0, 0, 7); c.fill(); c.fillStyle = '#15171b'; c.fillRect(at - tall * .085, foot - tall * .42, tall * .07, tall * .42); c.fillRect(at + tall * .015, foot - tall * .42, tall * .07, tall * .42);
    c.fillStyle = '#7a563f'; c.beginPath(); c.arc(at, foot - tall * .92, tall * .075, 0, 7); c.fill();
  }
  // The signs: the number of the block, and the way out in green.
  for (let i = 0; i < TUNNELS; i++) {
    const x = (i % 2) * wide / 2, y = passage + Math.floor(i / 2) * sign, w = wide / 2;
    c.save(); c.beginPath(); c.rect(x, y, w, sign); c.clip();
    c.fillStyle = '#0d1a33'; c.fillRect(x, y, w, sign); c.fillStyle = '#0a8a3e'; c.fillRect(x + w - 150, y, 150, sign); c.fillStyle = '#ffc92e'; c.fillRect(x, y + sign - 5, w - 150, 5);
    c.textBaseline = 'middle'; c.font = '700 44px "Barlow Condensed", "Arial Narrow", Arial, sans-serif'; (c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '3px';
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.fillText(`BLOCK ${i + 1}`, x + (w - 150) / 2, y + sign / 2 - 1); c.fillText('EXIT', x + w - 75, y + sign / 2 + 1);
    c.restore();
  }
}

/** The passages and the signs over them, two pictures to a tunnel. */
export function signGeometry(): THREE.BufferGeometry {
  const at: number[] = [], uv: number[] = [], index: number[] = [], { wide, high, passage, sign } = PICTURE;
  for (let i = 0; i < TUNNELS; i++) {
    const { x, z, along, inward } = tunnelAt(i);
    const quad = (low: number, top: number, half: number, off: number, u0: number, v0: number, u1: number, v1: number) => {
      const n = at.length / 3;
      // Seen from the field, `along` leads to the right.
      for (const [s, y, u, v] of [[-1, low, u0, v0], [1, low, u1, v0], [-1, top, u0, v1], [1, top, u1, v1]]) { at.push(x + along[0] * half * s + inward[0] * off, y, z + along[1] * half * s + inward[1] * off); uv.push(u, v); }
      index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    };
    quad(LOW, LINTEL, WIDE / 2, 0, 0, 1 - passage / high, 1, 1);
    const u = (i % 2) / 2, y = passage + Math.floor(i / 2) * sign;
    quad(LINTEL, HIGH, WIDE / 2 + .06, .1, u, 1 - (y + sign) / high, u + .5, 1 - y / high);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(index);
  return geometry;
}

export function standSigns(night: boolean): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const { wide, high } = PICTURE, geometry = signGeometry();
  const canvas = document.createElement('canvas'); canvas.width = wide; canvas.height = high;
  const c = canvas.getContext('2d')!, picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 4; picture.name = 'StandSigns';
  paint(c);
  void document.fonts?.load('700 44px "Barlow Condensed"').then(() => { paint(c); picture.needsUpdate = true; }).catch(() => { /* The narrow stand-in stays. */ });
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name: 'StandSigns', map: picture, color: new THREE.Color().setScalar(night ? .95 : .62) }));
  mesh.material.addEventListener('dispose', () => picture.dispose());
  mesh.name = 'StandSigns'; mesh.matrixAutoUpdate = false;
  return mesh;
}
