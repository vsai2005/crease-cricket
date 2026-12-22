// Where fielders look while they throw, and where the keeper / bowler looks while he takes a throw. Plays seeded balls
// in the real renderer (own game, fixed 1/60 s steps) and prints the angle between chest / head and the target.
// PHONE=1: a touch screen, so gfx=performance takes the cheap phone path. LEAVE=1: the batter leaves every ball and the keeper's takes are measured instead.
// Usage: node tools/fieldaim.mjs [query] [seeds] [shots folder]. Dev server on :45173.
import fs from 'node:fs';
import { graphicsChrome } from './graphicsChrome.mjs';
const q = process.argv[2] || 'gfx=balanced', seeds = +(process.argv[3] ?? 24), dir = process.argv[4];
const b = await graphicsChrome();
const p = await b.newPage(process.env.PHONE ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 480, height: 400 } });
p.on('pageerror', e => console.error(e.message));
await p.goto(`http://127.0.0.1:45173/?seed=2026&${q}&dscale=0`);
await p.waitForFunction(() => window.__arena?.fielders?.length >= 10 && window.__arena.fieldMixers.size >= 10 && window.__arena.batter, null, { timeout: 180000 });
await p.waitForTimeout(3000);
const root = process.cwd();
await p.evaluate(async root => {
  window.requestAnimationFrame = () => 0; // the page's own game stops; this script draws
  window.__cricket = await import('/@fs' + root + '/packages/cricket/index.ts');
}, root);
await p.waitForTimeout(300);
const all = { throwChest: [], throwHead: [], windChest: [], windHead: [], takeChest: [], takeHead: [], takeHand: [], spin: [] }, sources = {};
let shots = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const r = await p.evaluate(({ seed, pics, leave }) => {
    const A = window.__arena, V = A.ball.position.constructor, { CricketGame } = window.__cricket;
    const make = () => {
      const g = new CricketGame({ seed, difficulty: 'practice' }); g.start();
      g.update(g.getSnapshot().contactTime ?? 1.6);
      if (!leave) g.swing(['straight', 'cover', 'pull', 'loft', 'defend', 'cover'][seed % 6], .82); return g;
    };
    // First pass, nothing drawn: the same seed gives the same ball, so only the frames around a throw need drawing.
    let first = -1, last = -1;
    { const g = make(); for (let i = 0; i < 900; i++) { g.update(1 / 60); const s = g.getSnapshot(), e = s.events ?? [];
      const thrown = e.findIndex(e => e.type === 'throw'); if (thrown < 0) { if (s.phase === 'ready') break; if (s.fielders.some(f => f.hasBall)) { if (first < 0) first = i; } else first = -1; continue; }
      if (s.ballHeld < 0) last = -1; else if (last < 0) last = i + 30; if (s.phase === 'ready' || (last > 0 && i >= last)) { last = i; break; } last = last < 0 ? -1 : last; }
      if (last < 0) last = 900; }
    if (leave) { first = -1; const g = make(); for (let i = 0; i < 400; i++) { g.update(1 / 60); if (g.getSnapshot().fielders[g.getSnapshot().ballHeld]?.role === 'keeper') { first = i; last = i + 30; break; } } }
    if (first < 0) return { wind: [], rel: [], take: [], img: [], spin: 0 };
    if (!leave) { const g = make(); let any = false; for (let i = 0; i < last && !any; i++) { g.update(1 / 60); any = !!g.getSnapshot().events?.some(e => e.type === 'throw'); } if (!any) return { wind: [], rel: [], take: [], img: [], spin: 0 }; }
    const g = make(), render = A.renderer.render;
    const actorOf = (s, f) => A.actorFor(f, s);
    const fwd = a => { const l = a.rig.b('upperarm_l').getWorldPosition(new V()), r = a.rig.b('upperarm_r').getWorldPosition(new V()); const x = l.sub(r); return Math.atan2(-x.z, x.x); };
    const head = a => { const Q = a.root.quaternion.constructor, q = a.rig.b('Head').getWorldQuaternion(new Q()).multiply(a.look.headRest.clone().invert()), v = new V(0, 0, 1).applyQuaternion(q); return Math.atan2(v.x, v.z); };
    const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;
    const hist = [], out = { wind: [], rel: [], take: [], img: [], spin: 0 }; let flight = null, lastEv = 0;
    const cam = A.camera.clone();
    const snap = (a, name) => {
      const at = a.root.position, y = flight?.aim ?? a.root.rotation.y, sx = Math.sin(y + .75), sz = Math.cos(y + .75);
      cam.position.set(at.x + sx * 4.2, 1.6, at.z + sz * 4.2); cam.fov = 40; cam.aspect = A.renderer.domElement.width / A.renderer.domElement.height; cam.updateProjectionMatrix(); cam.lookAt(at.x, 1, at.z);
      A.renderer.setRenderTarget(null); A.renderer.clear(); A.renderer.render(A.scene, cam); out.draws = (out.draws ?? 0) + 1; out.img.push([name, A.renderer.domElement.toDataURL('image/jpeg', .85)]);
    };
    const yaws = new Map(), before = {};
    for (let i = 0; i < 900; i++) {
      g.update(1 / 60); const s = g.getSnapshot(); if (i < first - 40) continue; if (i > last) break;
      A.renderer.render = () => {}; A.draw(s, 1 / 60, false); A.renderer.render = render; // posed, not rasterised
      for (const f of s.fielders) { const a = actorOf(s, f); if (!a || !a.root.visible) { yaws.delete(f.id); continue; } const y = a.root.rotation.y, o = yaws.get(f.id); if (o !== undefined) out.spin = Math.max(out.spin, gap(y, o)); yaws.set(f.id, y); }
      const h = s.fielders.find(f => f.hasBall && (f.state === 'prepare-throw' || f.state === 'throw'));
      if (h) { const a = actorOf(s, h); if (a?.root.visible) hist.push({ id: h.id, st: h.state, t: h.stateTime, chest: fwd(a), head: head(a), x: h.x, z: h.z, src: a.poseSource }); }
      const evs = s.events ?? []; if (evs.length < lastEv) lastEv = 0;
      for (; lastEv < evs.length; lastEv++) {
        const e = evs[lastEv];
        if (e.type === 'throw') {
          const v = s.debug && s.ballVelocity ? s.ballVelocity : null, stumps = e.end === 'striker' ? 10.06 : -10.06;
          let aim = Math.atan2(-e.x, stumps - e.z);
          flight = { by: e.fielder, aim, role: s.fielders[e.fielder].role, detail: e.detail, end: e.end, from: { x: s.ball.x, z: s.ball.z }, n: 0, v };
        } else if ((flight || leave) && (e.type === 'collect' || e.type === 'catch')) {
          const f = s.fielders.find(f => f.id === e.fielder), a = actorOf(s, f);
          if (a) { const L = a.rig.b('middle_01_l').getWorldPosition(new V()), R = a.rig.b('middle_01_r').getWorldPosition(new V()), m = L.add(R).multiplyScalar(.5);
            // The ball came from the thrower.
            flight ??= { p: { x: 0, z: -9 }, srcs: before };
            const back = Math.atan2(flight.p.x - f.x, flight.p.z - f.z);
            out.take.push({ role: f.role, chest: Math.round(gap(fwd(a), back)), head: Math.round(gap(head(a), back)), hand: +m.distanceTo(new V(e.x, e.y, e.z)).toFixed(2), src: a.poseSource, at: a.root.worldToLocal(new V(e.x, e.y, e.z)).toArray().map(n => +n.toFixed(2)), hands: a.root.worldToLocal(m.clone()).toArray().map(n => +n.toFixed(2)), speed: +Math.hypot(f.vx, f.vz).toFixed(1), before: flight.srcs });
            if (pics) snap(a, 'take-' + f.role); out.after = { f: f.id, n: 0 }; }
          flight = null;
        }
      }
      if (leave && !flight && !out.after) { const k = s.fielders.find(f => f.role === 'keeper'), n = k.state + ':' + actorOf(s, k).poseSource; before[n] = (before[n] ?? 0) + 1; }
      if (flight) {
        flight.n++;
        if (flight.n === 3) { // the real direction of the throw
          const aim = Math.atan2(s.ball.x - flight.from.x, s.ball.z - flight.from.z); flight.aim = aim;
          for (const k of hist.filter(k => k.id === flight.by)) (k.st === 'throw' && k.t > .14 ? out.rel : out.wind).push({ role: flight.role, chest: gap(k.chest, aim), head: gap(k.head, aim), st: k.st, t: k.t, src: k.src, x: k.x, z: k.z, detail: flight.detail });
          hist.length = 0;
        }
        if (!flight.p || Math.hypot(s.ball.x - flight.p.x, s.ball.z - flight.p.z) > 0) flight.p = flight.q ?? { x: flight.from.x, z: flight.from.z };
        flight.q = flight.q2; flight.q2 = flight.q3; flight.q3 = { x: s.ball.x, z: s.ball.z };
        const k = s.fielders.find(f => f.role === (flight.end === 'striker' ? 'keeper' : 'bowler')), ka = k && actorOf(s, k); if (ka) (flight.srcs ??= {})[k.state + ':' + ka.poseSource] = (flight.srcs[k.state + ':' + ka.poseSource] ?? 0) + 1;
      }
      if (pics && h && (Math.abs(h.stateTime - .15) < .009)) snap(actorOf(s, h), h.state + '-' + h.role);
      if (pics && flight?.n === 4) snap(actorOf(s, s.fielders[flight.by]), 'released');
      if (out.after && pics && (++out.after.n === 12 || out.after.n === 3)) { snap(actorOf(s, s.fielders[out.after.f]), 'after-take'); }
      if (s.phase === 'ready' || (s.phase === 'result' && i > 700)) break;
    }
    return out;
  }, { seed, leave: !!process.env.LEAVE, pics: !!dir && seed <= 14 });
  for (const k of r.rel) { all.throwChest.push(k.chest); all.throwHead.push(k.head); }
  for (const k of r.wind) { all.windChest.push(k.chest); all.windHead.push(k.head); }
  for (const t of r.take) { all.takeChest.push(t.chest); all.takeHead.push(t.head); all.takeHand.push(t.hand * 100); console.log(seed, JSON.stringify(t)); }
  if (r.rel.length) { const e = r.rel.at(-1); console.log(seed, 'release', e.role, e.detail, e.src, 'chest', e.chest.toFixed(0), 'head', e.head.toFixed(0)); }
  all.spin.push(r.spin);
  if (dir) for (const [n, d] of r.img) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${dir}/${String(seed).padStart(2, '0')}-${shots++}-${n}.jpg`, Buffer.from(d.split(',')[1], 'base64')); }
}
for (const [k, v] of Object.entries(all)) { v.sort((a, b) => a - b); console.log(k.padEnd(11), 'n', v.length, 'median', v[v.length >> 1]?.toFixed(1), 'p90', v[Math.floor(v.length * .9)]?.toFixed(1), 'max', v.at(-1)?.toFixed(1)); }
await b.close();
