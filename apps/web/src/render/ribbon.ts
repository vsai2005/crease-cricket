import * as THREE from 'three';

/**
 * The lit ribbon that runs round the front of each tier, as in every modern ground: one long LED board with the ground's
 * own name on it. It moves slowly, and shows the four, the six and the wicket when they come. One mesh, one picture.
 */
export const RIBBON_ROWS = ['', 'FOUR', 'SIX', 'OUT'] as const;
export type RibbonWord = typeof RIBBON_ROWS[number];
const WIDE = 2048, ROW = 64, ROWS = RIBBON_ROWS.length;
export const RIBBON_HIGH = 1.15; // metres
const TURNS = 15; // times the picture goes round the ground: about 37 m each, so the letters keep their shape
const FACE = .22; // how far it stands in front of the trim it covers

const LOOK: Record<RibbonWord, { words: string[]; ground: string; ink: string; mark: string }> = {
  '': { words: ['CREASE', 'HORIZON OVAL', 'CREASE', 'CRICKET LIVE'], ground: '#0c1636', ink: '#e9edf6', mark: '#e2ab3a' },
  FOUR: { words: ['FOUR', 'FOUR', 'FOUR', 'FOUR', 'FOUR', 'FOUR'], ground: '#1238dc', ink: '#ffffff', mark: '#ffd21f' },
  SIX: { words: ['SIX', 'SIX', 'SIX', 'SIX', 'SIX', 'SIX'], ground: '#ffc414', ink: '#0a1038', mark: '#d0111f' },
  OUT: { words: ['WICKET', 'WICKET', 'WICKET', 'WICKET', 'WICKET'], ground: '#0e1116', ink: '#ff5a4a', mark: '#ffffff' },
};

function paint(c: CanvasRenderingContext2D) {
  RIBBON_ROWS.forEach((row, i) => {
    const { words, ground, ink, mark } = LOOK[row], y = i * ROW, step = WIDE / words.length;
    c.fillStyle = ground; c.fillRect(0, y, WIDE, ROW);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 50px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    (c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '4px';
    words.forEach((word, k) => {
      c.fillStyle = ink; c.fillText(word, (k + .5) * step, y + ROW / 2 + 1, step * .72);
      // A cricket ball with its seam between the words.
      c.fillStyle = mark; c.beginPath(); c.arc(k * step + (k ? 0 : 20), y + ROW / 2, 14, 0, Math.PI * 2); c.fill();
      c.strokeStyle = ground; c.lineWidth = 3; c.beginPath(); c.arc(k * step + (k ? 0 : 20) - 15, y + ROW / 2, 16, -.75, .75); c.stroke();
    });
  });
}

interface Corner { x: number; z: number; turn: number }
/** The strips that a ribbon covers: every upright face that looks into the ground, from one corner to the next. */
export function ribbonFaces(position: ArrayLike<number>, index: ArrayLike<number>, reach = 90) {
  const faces = new Map<string, { a: Corner; b: Corner; low: number; high: number }>();
  for (let t = 0; t < index.length; t += 3) {
    const p = [0, 1, 2].map(k => { const v = index[t + k] * 3; return [position[v], position[v + 1], position[v + 2]] as const; });
    const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2], wx = p[2][0] - p[0][0], wy = p[2][1] - p[0][1], wz = p[2][2] - p[0][2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, size = Math.hypot(nx, ny, nz);
    const mx = (p[0][0] + p[1][0] + p[2][0]) / 3, mz = (p[0][2] + p[1][2] + p[2][2]) / 3, r = Math.hypot(mx, mz * .945);
    if (!size || r > reach || (nx * mx + nz * mz) / (size * Math.hypot(mx, mz)) > -.8) continue;
    const at = p.map(([x, , z]) => ({ x, z, turn: Math.atan2(z, x) }));
    if (Math.max(...at.map(v => v.turn)) - Math.min(...at.map(v => v.turn)) > Math.PI) for (const v of at) if (v.turn < 0) v.turn += 2 * Math.PI;
    at.sort((s, e) => s.turn - e.turn);
    const a = at[0], b = at[2], key = [a.x, a.z, b.x, b.z].map(v => v.toFixed(1)).join(), low = Math.min(p[0][1], p[1][1], p[2][1]), high = Math.max(p[0][1], p[1][1], p[2][1]);
    const known = faces.get(key);
    if (known) { known.low = Math.min(known.low, low); known.high = Math.max(known.high, high); }
    else faces.set(key, { a, b, low, high });
  }
  return [...faces.values()];
}

export class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly sheet: THREE.CanvasTexture;
  constructor(trims: readonly THREE.Mesh[], night: boolean) {
    const at: number[] = [], uv: number[] = [], index: number[] = [];
    for (const trim of trims) {
      const g = trim.geometry, order = g.index?.array ?? Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
      for (const { a, b, low, high } of ribbonFaces(g.attributes.position.array, order)) {
        const middle = (low + high) / 2, from = middle - RIBBON_HIGH / 2, to = middle + RIBBON_HIGH / 2, v = at.length / 3;
        for (const { x, z, turn } of [a, b]) {
          const k = 1 - FACE / Math.hypot(x, z), along = turn / (2 * Math.PI) * TURNS;
          at.push(x * k, from, z * k, x * k, to, z * k);
          uv.push(along, .04 / ROWS, along, .96 / ROWS);
        }
        index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const canvas = document.createElement('canvas');
    canvas.width = WIDE; canvas.height = ROW * ROWS;
    const c = canvas.getContext('2d')!, sheet = this.sheet = new THREE.CanvasTexture(canvas);
    sheet.colorSpace = THREE.SRGBColorSpace; sheet.wrapS = THREE.RepeatWrapping; sheet.anisotropy = 8; sheet.name = 'Ribbon';
    paint(c);
    void document.fonts?.load('700 50px "Barlow Condensed"').then(() => { paint(c); sheet.needsUpdate = true; }).catch(() => { /* The narrow stand-in stays. */ });
    // It gives its own light: a screen in the sun by day, the brightest line in the stands at night.
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name: 'Ribbon', map: sheet, side: THREE.DoubleSide, color: new THREE.Color().setScalar(night ? 1.25 : .92) }));
    this.mesh.name = 'Ribbon';
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false;
    this.show('', 0);
  }
  /** `time` in seconds. */
  show(word: RibbonWord, time: number) {
    const loud = word !== '';
    this.sheet.offset.set((time * (loud ? .14 : .018)) % 1, 1 - (RIBBON_ROWS.indexOf(word) + 1) / ROWS);
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.sheet.dispose(); }
}
