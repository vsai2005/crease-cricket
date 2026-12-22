import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${process.argv[2]}`]});
const p=await (await b.newContext({viewport:{width:1366,height:768},permissions:['camera']})).newPage();
await p.goto('http://127.0.0.1:45173/?seed=2026');await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:90000});
await p.click('.primary');await p.waitForTimeout(300);await p.selectOption('select >> nth=2','camera');await p.click('.primary');await p.waitForTimeout(500);
await p.click('text=Enable camera');await p.waitForFunction(()=>window.__lastPose,null,{timeout:90000});
for(let i=0;i<4;i++){await p.waitForTimeout(1500);
 console.log(JSON.stringify(await p.evaluate(()=>{const {frame:f,stale,age}=window.__lastPose,l=f.landmarks,a=f.aspectRatio;const P=i=>({x:+(l[i*4]).toFixed(3),y:+(l[i*4+1]).toFixed(3),v:+(l[i*4+3]).toFixed(2)});
  const x=i=>l[i*4]*a,y=i=>l[i*4+1];const sw=Math.hypot(x(12)-x(11),y(12)-y(11));
  return {stale,age:Math.round(age),aspect:+a.toFixed(3),shoulders:[P(11),P(12)],wrists:[P(15),P(16)],hips:[P(23),P(24)],sw:+sw.toFixed(3),gripSpan:+(Math.hypot(x(15)-x(16),y(15)-y(16))/sw).toFixed(2),handsY:+((((y(15)+y(16))/2)-((y(11)+y(12))/2))/sw).toFixed(2)};})));}
await b.close();
