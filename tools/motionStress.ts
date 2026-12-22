// Fixed regression matrix. This exercises landmark processing, not camera inference.
import {FreeTracker} from '../packages/bat-tracking/pipeline.ts';
import {idleFrames,shotFrames,SHOT_PATHS} from '../packages/bat-tracking/synthetic.ts';

const variants = {
  standard: {
    rates:[12,24,30,50], seeds:[17,43,71],
    stroke:(seed:number)=>({amplitude:1,durationMs:seed===17?420:seed===43?540:620}),
  },
  holdout: {
    rates:[8,10,20,45], seeds:[28,56,83],
    stroke:(seed:number)=>({amplitude:seed===28 ? .86 : seed===56 ? 1.08 : 1,durationMs:400+seed*3}),
  },
  variation: {
    rates:[9,14,22,37], seeds:[23,49,77],
    stroke:(seed:number)=>({amplitude:.92+(seed%10)*.02,durationMs:370+seed*3}),
  },
  check: {
    rates:[10,13,21,33], seeds:[34,58,74],
    stroke:(seed:number)=>({amplitude:seed===34 ? .94 : seed===58 ? 1.04 : 1,durationMs:360+seed*4}),
  },
  extra: {
    rates:[11,17,26,41], seeds:[31,53,68],
    stroke:(seed:number)=>({amplitude:seed===31 ? .9 : seed===53 ? 1.07 : 1,durationMs:365+seed*4}),
  },
};
const {rates,seeds,stroke}=process.argv.includes('--check') ? variants.check
  : process.argv.includes('--extra') ? variants.extra
  : process.argv.includes('--variation') ? variants.variation
  : process.argv.includes('--holdout') ? variants.holdout : variants.standard;
for(const noise of [.004,.018,.04]){
  const result={noise,attempts:0,matched:0,wrong:0,missing:0,duplicates:0,idleSeconds:0,idleShots:0};
  const delays:number[]=[];
  for(const fps of rates) for(const hand of ['left','right'] as const) for(const seed of seeds){
    const spec={hand,torso:.22,cx:.5,cy:.38,noise,seed,yawDeg:seed-12};
    const fresh=()=>new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
    const idle=fresh();
    for(const f of idleFrames(spec,10000,seed,fps)) if(idle.push(f).event) result.idleShots++;
    result.idleSeconds+=10;
    for(const shot of Object.keys(SHOT_PATHS) as (keyof typeof SHOT_PATHS)[]){
      const tracker=fresh();
      const frames=shotFrames(shot,spec,{fps,seed,...stroke(seed)});
      const seen=[];
      for(const f of frames){
        const {event}=tracker.push(f);
        if(event){seen.push(event.shot);delays.push(f.timestamp-event.peakTime);}
      }
      result.attempts++;
      if(!seen.length) result.missing++;
      else if(seen.length>1) result.duplicates++;
      else if(seen[0]===shot) result.matched++;
      else result.wrong++;
    }
  }
  delays.sort((a,b)=>a-b);
  console.log(JSON.stringify({...result,medianLabelDelayMs:Math.round(delays[delays.length>>1])}));
}
