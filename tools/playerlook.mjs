// In-game face and kit close-ups of the keeper, outfielders, bowler and umpire, through the game's own materials
// (skinFinish, fitUnderKit, squad tints, fielding trim), with the dev-only fixed camera (window.__arena.debug).
// Dev server on :45173. Usage: node tools/playerlook.mjs <tag> [gfx=balanced] [out dir=test-results/shots]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [tag = 'x', gfx = 'balanced', out = 'test-results/shots'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://127.0.0.1:45173/?gfx=${gfx}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.fielders?.length > 9 && window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(2500);
await p.evaluate(() => { for (const el of document.querySelectorAll('.score-hud, .bottom-hud, .delivery-label, header, .hud-top, .shot-card, .verdict-flash, .touch-controls')) el.style.visibility = 'hidden'; });
// Actors: keeper, slot 1 (plain, cap), slot 2 (beard), slot 4 (sun hat), bowler, umpire.
const who = { keeper: 'f0', plain: 'f1', beard: 'f2', hat: 'f4', bowler: 'bowler', umpire: 'u0' };
for (const [name, id] of Object.entries(who)) {
  const view = await p.evaluate(id => {
    const a = window.__arena, V = a.ball.position.constructor;
    const actor = id === 'bowler' ? a.bowler : id[0] === 'u' ? a.umpires[+id.slice(1)] : a.fielders[+id.slice(1)];
    actor.root.updateMatrixWorld(true);
    const head = actor.rig.b('Head').getWorldPosition(new V());
    const fwd = new V(0, 0, 1).applyQuaternion(actor.root.getWorldQuaternion(actor.root.quaternion.clone())).setY(0).normalize();
    const pos = head.clone().addScaledVector(fwd, 1.1); pos.y -= .05;
    return { pos: pos.toArray(), look: [head.x, head.y - .12, head.z] };
  }, id);
  await p.evaluate(v => { window.__arena.debug = v; }, view);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${out}/players-${tag}-${name}.png` });
}
console.log(JSON.stringify({ tag, gfx, errors: errs.length ? errs : 'none' }));
await b.close();
