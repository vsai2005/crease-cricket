import {chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';

// node tools/hq_bench.mjs main candidate   (one page at a time on the existing Vite server)
const dir=process.env.HQ_BENCH_DIR??'test-results/hq/pass4';
const previous=process.argv.slice(2).some(v=>v==='pass4'||v==='pass6');
const reference=process.argv.includes('pass6')?'pass6':previous?'pass4':'main';
const ref=reference==='pass6'?'92f1dc0':previous?'ea84feb':'eb1e2c275e2ffaf70c0150181ffe3fd3396583e7';
mkdirSync(dir,{recursive:true});
if(process.argv.slice(2).includes(reference)){
 const archive=execFileSync('git',['archive',ref,'apps/web/src','packages','tools/cricket/batting_grip.json','tools/cricket/bowling_timing.json'],{maxBuffer:16000000});
 execFileSync('tar',['-xf','-','-C',dir],{input:archive});
}
const origin='http://127.0.0.1:45173';
const browser=await chromium.launch({channel:'chrome',args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
try {
for(const tier of process.env.HQ_PERFORMANCE_ONLY ? ['performance'] : ['performance','balanced','ultra']) for(const version of process.argv.slice(2)){
 const page=await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
 await page.routeWebSocket('**/*',()=>{});
 page.on('pageerror',e=>console.error(e.message));
 page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())});
 const refs=[];
 await page.route('**/*',async route=>{
 const p=new URL(route.request().url()).pathname;
 if(version==='candidate'&&process.env.HQ_SOURCE&&p==='/apps/web/src/main.tsx')
   return route.continue({url:origin+'/'+process.env.HQ_SOURCE+p});
 if(version===reference){
 if(p==='/apps/web/src/main.tsx')return route.continue({url:origin+'/'+dir+p});
 if(!previous&&/^\/assets\/((batter|fielder|bowler|umpire|fielder_lod|equipment|stadium)\.glb|textures\/stadium_(apron_color|grass_color|pitch_(color|normal|roughness))\.png)$/.test(p)){
 refs.push(p);return route.fulfill({body:execFileSync('git',['show',ref+':public'+p],{maxBuffer:30000000}),contentType:p.endsWith('png')?'image/png':'model/gltf-binary'});
 }}
 return route.continue();
 });
 await page.goto(origin+'/?seed=2026&gfx='+tier+'&dscale=0&tod=day',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__arena?.umpires?.length,null,{timeout:180000});
 await page.evaluate(async()=>{const a=window.__arena;await a.ready;});
 if(reference==='pass6'){await page.waitForTimeout(1800);console.log(version,tier,'idle',await page.evaluate(async()=>{const a=window.__arena;let draws=0;const draw=a.draw.bind(a);a.draw=(...args)=>{draws++;return draw(...args)};await new Promise(r=>setTimeout(r,3000));a.draw=draw;return draws;}));}
 await page.evaluate(()=>{const a=window.__arena;a.debug={pos:[0,7.5,-34],look:[0,.8,9]};a.setDynamicScale(.7)});
 console.log(version,tier,refs.join(','),await page.evaluate(()=>performance.getEntriesByType('resource').find(e=>e.name.includes('stadium.ts'))?.name));
 if(version===reference && ((!previous&&new Set(refs.filter(p=>p.endsWith('.glb'))).size!==7) ||
    !await page.evaluate(dir=>performance.getEntriesByType('resource').some(e=>e.name.includes('/'+dir+'/apps/web/src/stadium.ts')),dir)))
   throw Error('Incomplete reference');
 await page.waitForTimeout(3000);
 const profiler=process.env.HQ_PROFILE && await page.context().newCDPSession(page);
 if(profiler){await profiler.send('Profiler.enable');await profiler.send('Profiler.start')}
 for(let k=0;k<Number(process.env.HQ_WINDOWS??10);k++)console.log(version,tier,JSON.stringify(await page.evaluate(()=>new Promise(resolve=>{
 const a=window.__arena,dt=[];let last;function tick(t){if(last!==undefined)dt.push(t-last);last=t;if(!dt.length||t-start<3000)return requestAnimationFrame(tick);
 const {calls,triangles}=a.renderer.info.render;
 resolve({calls,triangles,scale:a.renderScale,median:+dt.sort((x,y)=>x-y)[Math.floor(dt.length/2)].toFixed(1),frames:dt.length});}
 const start=performance.now();requestAnimationFrame(tick);
 }))));
 if(profiler){
 const {profile}=await profiler.send('Profiler.stop');
 const hits={};
 for(const {callFrame:f,hitCount:n} of profile.nodes){
 const key=f.url.split('/').pop()?.split('?')[0]+' '+f.functionName;
 hits[key]=(hits[key]??0)+n;
 }
 console.log(JSON.stringify(Object.entries(hits).sort((a,b)=>b[1]-a[1]).slice(0,40)));
 }
 await page.screenshot({path:dir+'/'+version+'-'+tier+'.png'});
 await page.close();
 }
}finally{await browser.close()}
