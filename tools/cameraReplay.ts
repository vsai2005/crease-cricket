// Compare swing labels on exactly the same synthetic-avatar inference results.
// Generate the four input files with SYNTHETIC_TRACE=1 node tools/cameraMatrix.mjs.
import {readFileSync} from 'node:fs';
import {FreeTracker} from '../packages/bat-tracking/pipeline.ts';

type Frame = {t:number;media:number;aspect:number;l:number[];w:number[]};
for(const name of ['normal','dim','bright','low-resolution']){
  const frames:Frame[]=JSON.parse(readFileSync('test-results/motion/'+name+'.json','utf8'));
  const tracker=new FreeTracker({hand:'right',control:'easy',movement:'full',body:'balanced'});
  const labels=[];
  for(const {t,aspect,l,w} of frames){
    const {event}=tracker.push({timestamp:t,aspectRatio:aspect,landmarks:Float32Array.from(l),
      world:Float32Array.from(w),capabilities:{image2D:true,estimatedDepth:true}});
    if(!event) continue;
    const peak=frames.find(f=>f.t===event.peakTime)!;
    labels.push({shot:event.shot,physicalOnly:!!event.physicalOnly,peak:Math.round(peak.t),
      estimatedClipSeconds:+(peak.media%(331/30)).toFixed(2)});
  }
  console.log(JSON.stringify({name,labels}));
}
