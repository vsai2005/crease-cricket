import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage();await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
console.log(JSON.stringify(await p.evaluate(()=>{const o=[];window.__arena.batter.root.traverse(n=>{if(n.isMesh){const ms=Array.isArray(n.material)?n.material:[n.material];o.push(n.name+': '+ms.map(m=>m.name+'#'+m.color.getHexString()).join(','))}});return o}),null,1));
await b.close();
