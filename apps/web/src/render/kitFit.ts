import { Material, Object3D, SkinnedMesh } from 'three';

// Build a local depth envelope from the outer leather. In the bind pose the
// guards face +Z and the padded backs of the hands face +Y. Keep the palm,
// webbing and the back of the trouser leg free of this correction.
export function fitUnderKit(root:Object3D, apply=true) {
  const guards=new Map<number,number>(), rolls=new Map<number,number>();
  const cell=(x:number,y:number)=>Math.round(x*100)*512+Math.round(y*100);
  const stats={shin:0,hand:0,checked:0};
  root.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    if(!/_(Pads|Gloves)$/.test(mesh.material.name))return;
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const pad=y<.8;
      const depths=pad?guards:rolls, key=cell(x,pad?y:z);
      depths.set(key,Math.max(depths.get(key)??-Infinity,pad?z:y));
    }
  });
  root.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    const pad=mesh.material.name.endsWith('_Trousers');
    if(!pad&&!mesh.material.name.endsWith('_Skin'))return;
    const p=mesh.geometry.attributes.position;
    const moved=new Set<number>();
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      if(pad ? y<.15||y>.67||z<0 : Math.abs(x)<.71||y<1.44)continue;
      const depth=(pad?guards:rolls).get(cell(x,pad?y:z));
      if(depth===undefined)continue;
      const inset=Math.max(pad ? 0 : 1.4401, depth-(pad ? .012 : .006)), excess=(pad?z:y)-inset;
      stats.checked++;
      if(excess<.00001)continue;
      if(pad)stats.shin++;else stats.hand++;
      if(apply){
        if(pad)p.setZ(i,inset);else p.setY(i,inset);
        moved.add(i);
      }
    }
    if(!moved.size)return;
    p.needsUpdate=true;
    // Only the pressed-in cloth needs new normals; elsewhere they would split along the texture seams.
    const own=mesh.geometry.attributes.normal.clone();
    mesh.geometry.computeVertexNormals();
    const next=mesh.geometry.attributes.normal;
    for(let i=0;i<p.count;i++)if(!moved.has(i))next.setXYZ(i,own.getX(i),own.getY(i),own.getZ(i));
  });
  return stats;
}

const step=(a:number,b:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
const slope=(a:number,b:number,x:number)=>{const t=(x-a)/(b-a);return t<=0||t>=1?0:6*t*(1-t)/(b-a);};
const taken=new WeakSet<object>();
/** Depth of the middle of the body behind the seam of the shoulders, metres. */
const SPINE_Z=-.024;
/**
 * The figures were modelled as wide and as deep at the waist as at the chest (36 by 28 cm), which made a barrel of every
 * player. This takes the body in between the hips and the ribs, 13 % across and 19 % through. Shirt, waistband and
 * trousers follow one rule of height, so no seam opens; arms, head and legs stay as they are.
 */
export function takeIn(root:Object3D) {
  let moved=0;
  root.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    const p=mesh.geometry.attributes.position,n=mesh.geometry.attributes.normal;
    if(taken.has(p))return;
    taken.add(p);
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),body=1-step(.22,.30,Math.abs(x));
      if(y<.9||y>1.38||body===0)continue;
      const up=step(.9,1.08,y),down=1-step(1.16,1.38,y),take=up*down*body,rate=(slope(.9,1.08,y)*down-up*slope(1.16,1.38,y))*body;
      const wide=1-.13*take,deep=1-.19*take;
      p.setX(i,x*wide);p.setZ(i,SPINE_Z+(z-SPINE_Z)*deep);
      moved++;
      if(!n)continue;
      const nx=n.getX(i)/wide,nz=n.getZ(i)/deep,ny=n.getY(i)+x*.13*rate*nx+(z-SPINE_Z)*.19*rate*nz,l=Math.hypot(nx,ny,nz)||1;
      n.setXYZ(i,nx/l,ny/l,nz/l);
    }
    p.needsUpdate=true;if(n)n.needsUpdate=true;
  });
  return moved;
}

/** The neck in the bind pose, seen from above: its middle lies this far back. */
const NECK_Z=-.023;
/**
 * The tailor's second fitting. The collar lay open 13 cm from the middle of the neck and hid it, so the head sat on a cape: neckline and
 * collar close in, and the points of the collar are shorter. The chest was 27 cm deep and the hips 39 cm across, on a man of 80 kg:
 * a tenth and a twentieth less. One rule of place for cloth and skin, so nothing comes apart. After `takeIn`, on the same figures.
 */
export function refit(root:Object3D) {
  let moved=0;
  root.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh))return;
    const p=mesh.geometry.attributes.position,groups=mesh.geometry.groups,index=mesh.geometry.index,materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if(refitted.has(p))return;
    refitted.add(p);
    const part=new Uint8Array(p.count); // 1 cloth, 2 collar; the rest is not the tailor's
    for(const g of groups.length?groups:[{start:0,count:index?.count??p.count,materialIndex:0}]){
      const name=materials[g.materialIndex??0]?.name??'',kind=/_Collar$/.test(name)?2:/_(KitWhite|TeamKit|Shirt|Trousers)$/.test(name)?1:/_Skin$/.test(name)?3:0;
      if(kind)for(let i=g.start;i<g.start+g.count&&i<(index?.count??p.count);i++)part[index?index.getX(i):i]=kind;
    }
    for(let i=0;i<p.count;i++){
      const kind=part[i];if(!kind)continue;
      let x=p.getX(i),z=p.getZ(i);const y=p.getY(i),body=1-step(.2,.28,Math.abs(x));
      if(body===0)continue;
      const chest=step(1.12,1.28,y)*(1-step(1.40,1.50,y))*body,hips=step(.70,.84,y)*(1-step(.94,1.04,y));
      z=SPINE_Z+(z-SPINE_Z)*(1-.10*chest);
      x*=1-.055*hips;
      if(kind<3){
        const dz=z-NECK_Z,r=Math.hypot(x,dz),up=step(1.36,1.42,y);
        let k=1-.15*up*(1-step(.115,.175,r));
        if(kind===2&&dz>0&&y>1.36)k*=1-.13*step(.07,.12,r)*step(0,.06,dz); // the points
        x*=k;z=NECK_Z+dz*k;
      }
      if(x===p.getX(i)&&z===p.getZ(i))continue;
      p.setX(i,x);p.setZ(i,z);moved++;
    }
    p.needsUpdate=true;
  });
  return moved;
}
const refitted=new WeakSet<object>();

/** The collar above the top of the shirt keeps this share of its height. */
const COLLAR_SEAM=1.522,COLLAR_KEEP=.72;
/** Where a cap's crown begins to close, its top, and the middle of the head from front to back. */
const CROWN=1.645,TOP=1.738,CAP_Z=.005;
/**
 * Two shapes that looked wrong close up. The collar stood up to the ears like a coat's: what rises above the shirt is folded
 * lower. The crown of the cap was a tall box with a flat lid: it now closes in a curve over the head, and the hair and the
 * scalp under it, which nobody sees, close a little more so that they stay inside.
 * Call it on a figure whose parts are still separate meshes.
 */
export function shapeKit(root:Object3D) {
  const stats={collar:0,cap:0,under:0};
  const parts:{mesh:SkinnedMesh;name:string}[]=[];
  root.traverse(o=>{if(o instanceof SkinnedMesh&&!Array.isArray(o.material))parts.push({mesh:o,name:(o.material as Material).name});});
  const capped=parts.some(({name})=>/_Cap$/.test(name));
  for(const {mesh,name} of parts){
    const collar=/_Collar$/.test(name),cap=/_Cap$/.test(name),under=capped&&/_(Hair|Skin)$/.test(name);
    if(!collar&&!cap&&!under)continue;
    const p=mesh.geometry.attributes.position,n=mesh.geometry.attributes.normal;
    if(taken.has(p))continue;
    taken.add(p);
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      if(collar){
        if(y<=COLLAR_SEAM)continue;
        p.setY(i,COLLAR_SEAM+(y-COLLAR_SEAM)*COLLAR_KEEP);
        stats.collar++;
        continue;
      }
      const t=Math.min(1,(y-CROWN)/(TOP-CROWN));
      if(t<=0||Math.abs(x)>.2)continue;
      const close=1-.27*t*Math.min(1,.4+1.6*t)-(under?.16*Math.min(1,t*5):0);
      p.setX(i,x*close);p.setZ(i,CAP_Z+(z-CAP_Z)*close);
      if(under){p.setY(i,y-.012*t);stats.under++;continue;}
      stats.cap++;
      if(!n)continue;
      const ny=n.getY(i)+.27/(TOP-CROWN)*Math.hypot(x*n.getX(i),(z-CAP_Z)*n.getZ(i)),l=Math.hypot(n.getX(i),ny,n.getZ(i))||1;
      n.setXYZ(i,n.getX(i)/l,ny/l,n.getZ(i)/l);
    }
    p.needsUpdate=true;if(n)n.needsUpdate=true;
  }
  return stats;
}
