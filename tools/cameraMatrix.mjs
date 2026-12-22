// Automated only. Feed our generated Y4M fixture through Chromium and the live camera controller.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45286';
const source=readFileSync('test-results/motion/avatar.y4m');
const start=source.indexOf(10)+1;
if(!source.subarray(0,start).toString().startsWith('YUV4MPEG2 W640 H480 F30:1 Ip A1:1 C420jpeg')) throw Error('Expected the generated avatar fixture');
const dir=mkdtempSync(join(tmpdir(),'crease-camera-'));
try {
  for(const [name,gain,width] of [['normal',1,320],['dim',.42,320],['bright',1.55,320],['low-resolution',1,240]]){
    const file=join(dir,name+'.y4m');
    const bytes=Buffer.from(source);
    for(let offset=start;offset<bytes.length;offset+=6+640*480*1.5){
      if(bytes.toString('ascii',offset,offset+6)!=='FRAME\n') throw Error('Invalid frame');
      if(gain!==1) for(let i=offset+6;i<offset+6+640*480;i++) bytes[i]=Math.min(235,Math.max(16,Math.round(16+(bytes[i]-16)*gain)));
    }
    writeFileSync(file,bytes);
    const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+file]});
    try {
      const page=await browser.newPage();
      await page.route('**/matrix.html*',route=>route.fulfill({contentType:'text/html',body:'<video muted playsinline></video>'}));
      await page.goto(base+'/matrix.html?delegate=cpu&input='+width);
      const report=await page.evaluate(async()=>{
        const {FreeMotionController}=await import('/packages/motion/free.ts');
        const ages=[],labels=[],trace=[];
        let frames=0,people=0,stale=0,ready=false,error='';
        const ctrl=new FreeMotionController({
          onStatus:s=>{ if(s.state==='error') error=s.message; if(s.state==='ready')ready=true; },
          onBat:(pose,age)=>{if(pose.trusted)ages.push(age);},
          onSwing:e=>labels.push({shot:e.shot,physicalOnly:!!e.physicalOnly,peak:Math.round(e.peakTime)}),
          onDiagnostic:d=>{if(!d.stale) trace.push({t:d.frame.timestamp,media:video.currentTime-d.frameAgeMs/1000,aspect:d.frame.aspectRatio,l:[...d.frame.landmarks],w:[...(d.frame.world??[])]});frames++;if(d.frame.landmarks.length) people++; if(d.stale) stale++;}
        },{mode:'full',handedness:'right',control:'easy',body:'balanced'});
        const video=document.querySelector('video');
        try{
          await ctrl.start(video);
          if(error) throw Error(error);
          const tracks=video.srcObject.getTracks();
          const t0=performance.now();
          await new Promise(resolve=>setTimeout(resolve,12000));
          const dt=(performance.now()-t0)/1000;
          if(error || !frames) throw Error(error||'No inference results');
          const pct=p=>ages.length?Math.round(ages[Math.floor(p*ages.length)]):null;
          ages.sort((a,b)=>a-b);
          ctrl.stop();
          if(tracks.some(t=>t.readyState!=='ended')) throw Error('Camera did not close');
          return {trace,frames,people,stale,ready,trusted:ages.length,trustedHz:+(ages.length/dt).toFixed(1),ageMedianMs:pct(.5),ageP95Ms:pct(.95),labels};
        } finally {ctrl.stop();}
      });
      const {trace,...stats}=report;
      if(process.env.SYNTHETIC_TRACE) writeFileSync('test-results/motion/'+name+'.json',JSON.stringify(trace));
      console.log(JSON.stringify({name,gain,width,...stats}));
    } finally {await browser.close();}
  }
} finally {rmSync(dir,{recursive:true,force:true});}
