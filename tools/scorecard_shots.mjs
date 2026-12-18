// Graphics scorecard: the same six frames for every graphics PR (Sai's scorecard), from fixed debug cameras.
// Usage: node tools/scorecard_shots.mjs [tag=baseline] [gfx=ultra] [url=http://127.0.0.1:45173/]
// Needs the dev server (debug cameras and __arena are dev-only). Writes test-results/scorecard/<tag>-<shot>.png.
// Phone fps comes from tools/phone_probe.mjs on the production build (see docs/GRAPHICS_V2.md).
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const [tag = 'baseline', gfx = 'ultra', url = 'http://127.0.0.1:45173/'] = process.argv.slice(2);
const OUT = 'test-results/scorecard';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const errors = [];

const desk = await browser.newPage({ viewport: { width: 1280, height: 720 } });
desk.on('pageerror', e => errors.push(String(e).slice(0, 200)));
const extra = process.env.SHOT_QUERY ? `&${process.env.SHOT_QUERY}` : ''; // e.g. SHOT_QUERY=tm=aces
await desk.goto(`${url}?gfx=${gfx}&dscale=0${extra}`);
await desk.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await desk.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
await desk.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
const frames = (n = 4) => desk.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const root = which => desk.evaluate(which => {
  const A = window.__arena;
  const a = which === 'batter' ? A.batter : which === 'bowler' ? A.bowler : which === 'keeper' ? A.fielders[0] : A.fielders[1];
  return a.root.position.toArray();
}, which);
const shoot = async (name, debug, cam) => {
  await desk.evaluate(d => { window.__arena.debug = d; }, { ...debug, pos: [0, 2, 0], look: [0, 1, 1] });
  await frames();
  const c = typeof cam === 'function' ? await cam() : cam;
  await desk.evaluate(([d, c]) => { window.__arena.debug = { ...d, pos: c.pos, look: c.look }; }, [debug, c]);
  await frames(6);
  await desk.screenshot({ path: `${OUT}/${tag}-${name}.png` });
};

// 1. End-on, behind the bowler at front-foot contact (broadcast-style, raised and well back).
await shoot('1-end-on-bowler', { bowlT: 19 / 30, bowlStyle: 'pace' }, { pos: [0, 9, -40], look: [0, 1.2, 9] });
// 2. Batter close-up at the top of the backlift, from the off side.
await shoot('2-batter-closeup', { shot: 'straight', progress: 0.2 }, async () => {
  const [x, , z] = await root('batter'); return { pos: [x + 3.2, 1.5, z - 2.2], look: [x, 1.1, z] };
});
// 3. Wide stadium.
await shoot('3-wide-stadium', {}, { pos: [-28, 34, -52], look: [0, 0, 8] });
// 4. Keeper and slips, from behind the batter's leg side.
await shoot('4-slips', { mode: 'keep-crouch' }, { pos: [-4, 2.4, 4], look: [1.5, 0.8, 15] });
// 5. Fielder mid-dive.
await shoot('5-fielder-dive', { mode: 'dive', k: 0.5 }, async () => {
  const [x, , z] = await root('fielder'); return { pos: [x + 3.5, 1.2, z + 1], look: [x, 0.6, z] };
});

// 6. Phone: live play in landscape (phones are landscape-only) plus the portrait screen.
const phone = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
phone.on('pageerror', e => errors.push(String(e).slice(0, 200)));
await phone.goto(extra ? `${url}?${extra.slice(1)}` : url);
await phone.getByRole('button', { name: 'Quick match' }).tap({ timeout: 180000 });
const start = phone.getByRole('button', { name: 'Start the over' });
await start.waitFor({ timeout: 180000 });
while (!(await start.isEnabled())) await phone.waitForTimeout(250);
await start.tap();
await phone.locator('.score-hud').waitFor();
await phone.waitForFunction(() => document.getElementById('game-state')?.dataset.stage === 'runup', null, { timeout: 30000 }).catch(() => {});
await phone.waitForTimeout(900);
await phone.screenshot({ path: `${OUT}/${tag}-6-phone-landscape.png` });
await phone.setViewportSize({ width: 390, height: 844 });
await phone.waitForTimeout(600);
await phone.screenshot({ path: `${OUT}/${tag}-6-phone-portrait.png` });

console.log(JSON.stringify({ tag, gfx, out: OUT, errors }));
await browser.close();
