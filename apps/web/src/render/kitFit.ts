import { Object3D, SkinnedMesh } from 'three';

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
