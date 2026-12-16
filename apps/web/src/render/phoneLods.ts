import * as THREE from 'three';

// The packed meshes have disjoint vertices per material. Bake each group's tint
// into a separate colour stream while retaining the shared skin and bind pose.
export function phonePlayer(source: THREE.BufferGeometry, materials: THREE.Material[]) {
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position','normal','skinIndex','skinWeight']) geometry.setAttribute(key, source.attributes[key]);
  geometry.setIndex(source.index);
  const colors = new THREE.Uint8BufferAttribute(new Uint8Array(source.attributes.position.count*3),3,true);
  geometry.setAttribute('color',colors);
  const tint = new THREE.Color();
  const last: number[] = [];
  function refresh() {
    for (const [i,g] of source.groups.entries()) {
      const m = materials[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      const hex = m.color.getHex();
      if (last[i] === hex) continue;
      last[i] = hex;
      tint.copy(m.color);
      if (/skin/i.test(m.name)) tint.set('#ad7050');
      else if (/hair|brow/i.test(m.name)) tint.set('#32251f');
      else if (/shoes/i.test(m.name)) tint.set('#354357');
      for (let j=g.start;j<g.start+g.count;j++) colors.setXYZ(source.index!.getX(j),tint.r,tint.g,tint.b);
      colors.needsUpdate=true;
    }
  }
  return {geometry,refresh};
}

// Keep the marked pitch and turf textured. Bake the remaining distant shell
// into one opaque mesh, omitting individual seat plastics and thin steelwork.
export function phoneGround(scene: THREE.Scene) {
  const batches = scene.children.filter((o):o is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial> =>
    o instanceof THREE.Mesh && o.name.startsWith('stadium_batch') &&
    !/Grass|Pitch|Apron|ScoreboardScreen/.test(o.material.name));
  const kept=batches.filter(m=>!/Seat|SteelDark|GlassBalustrade/.test(m.material.name));
  const size=kept.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
  const positions=new THREE.BufferAttribute(new Float32Array(size*3),3);
  const colors=new THREE.BufferAttribute(new Uint8Array(size*3),3,true);
  const indices:number[]=[];
  let offset=0;
  for(const {geometry:g,material:m} of kept){
    const {position,normal,color}=g.attributes;
    const tint=m.color.clone().add(m.emissive);
    for(let i=0;i<position.count;i++){
      positions.setXYZ(offset+i,position.getX(i),position.getY(i),position.getZ(i));
      const k=(.68+.32*Math.max(0,normal?.getY(i)??1))*(color?.getX(i)??1);
      colors.setXYZ(offset+i,tint.r*k,tint.g*k,tint.b*k);
    }
    for(let i=0;i<(g.index?.count??position.count);i++)indices.push(offset+(g.index?.getX(i)??i));
    offset+=position.count;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',positions);
  g.setAttribute('color',colors);
  g.setIndex(indices);
  const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
  mesh.matrixAutoUpdate=false;
  mesh.visible=false;
  scene.add(mesh);
  return (enabled:boolean)=>{
    if(mesh.visible===enabled)return;
    mesh.visible=enabled;
    for(const batch of batches)batch.visible=!enabled;
  };
}

// Each split stump or bail is centred at its own pivot. Instance the repeated
// shape while retaining the physics-driven transforms of all ten pieces.
export function phoneWickets(scene: THREE.Scene) {
  const sets=['Equipment_StumpWood','Equipment_BailWood'].map(name=>{
    const parts:THREE.Mesh[]=[];
    scene.traverse(o=>{if(o instanceof THREE.Mesh&&o.material.name===name)parts.push(o);});
    if(!parts.length)return;
    const first=parts[0];
    const batch=new THREE.InstancedMesh(first.geometry,first.material,parts.length);
    batch.frustumCulled=false;
    batch.visible=false;
    scene.add(batch);
    return {parts,batch};
  });
  return {
    draw(phone:boolean){
      for(const set of sets){
        if(!set)continue;
        const {parts,batch}=set;
        if(batch.visible!==phone){
          batch.visible=phone;
          for(const part of parts)part.visible=!phone;
        }
        if(!phone)continue;
        for(let i=0;i<parts.length;i++)batch.setMatrixAt(i,parts[i].matrixWorld);
        batch.instanceMatrix.needsUpdate=true;
      }
    },
    dispose(){for(const set of sets)set?.batch.dispose();}
  };
}
