import { chromium, devices } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const ctx=await b.newContext({...devices['Pixel 7 landscape'],ignoreHTTPSErrors:true,permissions:['camera']});
const p=await ctx.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,160)));
await p.goto('https://192.168.29.200:45174/?seed=2026');await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.click('.primary');await p.waitForTimeout(500);
await p.click('text=Enable camera');await p.waitForTimeout(14000);
console.log('banner:',await p.evaluate(()=>document.querySelector('.position-guide')?.textContent),'| autoStart checkbox:',await p.locator('text=Start automatically').count());
await p.screenshot({path:'test-results/shots/guide-mobile.png'});await b.close();
