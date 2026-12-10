/**
 * Stage 8A stadium dressing: procedural additions to the stadium model, with no texture downloads.
 * - Floodlight glow on the four lamp heads of stadium.glb (measured lamp-cluster centres: x ±66.4, y 50.2, z ±75.9).
 *   Additive sprites only, with no real-time lights. The glow is subtle in daylight.
 * - A live big screen over the stadium's ScoreboardScreen panel (x -10.6..10.6, y 19.5..27.5, z -97.2). A canvas
 *   texture is redrawn only when the score line changes.
 */
import * as THREE from 'three';
import type { GameSnapshot } from '../../../packages/cricket';

const LAMPS: [number, number, number][] = [[66.4, 50.2, -75.9], [66.4, 50.2, 75.9], [-66.4, 50.2, 75.9], [-66.4, 50.2, -75.9]];

export function addFloodlightGlow(scene: THREE.Scene, night: boolean) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,250,235,1)'); gr.addColorStop(.2, 'rgba(255,240,205,.6)'); gr.addColorStop(1, 'rgba(255,232,180,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return LAMPS.map(([x, y, z]) => {
    // Pulled 1.5 m toward the ground centre, so the glow sits in front of the lamp panel, not inside the tower.
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: night ? .58 : .055 }));
    const k = 1 - 1.5 / Math.hypot(x, z);
    sp.position.set(x * k, y, z * k); sp.scale.setScalar(night ? 14 : 6); sp.name = 'FloodlightGlow'; sp.renderOrder = 1;
    scene.add(sp); return sp;
  });
}

/** Ball and player contact shadows share one draw whenever the shadow map is off. */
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

/** Live scoreboard on the stadium's big screen. */
export class BigScreen {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private key = '';
  constructor(scene: THREE.Scene) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 386; // 21.2 x 8 m panel
    this.ctx = cv.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // Unlit and not tone mapped (an LED screen emits its own light); fog off, so it stays readable from the far end.
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(20.6, 7.6), mat);
    this.mesh.position.set(0, 23.5, -97.1); this.mesh.name = 'BigScreen';
    scene.add(this.mesh);
    this.draw({ score: 0, wickets: 0, balls: 0, target: 0, last: '' });
  }
  update(s: GameSnapshot) {
    const h = s.phase === 'result' ? s.history.at(-1) : undefined, last = h ? (h.wicket ? 'OUT' : h.runs === 6 ? 'SIX' : h.runs === 4 ? 'FOUR' : '') : '';
    const v = { score: s.score, wickets: s.wickets, balls: s.balls, target: s.target, last };
    const key = JSON.stringify(v);
    if (key !== this.key) { this.key = key; this.draw(v); }
  }
  private draw(v: { score: number; wickets: number; balls: number; target: number; last: string }) {
    const c = this.ctx, W = 1024, H = 386;
    const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1730'); bg.addColorStop(1, '#060d1c');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ff7a1a'; c.fillRect(0, 0, W, 10); c.fillRect(0, H - 10, W, 10);
    c.textBaseline = 'middle';
    c.font = '700 40px system-ui, sans-serif'; c.fillStyle = '#ff8a2a'; c.textAlign = 'left'; c.fillText('CREASE', 44, 62);
    c.font = '600 30px system-ui, sans-serif'; c.fillStyle = '#9fb3d6'; c.textAlign = 'right'; c.fillText('HORIZON OVAL', W - 44, 62);
    if (v.last) {
      // Big moment: a boundary or wicket fills the screen during the result phase.
      c.textAlign = 'center'; c.font = '900 168px system-ui, sans-serif';
      c.fillStyle = v.last === 'OUT' ? '#ff4a3d' : '#ffd23f'; c.fillText(v.last, W / 2, 212);
    } else {
      c.textAlign = 'left'; c.font = '800 150px system-ui, sans-serif'; c.fillStyle = '#ffffff';
      c.fillText(`${v.score}/${v.wickets}`, 44, 210);
      c.textAlign = 'right'; c.font = '600 44px system-ui, sans-serif'; c.fillStyle = '#c9d6ee';
      c.fillText(`OVER ${Math.floor(v.balls / 6)}.${v.balls % 6}`, W - 44, 170);
      if (v.target) c.fillText(`TARGET ${v.target}`, W - 44, 236);
    }
    c.textAlign = 'left'; c.font = '600 30px system-ui, sans-serif'; c.fillStyle = '#7f93b8';
    c.fillText('HORIZON XI  ·  FIRST INNINGS', 44, 334);
    this.tex.needsUpdate = true;
  }
}
