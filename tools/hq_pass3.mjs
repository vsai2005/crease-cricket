import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [step, ...selected] = process.argv.slice(2);
const base = 'test-results/hq/pass3';
const out = base + '/' + step;
await mkdir(out, { recursive: true });
const cameras = step === 'baseline' && !selected.length ? {} : JSON.parse(await readFile(base + '/cameras.json'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
  page.on('pageerror', e => console.error(e));
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 500)); });
  await page.goto('http://127.0.0.1:45173/?seed=2026&gfx=ultra&dscale=0&tod=day', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
  await page.evaluate(async () => { await window.__arena.ready; });
  const views = {
    drive: ['batter', null, [3.2, .16, 0], {shot:'straight', progress:.42}],
    cover: ['batter', null, [3.2, .16, 0], {shot:'cover', progress:.42}],
    sweep: ['batter', 'calf_l', [1.3,.25,-.74], {shot:'sweep', progress:.42}],
    crouch: ['keeper','calf_l', [.83,.26,-1.05]],
    gloves: ['keeper','hand_l', [.27,.08,-.72]],
    grip: ['batter','hand_l', [.47,.26,-.4]],
    fingers: ['bowler','hand_l', [.29,-.25,.54]],
    shirt: ['batter','spine_03', [.58,.12,-.89]],
    game: ['batter',null,[.35,1.68,-11.5]],
    team: ['slip',null,[1.25,.37,-3.6]],
    boots: ['batter','foot_r',[1.4,.48,-.62]],
    ball: ['ball',null,[.1,.06,-.15]],
    ...Object.fromEntries(['batter','keeper','bowler','umpire','slip'].flatMap(role =>
      [0,45,90,180].map(angle => {
        const t = angle*Math.PI/180;
        const sign = ['umpire','bowler'].includes(role) ? 1 : -1;
        return [role+angle,[role,'Head',[.66*Math.sin(t),role==='umpire'?-.21:-.055,sign*.66*Math.cos(t)]]];
      })))
  };
  for (const [key, [role,bone,offset,pose]] of Object.entries(views)) {
    if (selected.length && !selected.some(prefix => key.startsWith(prefix))) continue;
    await page.evaluate(({pose,role,key}) => {
      const a=window.__arena;
      a.setKit(key==='team'?'coloured':'whites');
      a.debug={pos:[0,2,0],look:[0,1,1],...(pose ?? (role==='keeper'?{mode:'keep-crouch'}:{shot:'straight',progress:0}))};
    }, {pose,role,key});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const {data,view,span} = await page.evaluate(({role,bone,offset,saved}) => {
      const a=window.__arena, cam=a.camera.clone(), r=a.renderer;
      const actor=({keeper:a.fielders[0], slip:a.fielders[1], umpire:a.umpires[0]})[role] ?? a[role];
      const point=o=>o.getWorldPosition(cam.position.clone());
      const center=role==='ball'?point(actor):bone?point(actor.rig.b(bone)):point(actor.root);
      if (!bone && role!=='ball') center.y=.89;
      if (bone==='Head') center.y+=.035;
      if (bone==='hand_l') center.y-=.065;
      if (role==='ball') actor.visible=true;
      if (role==='slip' && !bone) a.setKit('coloured');
      const view=saved??{target:center.toArray(),pos:center.toArray().map((v,i)=>v+offset[i])};
      cam.position.fromArray(view.pos); cam.lookAt(...view.target);
      cam.near=.005; cam.fov=36; cam.aspect=4/3; cam.updateProjectionMatrix();
      r.clear(); r.render(a.scene,cam);
      return {data:r.domElement.toDataURL().split(',')[1],view,
        span:point(a.batter.rig.b('foot_l')).distanceTo(point(a.batter.rig.b('foot_r')))};
    }, {role,bone,offset,saved:step==='baseline'?null:cameras[key]});
    if (step !== 'baseline' && !cameras[key]) throw new Error('Missing baseline camera for '+key);
    cameras[key]=view;
    await writeFile(out+'/'+key+'.png', Buffer.from(data,'base64'));
    console.log(key,span);
  }
  if(step==='baseline') await writeFile(base+'/cameras.json', JSON.stringify(cameras,null,2));
} finally { await browser.close(); }
