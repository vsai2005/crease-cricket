import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { HumanRig } from '../rig';
import { ease } from './cricketPoses';
import { arm } from './official';

export function coatPhase(t:number) {
  return {remove:ease(t,.48,1.38),offer:ease(t,1.8,2.45),transfer:ease(t,2.45,2.72),lower:ease(t,2.85,3.48)};
}

// An open, sleeveless over-jacket with two front edges, armholes and bound hem.
// The same panel gathers into pleats as it leaves the shoulders.
export class UmpireCoat {
  readonly mesh:Mesh<BufferGeometry,MeshStandardMaterial>;
  private readonly columns=48;
  private readonly rows=22;
  private readonly worn:Vector3[]=[];
  private readonly folded:Vector3[]=[];
  private hanging=false;
  private readonly point=new Vector3();
  private readonly hand=new Vector3();
  private readonly other=new Vector3();
  private readonly hip=new Vector3();
  private readonly neck=new Vector3();
  constructor(){
    const g=new BufferGeometry(),colors:number[]=[],indices:number[]=[];
    const n=this.columns,m=this.rows;
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const u=i/n,v=j/m, edge=Math.min(i,n-i);
      const opening=.18+.27*ease(v,.68,1)+.1*(1-ease(v,0,.16));
      const angle=opening+u*(2*Math.PI-2*opening);
      const ripple=.005*Math.sin(angle*13+v*3)*(1-v);
      const shoulder=ease(v,.84,1);
      const width=.205-.025*Math.sin(v*Math.PI)+.028*ease(v,.56,.83)-.105*shoulder;
      this.worn.push(new Vector3(Math.sin(angle)*(width+ripple),v,Math.cos(angle)*(.166+ripple-.061*shoulder)+.025+.052*ease(Math.cos(angle),.2,.65)*ease(v,.21,.39)*(1-ease(v,.65,.85))));
      this.folded.push(new Vector3((u-.5)*(.32-.29*v),-.57*(1-v),.038*Math.sin(u*Math.PI*8)*(1.15-v)));
      const trim=edge===0||j===0||j===m;
      const color=new Color(trim?'#c3b18a':edge<3||j===1?'#162636':'#304965');
      colors.push(...color.toArray());
      const side=Math.min(i,n-i);
      if(i<n&&j<m&&!(j>=15&&j<20&&side>=8&&side<=14)){
        const k=j*(n+1)+i;
        indices.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1);
      }
    }
    g.setIndex(indices);
    g.setAttribute('position',new Float32BufferAttribute(new Float32Array(colors.length),3));
    g.setAttribute('color',new Float32BufferAttribute(colors,3));
    this.mesh=new Mesh(g,new MeshStandardMaterial({vertexColors:true,roughness:.89,side:DoubleSide}));
    this.mesh.matrixAutoUpdate=false;
    this.mesh.name='Umpire_Jacket';
    this.mesh.frustumCulled=false;
    this.restorePanel();
  }

  private restorePanel(){
    const p=this.mesh.geometry.attributes.position;
    this.worn.forEach((v,i)=>p.setXYZ(i,v.x,v.y,v.z));
    p.needsUpdate=true;
    this.mesh.geometry.computeVertexNormals();
    this.hanging=false;
  }

  pose(rig:HumanRig,receiver:HumanRig|undefined,t:number) {
    const {remove,offer,transfer,lower}=coatPhase(t);
    if(t>0){
      const reach=ease(t,0,.43);
      arm(rig,'r',[-.15-.13*remove,1.38-.34*remove+.12*offer,.23+.25*offer],
        [0,-1,.1],[1,0,0],reach*(1-lower),.7);
      arm(rig,'l',[.14-.23*remove,1.38-.34*remove,.23],[0,-1,.1],[-1,0,0],reach*(1-ease(t,1.1,1.65)),.62);
      rig.b('middle_01_r').getWorldPosition(this.hand);
      if(receiver&&offer>0){
        const target=receiver.root.worldToLocal(this.other.copy(this.hand));
        target.x+=(.27-target.x)*transfer;
        target.z+=(.51-.22*lower-target.z)*transfer;
        arm(receiver,'l',[target.x,1.16-.25*lower,target.z],[0,-1,0],[1,0,0],offer,.65);
        receiver.b('middle_01_l').getWorldPosition(this.other);
        this.hand.lerp(this.other,transfer);
      }
    }
    rig.b('pelvis').getWorldPosition(this.hip);
    rig.b('neck_01').getWorldPosition(this.neck);
    this.hip.y-=.094;this.neck.y+=.016;
    // Worn panel follows two torso anchors with one affine transform.
    // Only re-upload vertices while gathering and transferring the garment.
    this.mesh.matrixWorldNeedsUpdate=true;
    if(!remove){
      if(this.hanging)this.restorePanel();
      const a=this.hip,b=this.neck;
      this.mesh.matrix.set(1,b.x-a.x,0,a.x, 0,b.y-a.y,0,a.y, 0,b.z-a.z,1,a.z, 0,0,0,1);
      return;
    }
    this.mesh.matrix.identity();
    this.hanging=true;
    const p=this.mesh.geometry.attributes.position;
    for(let i=0;i<this.worn.length;i++){
      const w=this.worn[i],f=this.folded[i];
      const v=this.point.lerpVectors(this.hip,this.neck,w.y);
      v.x+=w.x;v.z+=w.z;
      v.x+=(this.hand.x+f.x-v.x)*remove;
      v.y+=(this.hand.y+f.y-v.y)*remove;
      v.z+=(this.hand.z+f.z-v.z)*remove;
      p.setXYZ(i,v.x,v.y,v.z);
    }
    p.needsUpdate=true;
    this.mesh.geometry.computeVertexNormals();
  }
}
