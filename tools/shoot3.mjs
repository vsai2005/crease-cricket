// Close-up inspection of batter poses. Usage: node tools/shoot3.mjs shot:progress:view ...
import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:900,height:700}});
p.on('pageerror',e=>console.log('pageerror',e.message));
p.on('console',m=>{if(m.type()==='error')console.log('console',m.text())});
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(500);
for(const spec of process.argv.slice(2)){
  const [shot,progress,view='front',hand='right']=spec.split(':');
  await p.evaluate(([shot,progress,view,hand])=>{const a=window.__arena;a.setHandedness(hand);const cx=hand==='left'?.65:-.65,cz=9.5;
   const pos={front:[cx-2.8*(hand==='left'?-1:1),1.5,cz+0.4],back:[cx+0.2,1.7,cz+3.6],side:[cx+2.8,1.5,cz+.5],bowler:[0,1.6,-6.5],iso:[cx+2.4*(hand==='left'?-1:1),1.9,cz+2.4]}[view];
   const look=view==='bowler'?[.1,1.3,-10.3]:[cx,1.05,cz];
   a.debug={pos,look,shot,progress:+progress};},[shot,progress,view,hand]);
  await p.waitForTimeout(500);
  await p.screenshot({path:`test-results/shots/pose-${shot}-${progress}-${view}-${hand}.png`});
}
await b.close();
