import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const [stage,...filter] = process.argv.slice(2);
const base=process.env.HQ_CAPTURE_DIR??'test-results/hq/pass5', dir=base+'/'+stage, path=base+'/cameras.json';
mkdirSync(dir,{recursive:true});
const cameras=existsSync(path)?JSON.parse(readFileSync(path)):{};
const browser=await chromium.launch({channel:'chrome',args:['--ignore-gpu-blocklist']});
try {
  const page=await browser.newPage({viewport:{width:520,height:520}});
  await page.routeWebSocket('**/*',()=>{});
  if(process.env.HQ_SOURCE)await page.route('**/apps/web/src/main.tsx',route=>route.continue({url:'http://127.0.0.1:45173/'+process.env.HQ_SOURCE+'/apps/web/src/main.tsx'}));
  page.on('pageerror',e=>console.error(e));
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(-600))});
  await page.goto('http://127.0.0.1:45173/?seed=2026&gfx=ultra&dscale=0&tod=day');
  await page.waitForFunction(()=>window.__arena?.umpires?.length,null,{timeout:120000});
  await page.evaluate(async()=>{const a=window.__arena;await a.ready;a.debug={pos:[0,2,0],look:[0,1,1]};a.setDynamicScale(1)});
  const rows={
    batter:['batter','stance','Head',[.48,-.07,-.62]], keeper:['keeper','Keep_Crouch','calf_l',[.9,.26,-1]],
    bowler:['bowler','pace','Head',[.4,0,.72]], slip:['slip','Field_Ready','Head',[.44,0,-.74]],
    umpire:['umpire','Ump_Stand','Head',[.4,-.18,.71]], boots:['batter','stance','foot_r',[1,.3,-.35]],
    hands:['keeper','Keep_Crouch','hand_l',[.25,.08,-.77]],
    stance:['batter','stance'], crouch:['keeper','Keep_Crouch'], runup:['bowler','runup'],
    leftStance:['batter','leftStance'],leftDrive:['batter','leftDrive'],leftSweep:['batter','leftSweep'],
    coat:['umpire','coat'],watch:['umpire','Ump_Watch'],square:['square','Ump_Stand'],
    ...Object.fromEntries(['pace','medium','finger-spin','wrist-spin'].map(k=>[k,['bowler',k]])),
    ...Object.fromEntries(['straight','cover','cut','pull','sweep','defend','leave','loft'].map(k=>[k,['batter',k]])),
    ...Object.fromEntries(['Field_Ready','Field_Run','Field_Dive','Field_Pickup','Field_Throw','Field_Catch','Keep_Take','Keep_Stump','Keep_DiveL'].map(k=>[k,[k.startsWith('Keep')?'keeper':'slip',k]])),
    ...Object.fromEntries(['Four','Six','Out','Wide','NoBall','Bye','LegBye','DeadBall','ShortRun','NewBall','Cancel','TV'].map(k=>[k,['umpire','Ump_'+k]])),
    ...Object.fromEntries(['NewBall','ShortRun','TV','DeadBall','Cancel'].map(k=>['decision'+k,['umpire','decision'+k]])),
    low:['slip','low'], overhead:['slip','overhead'], transition:['slip','transition']
  };
  for(const [key,row] of Object.entries(rows)){
    if(filter.length&&!filter.includes(key))continue;
    const result=await page.evaluate(({row,saved})=>{
      const [role,clip,bone,offset]=row,a=window.__arena,r=a.renderer,cam=a.camera.clone();
      const actor=({keeper:a.fielders[0],slip:a.fielders[1],umpire:a.umpires[0],square:a.umpires[1]})[role]??a[role];
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=8*196;canvas.height=2*220;
      const at=o=>o.getWorldPosition(cam.position.clone());
      let view=saved,still;
      for(let i=0;i<16;i++){
        const t=i*.08;a.idleClock=t;
        if(clip.startsWith('left')){
          a.setHandedness('left');
          const shot=clip==='leftSweep'?'sweep':'straight';
          a.poseAll(shot,clip==='leftStance'?0:Math.min(1,t/a.batActions.get(shot).getClip().duration),{phase:'ready',time:0,swingProgress:0});
        }else if(role==='batter'){
          const k=clip==='leave'&&!a.batActions.has('leave')&&!a.poseLeave?'stance':clip;
          if(k==='leave')a.poseLeave(t);
          else a.poseBatterClipAt(k==='stance'?'straight':k,k==='stance'?0:Math.min(1,t/a.batActions.get(k).getClip().duration));
        }else if(role==='bowler'){
          if(clip==='runup')a.poseBowlerRunupAt(t*4.8);
          else a.poseBowlerAt(t,clip==='medium'?'pace':clip,clip==='medium');
        }else if(role==='umpire'||role==='square'){
          if(clip==='coat'){
            a.bowler.root.position.copy(actor.root.position);a.bowler.root.position.z+=1.01;a.bowler.root.rotation.y=Math.PI;
            a.poseBowlerAt(0);
            if(a.handBall)a.handBall.visible=false;
          }
          const actual=clip==='coat'?'Ump_Stand':clip.startsWith('decision') ? a.umpireSignalClip({phase:'ready',officialDecision:clip.slice(8)},undefined,false)??'Ump_Stand' : clip;
          if(!a.poseUmpClipAt(actor,actual,t,actual==='Ump_Stand'))a.poseUmpClipAt(actor,'Ump_Stand',t,true);
          if(role==='umpire')a.coat?.pose(actor.rig,a.bowler.rig,clip==='coat'?t*3:0);
        }else if(clip==='low'||clip==='overhead'){
          const target=cam.position.clone().set(.12,clip==='low'?.56:1.95,.4);
          a.poseFielderClipAt(actor,'Field_Catch',t,false,false,target);
        }else if(clip==='transition'){
          const source=i<4?'Field_Ready':i<10?'Field_Run':'Field_Pickup';
          a.poseFielderClipAt(actor,source,i<4?t:i<10?t-.32:t-.8);
          actor.blend.apply(source,.08,i===0);
        }else a.poseFielderClipAt(actor,clip,t,clip==='Field_Run'||clip==='Keep_Crouch');
        actor.root.updateMatrixWorld(true);
        if(!view){
          const center=at(bone?actor.rig.b(bone):actor.root);
          if(!bone)center.y=1.02;
          const delta=clip.startsWith('left')?[-3.85,.28,-1.55]:clip==='coat'?[3.85,.25,1.8]:offset??({batter:[3.85,.28,-1.55],bowler:[3.55,.22,2.65],keeper:[1.2,.27,-3.6],slip:[1,.25,-4.1],square:[-3.8,.1,0],umpire:[0,.1,3.95]})[role];
          view={target:center.toArray(),pos:center.toArray().map((v,j)=>v+delta[j])};
        }
        cam.position.fromArray(view.pos);cam.lookAt(...view.target);cam.near=.005;cam.fov=36;cam.aspect=1;cam.updateProjectionMatrix();
        r.clear();r.render(a.scene,cam);
        if(i===(bone?0:8))still=r.domElement.toDataURL().split(',')[1];
        const x=i%8*196,y=Math.floor(i/8)*220;
        ctx.drawImage(r.domElement,x,y,196,196);ctx.fillStyle='#172230';ctx.fillRect(x,y+196,196,24);
        ctx.fillStyle='#fff';ctx.font='13px sans-serif';ctx.fillText(clip+'   '+i*(clip==='coat'?240:80)+' ms',x+6,y+212);
      }
      return {view,still,sheet:canvas.toDataURL('image/jpeg',.91).split(',')[1]};
    },{row,saved:cameras[key]});
    cameras[key]=result.view;
    writeFileSync(path,JSON.stringify(cameras,null,2));
    for(const [ext,data] of [['png',result.still],['jpg',result.sheet]])writeFileSync(dir+'/'+key+'.'+ext,Buffer.from(data,'base64'));
    console.log(key);
  }
}finally{await browser.close()}
