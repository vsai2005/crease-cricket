import { chromium, devices } from '@playwright/test';
const url=process.env.URL||'https://192.168.29.200:45174/';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const ctx=await b.newContext({...devices['Pixel 7 landscape'],ignoreHTTPSErrors:true,permissions:['camera']});
const p=await ctx.newPage();const t0=Date.now();const T=()=>((Date.now()-t0)/1000).toFixed(1)+'s';
p.on('pageerror',e=>console.log(T(),'PAGEERR',e.message.slice(0,200)));
p.on('console',m=>{const x=m.text();if(!/XNNPACK/.test(x))console.log(T(),'console.'+m.type(),x.slice(0,200))});
p.on('requestfailed',r=>console.log(T(),'REQFAIL',r.url().slice(-80),r.failure()?.errorText));
p.on('response',r=>{if(/wasm|models|worker/i.test(r.url()))console.log(T(),r.status(),r.url().slice(-70))});
await p.goto(url);await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.click('.primary');await p.waitForTimeout(500);
await p.click('text=Enable camera');
let last='';for(let i=0;i<60;i++){await p.waitForTimeout(1000);const m=await p.evaluate(()=>document.querySelector('.camera-preview span')?.textContent);if(m!==last){console.log(T(),'STATUS:',m);last=m;}}
await b.close();
