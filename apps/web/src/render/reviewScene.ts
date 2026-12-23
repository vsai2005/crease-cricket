import * as THREE from 'three';
import { BALL_RADIUS, BOWLER_CREASE_Z, STRIKER_CREASE_Z, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z } from '../../../../packages/cricket/config';

type Point = { x: number; y: number; z: number };
const LIGHT = { seen: '#ff3b2e', going: '#39a7ff', zone: '#3d8bff', ball: '#ffffff' } as const;

/** Where along the path (0 to 1) the ball pitched; `pitch` null: it never did. */
export function pitchedAt(track: readonly Point[], pitch: Point | null | undefined): number {
  if (!pitch || track.length < 3) return .55;
  let best = 0, near = Infinity;
  track.forEach((p, i) => { const d = Math.hypot(p.x - pitch.x, p.z - pitch.z); if (d < near) { near = d; best = i; } });
  return best / (track.length - 1);
}

/** What the third umpire's screens draw into the ground: the path of the ball, the lane between the wickets, the line of the crease. */
export class ReviewScene {
  readonly group = new THREE.Group();
  readonly ball: THREE.Mesh;
  private readonly tubes: { seen?: THREE.Mesh<THREE.TubeGeometry>; going?: THREE.Mesh<THREE.TubeGeometry> } = {};
  private readonly curves: { seen?: THREE.CatmullRomCurve3; going?: THREE.CatmullRomCurve3 } = {};
  private readonly lane: THREE.Mesh; private readonly wicket: THREE.LineSegments; private readonly crease: THREE.Mesh; private readonly marks: THREE.Mesh[];
  private readonly materials: THREE.Material[] = [];
  constructor() {
    const glow = (name: string, color: string, opacity: number, more: THREE.MeshBasicMaterialParameters = {}) => { const m = new THREE.MeshBasicMaterial({ name, color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, fog: false, side: THREE.DoubleSide, ...more }); this.materials.push(m); return m; };
    const length = 2 * WICKET_Z, lane = new THREE.PlaneGeometry(WICKET_WIDTH, length); lane.rotateX(-Math.PI / 2);
    this.lane = new THREE.Mesh(lane, glow('ReviewLane', LIGHT.zone, .34, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 })); this.lane.position.y = .016;
    const box = new THREE.BoxGeometry(WICKET_WIDTH, WICKET_HEIGHT, .05); this.wicket = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: LIGHT.ball, fog: false })); box.dispose();
    this.materials.push(this.wicket.material as THREE.Material); this.wicket.position.set(0, WICKET_HEIGHT / 2, WICKET_Z);
    // Seen from its end, the line needs a little width.
    this.crease = new THREE.Mesh(new THREE.BoxGeometry(3.6, .52, .016), glow('ReviewCrease', '#ffe45c', .55)); this.crease.position.y = .26;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS * 1.12, 20, 14), glow('ReviewBall', LIGHT.ball, 1));
    this.marks = [0, 1].map(i => { const g = new THREE.RingGeometry(.07, .115, 28); if (!i) g.rotateX(-Math.PI / 2); return new THREE.Mesh(g, glow('ReviewMark', LIGHT.ball, .95)); });
    this.group.add(this.lane, this.wicket, this.crease, this.ball, ...this.marks);
    this.group.name = 'ReviewScene'; this.group.visible = false;
    this.group.traverse(o => { o.frustumCulled = false; o.renderOrder = 6; });
  }

  /** `track`: from the hand to the pad; `predicted`: from the pad on to the stumps. */
  begin(track: readonly Point[], predicted: readonly Point[], pitch: Point | null | undefined) {
    this.clear();
    for (const [which, points, color] of [['seen', track, LIGHT.seen], ['going', predicted, LIGHT.going]] as const) {
      if (points.length < 2) continue;
      const curve = this.curves[which] = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p.x, Math.max(BALL_RADIUS, p.y), p.z)), false, 'centripetal');
      const steps = Math.max(12, points.length * 2), tube = this.tubes[which] = new THREE.Mesh(new THREE.TubeGeometry(curve, steps, BALL_RADIUS * .92, 10), new THREE.MeshBasicMaterial({ name: 'ReviewPath', color, transparent: true, opacity: .9, fog: false }));
      // Lit a little from above, or a tube in one colour is a flat ribbon.
      const n = tube.geometry.attributes.normal, shade = new Float32Array(n.count * 3); for (let i = 0; i < n.count; i++) shade.fill(.62 + .38 * Math.max(0, n.getY(i)) + .16 * Math.abs(n.getX(i)), i * 3, i * 3 + 3);
      tube.geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3)); tube.material.vertexColors = true;
      tube.frustumCulled = false; tube.renderOrder = 5; this.group.add(tube);
    }
    const hit = track.at(-1);
    if (pitch) this.marks[0].position.set(pitch.x, .02, pitch.z);
    this.marks[0].userData.at = pitch ? pitchedAt(track, pitch) : 2;
    if (hit) this.marks[1].position.set(hit.x, hit.y, hit.z - BALL_RADIUS * 1.4);
  }

  /** Shows this much of the two paths; null: none of it. */
  path(p: { seen: number; going: number } | null) {
    const on = p !== null; this.lane.visible = this.wicket.visible = this.ball.visible = on;
    for (const [which, k] of [['seen', p?.seen ?? 0], ['going', p?.going ?? 0]] as const) {
      const tube = this.tubes[which]; if (!tube) continue;
      const ring = tube.geometry.parameters.radialSegments * 6, steps = tube.geometry.parameters.tubularSegments;
      tube.visible = on && k > 0; tube.geometry.setDrawRange(0, Math.round(Math.min(1, k) * steps) * ring);
    }
    if (p) { const curve = p.going > 0 && this.curves.going ? this.curves.going : this.curves.seen; if (curve) curve.getPoint(Math.min(1, p.going > 0 ? p.going : p.seen), this.ball.position); }
    this.marks[0].visible = on && p!.seen >= this.marks[0].userData.at - 1e-3; this.marks[1].visible = on && p!.seen >= .999;
  }
  line(end: 'striker' | 'bowler' | null) { this.crease.visible = end !== null; if (end) this.crease.position.z = end === 'striker' ? STRIKER_CREASE_Z : BOWLER_CREASE_Z; }
  private clear() { for (const which of ['seen', 'going'] as const) { const t = this.tubes[which]; if (t) { t.removeFromParent(); t.geometry.dispose(); (t.material as unknown as THREE.Material).dispose(); } delete this.tubes[which]; delete this.curves[which]; } }
  dispose() { this.clear(); this.group.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose(); }); this.materials.forEach(m => m.dispose()); }
}
