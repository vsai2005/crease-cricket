import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:800,height:600}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(1500);
// [name, actor accessor, debug, camera offset in actor yaw frame (right,up,fwd), look height]
const jobs=[
 ['catch0','f0',{mode:'catch',k:0},[1.4,1.4,1.8],1.2],['catch1','f0',{mode:'catch',k:1},[1.4,1.4,1.8],1.3],
 ['throw1','f1',{mode:'throw',k:.15},[2.2,1.3,2.6],.9],['throw2','f1',{mode:'throw',k:.45},[2.6,1.4,2.2],1.2],['throw3','f1',{mode:'throw',k:.62},[-2.6,1.4,2.2],1.3],['throw4','f1',{mode:'throw',k:.9},[2.6,1.4,2.2],1],
 ['frun','f2',{mode:'run'},[2.4,1.2,2.4],1],
 ['dis0','bat',{outcome:'bowled',blend:.5},[1.5,1.5,-2.2],1.2],['dis1','bat',{outcome:'bowled',blend:1},[1.5,1.5,-2.2],1.2],['dis2','bat',{outcome:'bowled',blend:1},[-2,1.6,1.5],1.2]];
for(const [n,who,dbg,off,lh] of jobs){
 await p.evaluate(([who,dbg,off,lh])=>{const a=window.__arena;const act=who==='bat'?a.batter:a.fielders[+who[1]];
  act.root.updateMatrixWorld(true);const pos=act.root.position,ry=act.root.rotation.y;
  const c=Math.cos(ry),s=Math.sin(ry);// right=(c,0,-s), fwd=(s,0,c)
  a.debug={...dbg,pos:[pos.x+off[0]*c+off[2]*s,off[1],pos.z-off[0]*s+off[2]*c],look:[pos.x,lh,pos.z]};},[who,dbg,off,lh]);
 await p.waitForTimeout(500);await p.screenshot({path:`test-results/shots/act-${n}.png`});}
await b.close();
