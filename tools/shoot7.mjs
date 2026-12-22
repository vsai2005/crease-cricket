import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
for(const [n,vp] of [['mobile',{width:844,height:390}],['desktop',{width:1440,height:900}]]){
const p=await b.newPage({viewport:vp});p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.screenshot({path:`test-results/shots/l-${n}-lobby.png`});
await p.click('.primary');await p.waitForTimeout(400);await p.screenshot({path:`test-results/shots/l-${n}-setup.png`});
await p.click('.primary');await p.waitForTimeout(2500);await p.screenshot({path:`test-results/shots/l-${n}-play.png`});
await p.click('[aria-label="Pause game"]');await p.waitForTimeout(500);await p.screenshot({path:`test-results/shots/l-${n}-pause.png`});
await p.close();}
await b.close();
