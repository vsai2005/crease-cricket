// Keep contact feedback local to the current controller. A long-poll retry can repeat an old hit.
export class ImpactReceiver {
  private last=-Infinity;
  accept(m:{at:number;ms:number;edge:boolean},now:number) {
    if(!Number.isFinite(m.at)||!Number.isFinite(m.ms)||typeof m.edge!=='boolean'
      ||m.at<=this.last || now-m.at>180 || m.at-now>50) return null;
    this.last=m.at;
    return m.edge ? [14,22,18] : [Math.max(5,Math.min(80,Math.round(m.ms)))];
  }
}
