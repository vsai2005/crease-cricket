import { chromium } from '@playwright/test';
const vid=process.argv[2], session=process.argv[3]||'free';
const b=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${vid}`]});
const p=await (await b.newContext({viewport:{width:1280,height:720},permissions:['camera']})).newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);
await p.selectOption('select >> nth=2','camera');await p.waitForTimeout(200);
await p.selectOption('select >> nth=5',session);
await p.click('.primary');await p.waitForTimeout(500);
await p.click('text=Enable camera');
const t0=Date.now();let readyAt=0,playAt=0;
for(let i=0;i<45;i++){await p.waitForTimeout(1000);
 const st=await p.evaluate(()=>({status:document.querySelector('.camera-preview span')?.textContent,play:!!document.querySelector('.score-hud'),banner:document.querySelector('.position-guide')?.textContent}));
 if(!readyAt&&/Ready to play/.test(st.status||''))readyAt=Date.now()-t0;
 if(!playAt&&st.play){playAt=Date.now()-t0;await p.waitForTimeout(1500);await p.screenshot({path:`test-results/shots/v2-play-${session}.png`});}
 if(i===12)await p.screenshot({path:`test-results/shots/v2-camera-${session}.png`});
 if(i%5===0)console.log(i,JSON.stringify(st));}
const bat=await p.evaluate(()=>{const a=window.__arena;return a?.liveBat?{grip:a.liveBat.grip,tip:a.liveBat.tip}:null});
const swings=await p.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('crease.motionLog')||'[]').filter(e=>e.type==='swing').map(e=>[e.shot,e.peakSpeed,e.excursion,e.dur,e.screen])));console.log('swings logged from a still photo:',swings,'| HUD last swing:',await p.evaluate(()=>document.querySelector('.shot-select strong')?.textContent));
console.log('over:',await p.evaluate(()=>[...document.querySelectorAll('.over-history span')].map(x=>x.textContent).join(' ')),'| label:',await p.evaluate(()=>document.querySelector('.delivery-label h2')?.textContent));
console.log('readyAt',readyAt,'playAt',playAt,'liveBat',JSON.stringify(bat),'errors',JSON.stringify(errs.slice(0,3)));
await b.close();
