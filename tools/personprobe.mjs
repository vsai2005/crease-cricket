import { chromium } from '@playwright/test';
const vid=process.argv[2];
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${vid}`]});
const ctx=await b.newContext({viewport:{width:1366,height:768},ignoreHTTPSErrors:true,permissions:['camera']});
const p=await ctx.newPage();p.on('console',m=>{if(m.text().startsWith('DBGFRAME')&&Math.random()<.15)console.log(m.text())});p.on('worker',w=>{console.log('WORKER started',w.url().slice(-60));w.on('console',m=>console.log('WCONSOLE',m.type(),m.text().slice(0,260)));w.on('close',()=>console.log('WORKER closed'));});p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,160)));p.on('console',m=>{if(/error|warn|fail|delegate|worker/i.test(m.text())&&!/XNNPACK|Feedback manager/.test(m.text()))console.log('CONSOLE',m.type(),m.text().slice(0,220))});
await p.goto(process.env.URL||'https://192.168.29.200:45174/');await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.click('.primary');await p.waitForTimeout(500);
await p.click('text=Enable camera');
let opened=false;
for(let i=0;i<20;i++){await p.waitForTimeout(1500);
  if(!opened&&await p.locator('.diag-toggle').count()){await p.click('.diag-toggle');opened=true;}
  const r=await p.evaluate(()=>({banner:document.querySelector('.position-guide')?.textContent,status:document.querySelector('.camera-preview span')?.textContent,diag:document.querySelector('.diag-body')?.innerText?.replace(/\n/g,' | ').slice(0,700),screen:document.querySelector('.score-hud')?'PLAYING':''}));
  console.log(((i+1)*1.5).toFixed(1)+'s',JSON.stringify(r));
  if(i===10)await p.screenshot({path:'test-results/shots/person-probe.png'});}
console.log('LOG',JSON.stringify((await p.evaluate(()=>JSON.parse(localStorage.getItem('crease.motionLog')||'[]'))).filter(e=>e.type==='status').map(e=>e.message).filter((m,i,a)=>a.indexOf(m)===i).slice(0,12)));
await b.close();
