import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1000,height:640}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(500);
await p.evaluate(()=>{window.__off=[-.04,.05,-.12,.0,-.04,.08];let n=0,done=false;
 setInterval(()=>{const node=document.getElementById('game-state');if(!node)return;
  if(node.dataset.phase==='ready'){done=false;}
  if(node.dataset.phase==='bowling'&&!done&&Number(node.dataset.time)>=Number(node.dataset.contact)+window.__off[n%6]){done=true;n++;document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}));}},15);});
const modes=[];const shots={};let last='';let lastPh='',tRes=0,tThrow=0;const log=[];
for(let i=0;i<600;i++){await p.waitForTimeout(100);
  const st=await p.evaluate(()=>{const a=window.__arena;const ph=document.getElementById('game-state')?.dataset.phase;return {ph,m:a.fm.mode,fb:a.fieldBall,db:a.dismissBlend>0.5}});
  const now=Date.now();if(st.ph==='result'&&lastPh!=='result'){tRes=now;tThrow=0;}if(st.m==='throw'&&!tThrow&&tRes){tThrow=now;log.push('throw '+(now-tRes)+'ms after result');}if(st.ph==='bowling'&&st.m==='throw')log.push('throw CANCELLED by next delivery');lastPh=st.ph;
  const key=st.m+(st.fb?'+ball':'')+(st.db?'+dismissed':'');
  if(key!==last){modes.push(key);last=key;if(!shots[key]&&key!=='idle'){shots[key]=1;await p.screenshot({path:`test-results/shots/play-${key.replace(/\+/g,'_')}.png`});}}
  if(st.ph==='complete')break;}
console.log(modes.join(' > '));console.log(log.join('; '));
const end=await p.evaluate(()=>{const a=window.__arena;return a.fielders.every((f,i)=>f.root.position.distanceTo(a.home[i])<.1)});
console.log('home',end,'errors',JSON.stringify(errs));await b.close();
