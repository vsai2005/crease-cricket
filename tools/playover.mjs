import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1000,height:640}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(()=>!document.querySelector('.primary')?.disabled,null,{timeout:60000});
await p.click('.primary');await p.waitForTimeout(300);await p.click('.primary');await p.waitForTimeout(500);
const seen=new Set();const shots=['loft','cover','straight','pull','sweep','defend'];
for(let ball=0;ball<6;ball++){
  await p.selectOption('#shot',shots[ball]).catch(()=>{});
  await p.keyboard.press('Space');   // start delivery if ready
  await p.waitForTimeout(600+ball*120);
  await p.keyboard.press('Space');   // swing
  for(let i=0;i<30;i++){await p.waitForTimeout(250);
    const st=await p.evaluate(()=>{const a=window.__arena;return {m:a.fm.mode,i:a.fm.i,fb:a.fieldBall,db:+a.dismissBlend.toFixed(2)}});
    seen.add(JSON.stringify([st.m,st.fb,st.db>0]));
    if(i===8)await p.screenshot({path:`test-results/shots/over-${ball}.png`});}
  const end=await p.evaluate(()=>{const a=window.__arena;return {fm:a.fm.mode,fieldersAtHome:a.fielders.every((f,i)=>f.root.position.distanceTo(a.home[i])<.1)}});
  console.log('ball',ball,JSON.stringify(end));
}
console.log([...seen].join(' | '));console.log('errors:',JSON.stringify(errs.slice(0,5)));
await b.close();
