import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1440,height:900}});
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');if(process.argv[2])await p.evaluate(q=>window.__arena.setQuality(q),process.argv[2]);await p.waitForTimeout(7000);
const r=await p.evaluate(()=>{const a=window.__arena;const i=a.renderer.info;const e=document.getElementById('game-state').dataset;
 return {calls:i.render.calls,triangles:i.render.triangles,geometries:i.memory.geometries,textures:i.memory.textures,fps:a.fps,frameP95Ms:e.frameP95,samples:e.frameSamples,heapMB:Math.round((performance.memory?.usedJSHeapSize||0)/1048576),renderer:a.renderer.getContext().getParameter(a.renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL)};});
console.log(JSON.stringify(r));await b.close();
