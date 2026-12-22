import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1000,height:640}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
for(const [n,blend] of [['0',0],['half',.5],['full',1]]){
 await p.evaluate(b=>{window.__arena.debug={outcome:'bowled',blend:b,pos:[1.8,4.5,21],look:[0,1.2,9.5]}},blend);
 await p.waitForTimeout(500);await p.screenshot({path:`test-results/shots/dis-cam-${n}.png`,clip:{x:250,y:150,width:500,height:420}});}
await b.close();
