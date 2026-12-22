import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const [phase,...subjects]=process.argv.slice(2);
const out='test-results/hq/'+phase;
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--ignore-gpu-blocklist']});
try {
  const page=await browser.newPage({viewport:{width:768,height:768}});
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,600))});
  await page.goto('http://127.0.0.1:45173/?seed=2026&gfx=ultra&dscale=0',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__arena?.umpires?.length,null,{timeout:180000});
  await page.evaluate(async()=>{const a=window.__arena;await a.ready;a.debug={pos:[0,2,0],look:[0,1,1],shot:'straight',progress:0}});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  for(const name of subjects){
    const frames=await page.evaluate(name=>{
      const a=window.__arena, scene=a.scene, cam=a.camera.clone(), renderer=a.renderer;
      const subject=({bat:a.batPivot,ball:a.ball,white:a.ball,batter:a.batter.root,keeper:a.fielders[0].root,
        slip:a.fielders[1].root,bowler:a.bowler.root,umpire:a.umpires[0].root})[name];
      if(name==='white')a.setKit('coloured');
      const state=scene.children.map(o=>[o,o.visible]);
      for(const [o] of state)if(!o.isLight)o.visible=o===subject||(name==='batter'&&o===a.batPivot);
      const center=subject.getWorldPosition(cam.position.clone());
      const ball=subject===a.ball;
      if(name==='bat')center.copy(subject.localToWorld(center.set(0,-.295,0)));
      else if(!ball)center.y=name==='keeper'?.65:.92;
      cam.near=.005;cam.aspect=1;cam.fov=36;cam.updateProjectionMatrix();
      const frames=[];
      for(const angle of [0,45,90,180]){
        const t=angle*Math.PI/180+(name==='umpire'||name==='bowler'?0:Math.PI);
        cam.position.set(Math.sin(t),.04,Math.cos(t)).multiplyScalar(ball?.15:name==='bat'?1.8:name==='keeper'?2.5:4.2).add(center);
        cam.lookAt(center);renderer.clear();renderer.render(scene,cam);
        frames.push([angle,renderer.domElement.toDataURL().split(',')[1]]);
      }
      for(const [o,v] of state)o.visible=v;
      if(name==='white')a.setKit('whites');
      return frames;
    },name);
    for(const [angle,data] of frames)await writeFile(out+'/'+name+'-'+angle+'.png',Buffer.from(data,'base64'));
    console.log(name);
  }
} finally {await browser.close()}

