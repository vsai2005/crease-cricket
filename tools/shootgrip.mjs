import { chromium } from '@playwright/test';
const shots=(process.env.SHOTS||'straight').split(',');const prog=(process.env.PROG||'0').split(',').map(Number);
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:900,height:620}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
for(const sh of shots)for(const pr of prog)for(const [ang,dist] of [[0,1.1],[1.57,1.1],[3.14,1.3]]){
 await p.evaluate(([sh,pr,ang,dist])=>{const a=window.__arena;a.debug={pos:[0,2,0],look:[0,1,0],shot:sh,progress:pr};
  a.debug.__cam=[ang,dist];},[sh,pr,ang,dist]);
 await p.waitForTimeout(250);
 await p.evaluate(([ang,dist])=>{const a=window.__arena;const h=a.batter.rig.b('hand_r');const v=h.getWorldPosition(new h.position.constructor());
  a.debug.pos=[v.x+Math.sin(ang)*dist,v.y+.25,v.z+Math.cos(ang)*dist];a.debug.look=[v.x,v.y-.05,v.z];},[ang,dist]);
 await p.waitForTimeout(350);
 await p.screenshot({path:`test-results/shots/grip-${sh}-${pr}-${ang}.png`,clip:{x:150,y:80,width:600,height:450}});
}
await b.close();
