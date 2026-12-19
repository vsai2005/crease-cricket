import { landmark, type Vec3 } from '../bat-tracking/index.ts';
import type { PoseFrame } from '../motion-sdk/index.ts';

// Character-local bend directions, left/right elbow then left/right knee.
export type Bends = (Vec3 | null)[];
const chains = [[11,13,15],[12,14,16],[23,25,27],[24,26,28]];
export class BendTracker {
  private last: Bends = [];
  private t = -Infinity;
  reset() { this.last=[]; this.t=-Infinity; }
  update(frame:PoseFrame, level:(p:Vec3)=>Vec3): Bends {
    const dt=frame.timestamp-this.t, w=frame.world;
    this.t=frame.timestamp;
    this.last=chains.map((ids,i)=>{
      if(!w || w.length<99 || ids.some(id=>!(landmark(frame,id).v>=.65))) return null;
      const [a,b,c]=ids.map(j=>level({x:w[j*3],y:-w[j*3+1],z:w[j*3+2]}));
      // Remove the component along the limb. Straight or folded limbs have unstable poles.
      const dx=c.x-a.x,dy=c.y-a.y,dz=c.z-a.z;
      const d2=dx*dx+dy*dy+dz*dz;
      if(!(d2>.01 && d2<1.5)) return null;
      const u=((b.x-a.x)*dx+(b.y-a.y)*dy+(b.z-a.z)*dz)/d2;
      let x=b.x-a.x-u*dx,y=b.y-a.y-u*dy,z=-(b.z-a.z-u*dz);
      const len=Math.hypot(x,y,z);
      if(!(len>.035 && len<.55)) return null;
      x/=len;y/=len;z/=len;
      const prev=this.last[i];
      if(prev && dt>0 && dt<150){
        const k=Math.exp(-dt/45);
        x+=(prev.x-x)*k;y+=(prev.y-y)*k;z+=(prev.z-z)*k;
      }
      const n=Math.hypot(x,y,z);
      return n>.25?{x:x/n,y:y/n,z:z/n}:null;
    });
    return this.last;
  }
}
