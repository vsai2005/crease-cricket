import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1000,height:700}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
const views={helmet:{pos:[1.4,1.8,7.6],look:[-.65,1.65,9.5]},padside:{pos:[-3,1,10.5],look:[-.65,.7,9.5]}};
for(const [n,v] of Object.entries(views)){await p.evaluate(v=>{window.__arena.debug=v},v);await p.waitForTimeout(500);await p.screenshot({path:`test-results/shots/dbg-${n}.png`});}
await b.close();
