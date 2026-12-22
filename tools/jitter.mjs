import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${process.argv[2]}`]});
const p=await (await b.newContext({viewport:{width:1280,height:720},permissions:['camera']})).newPage();
await p.goto('http://127.0.0.1:45173/?seed=2026');await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.selectOption('select >> nth=5','free');
await p.click('.primary');await p.waitForTimeout(500);await p.click('text=Enable camera');
await p.waitForFunction(()=>window.__lastPose,null,{timeout:90000});await p.waitForTimeout(3000);
const rows=[];let last=-1;
for(let i=0;i<80;i++){await p.waitForTimeout(60);const r=await p.evaluate(()=>{const {frame:f}=window.__lastPose;const l=f.landmarks;const P=i=>[+l[i*4].toFixed(3),+l[i*4+1].toFixed(3),+l[i*4+3].toFixed(2)];return {t:Math.round(f.timestamp),lw:P(15),rw:P(16),le:P(13),re:P(14),ls:P(11)}});if(r.t!==last){rows.push(r);last=r.t;}}
console.log(rows.slice(0,25).map(r=>`${r.t} lw${r.lw} rw${r.rw} le${r.le}`).join('\n'));
console.log(JSON.stringify(await p.evaluate(()=>JSON.parse(localStorage.getItem('crease.motionLog')||'[]').filter(e=>e.type==='swing').slice(0,6))));
await b.close();
