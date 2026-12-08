import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${process.argv[2]}`]});
const p=await (await b.newContext({viewport:{width:1280,height:720},permissions:['camera'],ignoreHTTPSErrors:true})).newPage();
await p.goto('https://192.168.29.200:45174/'+(process.env.Q||''));await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
if(process.env.LOW){await p.click('[aria-label="Open settings"]');await p.selectOption('.modal-backdrop select','low');await p.click('text=Save settings');}
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.selectOption('select >> nth=5','free');
await p.click('.primary');await p.waitForTimeout(500);await p.click('text=Enable camera');
await p.waitForFunction(()=>!!document.querySelector('.score-hud'),null,{timeout:90000});
await p.click('.diag-toggle');
for(let i=0;i<4;i++){await p.waitForTimeout(3000);console.log((await p.evaluate(()=>document.querySelector('.diag-body')?.innerText||'')).split('\n').filter(l=>/Engine|FPS|Inference|Camera→pose/.test(l)).join(' | '));}
await b.close();
