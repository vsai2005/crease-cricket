import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1000,height:700}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
const views={sky:{pos:[0,3,24],look:[0,14,-30]},sky2:{pos:[0,2,-20],look:[0,12,40]}};
for(const [n,v] of Object.entries(views)){await p.evaluate(v=>{window.__arena.debug=v},v);await p.waitForTimeout(500);await p.screenshot({path:`test-results/shots/dbg-${n}.png`});}
await b.close();
