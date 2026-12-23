/**
 * Stage 8A stadium dressing: procedural additions to the stadium model, with no texture downloads.
 * - Floodlight glow on the four lamp heads of stadium.glb (measured lamp-cluster centres: x ±66.4, y 50.2, z ±75.9).
 *   Additive sprites only, with no real-time lights. The glow is subtle in daylight.
 * - A live big screen over the stadium's ScoreboardScreen panel (x -10.6..10.6, y 19.5..27.5, z -97.2). A canvas
 *   texture is redrawn only when the score line changes.
 */
import * as THREE from 'three';
import type { GameSnapshot } from '../../../packages/cricket';

export const LAMPS: [number, number, number][] = [[66.4, 50.2, -75.9], [66.4, 50.2, 75.9], [-66.4, 50.2, 75.9], [-66.4, 50.2, -75.9]];

export function addFloodlightGlow(scene: THREE.Scene, night: boolean) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // As light scatters in the air and in a lens: bright at the lamps, then a long thin tail with no edge to it.
  for (const [at, share] of [[0, 1], [.07, .62], [.16, .3], [.3, .125], [.48, .045], [.7, .013], [1, 0]]) gr.addColorStop(at, `rgba(244,246,255,${share})`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return LAMPS.map(([x, y, z]) => {
    // Pulled 1.5 m toward the ground centre, so the glow sits in front of the lamp panel, not inside the tower.
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: night ? .8 : .055 }));
    const k = 1 - 1.5 / Math.hypot(x, z);
    sp.position.set(x * k, y, z * k); sp.scale.setScalar(night ? 46 : 8); sp.name = 'FloodlightGlow'; sp.renderOrder = 1;
    scene.add(sp); return sp;
  });
}

/** Ball and player contact shadows share one instanced draw on every tier. */
export class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly transform = new THREE.Object3D();

  constructor(scene: THREE.Scene, capacity: number) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(0,0,0,1)');
    gradient.addColorStop(.55, 'rgba(0,0,0,.6)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 32, 32);
    const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('blobAlpha', this.alpha);
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float blobAlpha; varying float contactAlpha;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ncontactAlpha = blobAlpha;');
      shader.fragmentShader = 'varying float contactAlpha;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= contactAlpha;');
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.mesh.name = 'ContactShadows'; this.mesh.visible = false;
    this.transform.rotation.x = -Math.PI / 2;
    scene.add(this.mesh);
  }

  begin() { this.mesh.count = 0; }

  add(x: number, z: number, width: number, length: number, opacity: number) {
    this.transform.position.set(x, .006, z);
    this.transform.scale.set(width, length, 1);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(this.mesh.count, this.transform.matrix);
    this.alpha.setX(this.mesh.count++, opacity);
  }

  end() {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }
}

interface ScreenState { score: number; wickets: number; balls: number; target: number; overs: number; last: string; over: string[] }

/** The current over's deliveries as scoreboard marks: runs ('0'..'6'), 'W', or 'wd' / 'nb' (+ runs) for extras. */
export function thisOver(history: readonly { runs: number; wicket: boolean; extra?: string | null; legal?: boolean }[]): string[] {
  const marks: string[] = [];
  let legal = 0, over = 0;
  for (const h of history) {
    if (Math.floor(legal / 6) !== over) { over = Math.floor(legal / 6); marks.length = 0; } // a new over starts
    const extra = h.extra === 'wide' ? 'wd' : h.extra === 'no-ball' ? 'nb' : '';
    marks.push(h.wicket ? 'W' : extra ? extra + (h.runs > 1 ? h.runs - 1 : '') : String(h.runs));
    if (h.legal !== false) legal++;
  }
  return marks;
}

/** Live scoreboard on the stadium's big screen. */
export class BigScreen {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private key = '';
  private shown: unknown[] = [];
  /** The big moment on show: FOUR, SIX, OUT or nothing. */
  last: '' | 'FOUR' | 'SIX' | 'OUT' = '';
  constructor(scene: THREE.Scene) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 386; // 21.2 x 8 m panel
    this.ctx = cv.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // Unlit and not tone mapped (an LED screen emits its own light); fog off, so it stays readable from the far end.
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(20.6, 7.6), mat);
    this.mesh.position.set(0, 23.5, -97.1); this.mesh.name = 'BigScreen';
    scene.add(this.mesh);
    // The first use of a letter at a new size takes a slow phone up to 95 ms: every one is drawn here, while the game
    // loads, and not in the frame of the first four.
    for (const last of ['OUT', 'SIX', 'FOUR', '']) {
      this.draw({ score: 1234567890, wickets: 1234567890, balls: 7, target: 1999999999, overs: 10, last, over: ['0', '1', '2', '3', '4', '5', '6', 'W', 'wd'] });
    }
    this.draw({ score: 0, wickets: 0, balls: 0, target: 0, overs: 1, last: '', over: [] });
  }
  update(s: GameSnapshot) {
    // Nothing on the board changes in most frames: that is seen here, before the over is written out and compared.
    const now = [s.phase === 'result', s.score, s.wickets, s.balls, s.target, s.overs, s.history.length, s.history.at(-1)];
    if (now.every((v, i) => v === this.shown[i])) return;
    this.shown = now;
    const h = s.phase === 'result' ? s.history.at(-1) : undefined, last = h ? (h.wicket ? 'OUT' : h.runs === 6 ? 'SIX' : h.runs === 4 ? 'FOUR' : '') : '';
    this.last = last;
    const v: ScreenState = { score: s.score, wickets: s.wickets, balls: s.balls, target: s.target, overs: s.overs ?? 1, last, over: thisOver(s.history) };
    const key = JSON.stringify(v);
    if (key !== this.key) { this.key = key; this.draw(v); }
  }
  private draw(v: ScreenState) {
    const c = this.ctx, W = 1024, H = 386;
    const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#1a35c4'); bg.addColorStop(1, '#070f4a');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ffc414'; c.fillRect(0, 0, W, 10); c.fillRect(0, H - 10, W, 10);
    c.textBaseline = 'middle';
    c.font = '700 40px system-ui, sans-serif'; c.fillStyle = '#ffd11f'; c.textAlign = 'left'; c.fillText('CREASE', 44, 58);
    c.font = '600 30px system-ui, sans-serif'; c.fillStyle = '#c3cdf5'; c.textAlign = 'right'; c.fillText('HORIZON OVAL', W - 44, 58);
    if (v.last) {
      // Big moment: a boundary or wicket fills the screen during the result phase.
      c.textAlign = 'center'; c.font = '900 168px system-ui, sans-serif';
      c.fillStyle = v.last === 'OUT' ? '#ff3b4a' : '#ffd11f'; c.fillText(v.last, W / 2, 205);
    } else {
      c.textAlign = 'left'; c.font = '800 138px system-ui, sans-serif'; c.fillStyle = '#f3f1ea';
      c.fillText(String(v.score), 44, 192);
      const sw = c.measureText(String(v.score)).width;
      c.font = '700 84px system-ui, sans-serif'; c.fillStyle = '#c3cdf5'; c.fillText(`/${v.wickets}`, 52 + sw, 212);
      c.textAlign = 'right'; c.font = '600 40px system-ui, sans-serif'; c.fillStyle = '#ffffff';
      c.fillText(`OVERS ${Math.floor(v.balls / 6)}.${v.balls % 6} / ${v.overs}`, W - 44, 140);
      if (v.target) {
        const need = v.target - v.score, left = v.overs * 6 - v.balls;
        c.fillStyle = '#ffd11f';
        c.fillText(need > 0 ? `NEED ${need} OFF ${left}` : 'TARGET REACHED', W - 44, 200);
        c.font = '600 30px system-ui, sans-serif'; c.fillStyle = '#a9b5ea'; c.fillText(`TARGET ${v.target}`, W - 44, 252);
      }
    }
    // This over: one disc per ball (runs, W for a wicket, wd / nb for extras), the next ball outlined.
    c.textAlign = 'left'; c.font = '600 24px system-ui, sans-serif'; c.fillStyle = '#a9b5ea'; c.fillText('THIS OVER', 44, 328);
    const slots = Math.max(6, v.over.length + 1);
    for (let i = 0; i < Math.min(slots, 9); i++) {
      const x = 230 + i * 62, y = 328, b = v.over[i];
      c.beginPath(); c.arc(x, y, 24, 0, Math.PI * 2);
      if (b) { c.fillStyle = b === 'W' ? '#ff3b4a' : b === '4' || b === '6' ? '#ffd11f' : '#3454e6'; c.fill(); }
      else { c.strokeStyle = i === v.over.length ? '#ffd11f' : '#5a70e0'; c.lineWidth = 3; c.stroke(); }
      if (b) { c.fillStyle = b === '4' || b === '6' ? '#0a1038' : '#ffffff'; c.textAlign = 'center'; c.font = `700 ${b.length > 1 ? 18 : 26}px system-ui, sans-serif`; c.fillText(b, x, y + 1); }
    }
    this.tex.needsUpdate = true;
  }
}
