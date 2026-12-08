import { chromium, devices } from '@playwright/test';
const url='https://192.168.29.200:45174/';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
for(const [name,dev] of [['pixel7-land',{...devices['Pixel 7 landscape']}],['iphone13-port',{...devices['iPhone 13']}],['iphone13-land',{...devices['iPhone 13 landscape']}]]){
 const ctx=await b.newContext({...dev,ignoreHTTPSErrors:true,permissions:['camera']});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150))});
 await p.goto(url);
 await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
 const secure=await p.evaluate(()=>({secure:isSecureContext,md:!!navigator.mediaDevices?.getUserMedia,wasm:typeof WebAssembly,worker:typeof Worker,webgl:!!document.createElement('canvas').getContext('webgl2')}));
 await p.click('.primary');await p.waitForTimeout(400);
 await p.selectOption('select >> nth=2','camera');await p.click('.primary');await p.waitForTimeout(800);
 await p.click('text=Enable camera');await p.waitForTimeout(9000);await p.click('.diag-toggle');await p.waitForTimeout(700);
 await p.screenshot({path:`test-results/shots/mob-${name}.png`});
 const diag=await p.evaluate(()=>document.querySelector('.motion-diag')?.textContent?.slice(0,200));
 console.log(name,JSON.stringify(secure),'diag:',diag,'errors:',JSON.stringify(errs.slice(0,3)));
 await ctx.close();}
await b.close();
