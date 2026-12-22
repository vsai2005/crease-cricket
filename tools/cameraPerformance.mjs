// Local synthetic camera only. Requires the procedural avatar fixture from makeavatarvideo.mjs.
// Use --match for a production over. Default alternates fielding budgets in dev free practice.
import { chromium, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { accessSync } from 'node:fs';
import { loadavg } from 'node:os';
import { execFileSync } from 'node:child_process';

// Query the host between windows so sampling does not interrupt a draw.
// System pressure reflects every running app. It is not a temperature.
function thermalState(){
  if(!windows || process.platform!=='darwin')return undefined;
  const raw=execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',
    "ObjC.import('Foundation'); $.NSProcessInfo.processInfo.thermalState"],
    {encoding:'utf8',timeout:5000}).trim();
  const state=['nominal','fair','serious','critical'][Number(raw)];
  if(!raw || !state)throw Error('No Mac thermal state available');
  if(state==='critical')throw Error('Stopping because macOS reports critical thermal pressure');
  return state;
}

const base=new URL(process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45288');
if(!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Use a loopback server');
const file=resolve('test-results/motion/avatar.y4m');
accessSync(file);
const match=process.argv.includes('--match');
const offline=process.argv.includes('--offline');
// Repeat unchanged free practice windows to check sustained tracking on the dev server.
const windows=Number(process.env.SUSTAIN_WINDOWS ?? 0);
if(!Number.isInteger(windows)||windows<0||windows>120)throw Error('Choose 0 to 120 windows');
if(windows&&(match||offline))throw Error('Sustained sampling requires free practice');
const seconds=Number(process.env.SAMPLE_SECONDS ?? 15);
if(!(seconds>=5 && seconds<=600))throw Error('Choose 5 to 600 seconds');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+file]});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  if(process.argv.includes('--cpu-pressure')){
    const session=await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate',{rate:2});
    console.log('Chrome CPU slowdown 2x');
  }
  page.setDefaultTimeout(120000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let deliveries=0;
  page.on('console',msg=>{
    if(!msg.text().startsWith('crease-delivery '))return;
    const sample=JSON.parse(msg.text().slice('crease-delivery '.length));
    if(sample.stage==='delivery')deliveries++;
    console.log(JSON.stringify(sample));
  });
  const url=new URL('/?seed=2026&gfx=performance&perf=1&probe=1',base);
  if(process.argv.includes('--small'))url.searchParams.set('input','240');
  if(process.argv.includes('--cpu'))url.searchParams.set('delegate','cpu');
  if(process.argv.includes('--unbatched'))url.searchParams.set('cameraBatch','0');
  const overlay=page.locator('.perf-overlay');
  async function startCamera(){
    await page.goto(url.href);
    await page.getByRole('button',{name:/Quick match/}).click();
    if(offline)await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
    await page.getByLabel('Control mode').selectOption('camera');
    if(!match)await page.getByRole('combobox',{name:'Session'}).selectOption('free');
    await page.getByRole('button',{name:/Set up camera/}).click();
    await page.getByRole('button',{name:'Enable camera'}).click();
    await page.waitForFunction(()=>!!(window.__arena?.liveBody && window.__arena.liveBat));
    await expect(overlay).toContainText('trusted/s',{timeout:15000});
  }
  await startCamera();
  if(offline){
    const saved=await page.evaluate(async()=>{
      const keys=await caches.keys();
      const cache=await caches.open(keys.find(k=>k.startsWith('crease-precache-')));
      return (await cache.keys()).map(r=>new URL(r.url).pathname);
    });
    expect(saved).toContain('/models/pose_landmarker_lite.task');
    expect(saved.some(p=>p.startsWith('/wasm/vision_wasm_')&&p.endsWith('.wasm'))).toBe(true);
    await page.context().setOffline(true);
    await startCamera();
    console.log('Offline reload tracked a generated batter.');
  }else if(match){
    const balls=process.argv.includes('--three')?3:1;
    for(let i=0;i<balls;i++){
      await page.locator('.over-history .done').nth(i).waitFor();
      console.log('Delivery',i+1,'load',loadavg()[0],await overlay.innerText());
    }
    expect(deliveries).toBeGreaterThanOrEqual(balls);
  }else{
    const order=windows?Array(windows).fill(false):process.argv.includes('--reverse')?[false,true,true,false]:[true,false,false,true];
    const initialThermal=thermalState();
    for(const [index,baseline] of order.entries()){
      const data=await page.evaluate(async({baseline,seconds})=>{
        const arena=window.__arena,m=window.__motion,stats=m.stats;
        if(baseline)Object.defineProperty(arena,'cameraFieldBudget',{configurable:true,value:false});
        const draw=arena.draw, duration=[], times=[], detached=[];
        arena.draw=function(...args){
          const t=performance.now();
          draw.apply(this,args);
          const end=performance.now();
          duration.push(end-t);
          times.push(end);
          detached.push(this.fielders.filter(f=>!f.root.parent).length);
        };
        try{
          await new Promise(r=>setTimeout(r,3000));
          times.length=duration.length=detached.length=0;
          const trusted=m.quality.trusted.count,accepted=stats.results,skipped=stats.captureSkipped;
          const start=performance.now();
          await new Promise(r=>setTimeout(r,seconds*1000));
          const elapsed=(performance.now()-start)/1000;
          const gaps=times.slice(1).map((t,i)=>t-times[i]);
          const n=stats.results-accepted;
          const pct=(v,p)=>v.length?v.slice().sort((a,b)=>a-b)[Math.ceil(v.length*p)-1]:null;
          const ages=n?stats.ages.slice(-n):[];
          return {baseline,elapsed,delegate:m.engine?.delegate,tier:window.__adaptive.tier.name,
            draws:times.length/elapsed,drawMs:pct(duration,.5),gap95:pct(gaps,.95),stalls:gaps.filter(t=>t>100).length,
            trusted:(m.quality.trusted.count-trusted)/elapsed,age:pct(ages,.5),age95:pct(ages,.95),
            skipped:stats.captureSkipped-skipped,detached:pct(detached,.5)};
        }finally{
          arena.draw=draw;
          if(baseline)delete arena.cameraFieldBudget;
        }
      },{baseline,seconds});
      console.log(JSON.stringify({window:index+1,...data,load:loadavg()[0],initialThermal,thermal:thermalState()}));
      expect(data.trusted).toBeGreaterThan(0);
      expect(data.draws).toBeGreaterThan(0);
    }
  }
  expect(errors).toEqual([]);
}finally{await browser.close();}
