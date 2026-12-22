import { chromium } from '@playwright/test';
const hand=process.argv[2]||'left', key=process.argv[3]||'3';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1440,height:900}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);
await p.selectOption('select >> nth=1',hand);
await p.click('.primary');await p.waitForTimeout(500);
await p.keyboard.press('Digit'+key);
const t0=Date.now();
await p.waitForFunction(()=>document.getElementById('game-state')?.dataset.phase==='bowling',null,{timeout:20000});
await p.waitForFunction(()=>{const e=document.getElementById('game-state');return +e.dataset.time>0.5*+e.dataset.contact;},null,{timeout:20000});
await p.keyboard.press('Space');
for(let i=0;i<4;i++){await p.waitForTimeout(230);await p.screenshot({path:`test-results/shots/live-${hand}-${key}-${i}.png`});}
await b.close();
