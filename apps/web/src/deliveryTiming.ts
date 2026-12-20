/** Local, opt-in measurements only. Use wall time even in slow motion.
 * Count results at arrival, grouped by the game stage at that instant. */
export type PoseCost = {
  dispatchAge: number;
  inference: number;
  age: number;
  trusted: boolean;
  stale: boolean;
};
const median = (values:number[]) => {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b)=>a-b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  return Math.round(value * 10) / 10;
};
const rate = (n:number, ms:number) => Math.round(n * 10000 / ms) / 10;

export class DeliveryTiming {
  private start?: number;
  private stage = '';
  private poses:PoseCost[] = [];
  private draws:number[] = [];
  private peakGap = 0;
  private lastDraw?:number;
  reset() {
    this.start = this.lastDraw = undefined;
    this.stage = '';
    this.poses = [];
    this.draws = [];
    this.peakGap = 0;
  }
  draw(now:number, cost:number) {
    if (!this.stage) return;
    this.peakGap = Math.max(this.peakGap, now - (this.lastDraw ?? this.start!));
    this.lastDraw = now;
    this.draws.push(cost);
  }
  pose(cost:PoseCost) {
    if (this.stage) this.poses.push(cost);
  }
  transition(stage:string | undefined, now:number) {
    const next = stage==='runup' || stage==='delivery' ? stage : '';
    if (next===this.stage) return;
    const ms = now - (this.start ?? now);
    const p = this.poses;
    const trusted = p.filter(x=>x.trusted);
    const result = this.stage && ms>0 ? {
      stage:this.stage, ms:Math.round(ms), draws:this.draws.length, drawsHz:rate(this.draws.length,ms),
      drawMs:median(this.draws), maxGapMs:Math.round(Math.max(this.peakGap,now-(this.lastDraw??this.start!))),
      completed:p.length, trusted:trusted.length, stale:p.filter(x=>x.stale).length, trustedHz:rate(trusted.length,ms),
      dispatchMs:median(p.map(x=>x.dispatchAge)), modelMs:median(p.map(x=>x.inference)),
      otherMs:median(p.map(x=>Math.max(0,x.age-x.dispatchAge-x.inference))),
      trustedAgeMs:median(trusted.map(x=>x.age)),
    } : undefined;
    this.reset();
    this.start = now;
    this.stage = next;
    return result;
  }
}
