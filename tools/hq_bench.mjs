import {chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';

// node tools/hq_bench.mjs main candidate   (one page at a time on the existing Vite server)
const dir=process.env.HQ_BENCH_DIR??'test-results/hq/pass4';
const previous=process.argv.slice(2).includes('pass4');
const reference=previous?'pass4':'main';
const ref=previous?'ea84feb':'eb1e2c275e2ffaf70c0150181ffe3fd3396583e7';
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
 page.on('pageerror',e=>console.error(e.message));
 page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())});
 const refs=[];
 await page.route('**/*',async route=>{
 const p=new URL(route.request().url()).pathname;
 if(version===reference){
 if(p==='/apps/web/src/main.tsx')return route.continue({url:origin+'/'+dir+p});
 if(!previous&&/^\/assets\/((batter|fielder|bowler|umpire|fielder_lod|equipment|stadium)\.glb|textures\/stadium_(apron_color|grass_color|pitch_(color|normal|roughness))\.png)$/.test(p)){
 refs.push(p);return route.fulfill({body:execFileSync('git',['show',ref+':public'+p],{maxBuffer:30000000}),contentType:p.endsWith('png')?'image/png':'model/gltf-binary'});
 }}
 return route.continue();
 });
 await page.goto(origin+'/?gfx='+tier+'&dscale=0&tod=day',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__arena?.umpires?.length,null,{timeout:180000});
 await page.evaluate(async()=>{const a=window.__arena;await a.ready;a.debug={pos:[0,7.5,-34],look:[0,.8,9]};a.setDynamicScale(.7)});
 console.log(version,tier,refs.join(','),await page.evaluate(()=>performance.getEntriesByType('resource').find(e=>e.name.includes('stadium.ts'))?.name));
 if(version===reference && ((!previous&&new Set(refs.filter(p=>p.endsWith('.glb'))).size!==7) ||
    !await page.evaluate(dir=>performance.getEntriesByType('resource').some(e=>e.name.includes('/'+dir+'/apps/web/src/stadium.ts')),dir)))
   throw Error('Incomplete reference');
 await page.waitForTimeout(3000);
 for(let k=0;k<3;k++)console.log(version,tier,JSON.stringify(await page.evaluate(()=>new Promise(resolve=>{
 const a=window.__arena,dt=[];let last;function tick(t){if(last!==undefined)dt.push(t-last);last=t;if(!dt.length||t-start<3000)return requestAnimationFrame(tick);
 const {calls,triangles}=a.renderer.info.render;
 resolve({calls,triangles,scale:a.renderScale,median:+dt.sort((x,y)=>x-y)[Math.floor(dt.length/2)].toFixed(1),frames:dt.length});}
 const start=performance.now();requestAnimationFrame(tick);
 }))));
 await page.screenshot({path:dir+'/'+version+'-'+tier+'.png'});
 await page.close();
 }
}finally{await browser.close()}
