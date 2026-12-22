import type { WorldBody } from '../../../../packages/body-tracking';

/** Ease torso changes between camera frames. Keep root, feet, hand targets
 * and head tracking current, and never modify the measured physics pose. */
export class CameraBody {
  private previous: WorldBody | null = null;
  reset(){ this.previous=null; }
  sample(target:WorldBody,dt:number):WorldBody {
    const old=this.previous;
    if(!old || dt<=0 || dt>.15 || target.state==='lost' || target.state==='unavailable' ||
       old.state==='lost' || old.state==='unavailable'){
      this.previous=target;
      return target;
    }
    // Bound any lag on a quick turn and let small changes settle over a
    // couple of frames. Use the shortest arc around the yaw boundary.
    const decay=Math.exp(-dt/.035);
    const turn=(a:number,b:number)=>{
      const delta=Math.atan2(Math.sin(a-b),Math.cos(a-b));
      return b+Math.max(-.22,Math.min(.22,delta))*decay;
    };
    const shown={...target,
      hipsTurn:turn(old.hipsTurn,target.hipsTurn),
      shouldersTurn:turn(old.shouldersTurn,target.shouldersTurn),
      leanFwd:turn(old.leanFwd,target.leanFwd),
      leanSide:turn(old.leanSide,target.leanSide),
      drop:target.drop+Math.max(-.04,Math.min(.04,old.drop-target.drop))*decay,
    };
    this.previous=shown;
    return shown;
  }
}
