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

/** Mid tones for textured (white base colour) or too-bright shell materials on the phone shell. */
const PHONE_TINT:Record<string,string>={Stadium_Concrete:'#5f646d',Stadium_RoofCanopy:'#aeb5bd',Stadium_Soffit:'#5a5f66',Stadium_BoundaryRope:'#e8e8e4',Stadium_AdBoardLED:'#2b3550'};

/** Phone crowd painted in the shell's shader (plan part 7.3, Low): half-metre cells on the tiers take a muted shirt
 * colour and brightness from a hash of their position. No texture and no extra draw call. */
function paintCrowd(shader:{vertexShader:string;fragmentShader:string}){
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute float crowd;\nvarying float vCrowd;\nvarying vec3 vShell;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvCrowd = crowd;\nvShell = (modelMatrix * vec4(transformed, 1.)).xyz;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nvarying float vCrowd;\nvarying vec3 vShell;')
    .replace('#include <color_fragment>',`#include <color_fragment>
      if (vCrowd > .5) {
        vec3 cell = floor(vShell * vec3(2.1, 2.6, 2.1));
        float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float v = fract(h * 13.7);
        vec3 shirt = h < .3 ? vec3(.10, .13, .22) : h < .5 ? vec3(.42, .42, .40) : h < .62 ? vec3(.45, .17, .07)
          : h < .74 ? vec3(.40, .33, .11) : h < .86 ? vec3(.20, .24, .30) : vec3(.30, .18, .14);
        shirt = mix(vec3(dot(shirt, vec3(.3, .55, .15))), shirt, .62); // crowd: darker and less saturated than the field
        diffuseColor.rgb = mix(diffuseColor.rgb * .8, shirt * (.62 + .45 * v), .9);
      }`);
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
  const crowd=new THREE.BufferAttribute(new Uint8Array(size),1,true);
  const indices:number[]=[];
  let offset=0;
  for(const {geometry:g,material:m} of kept){
    const {position,normal,color}=g.attributes;
    // Graphics V2 (plan part 2.4 / 7.3): textured materials have a white base colour, which baked the concrete stands
    // into near-white slabs behind the bowler. Use their real mid tones; stands are the darkest, least saturated layer.
    const tint=(PHONE_TINT[m.name]?new THREE.Color(PHONE_TINT[m.name]):m.color.clone()).add(m.emissive);
    const stands=m.name==='Stadium_Concrete'||m.name==='Stadium_StandsNavy';
    for(let i=0;i<position.count;i++){
      positions.setXYZ(offset+i,position.getX(i),position.getY(i),position.getZ(i));
      const ny=normal?.getY(i)??1;
      let k=(.68+.32*Math.max(0,ny))*(color?.getX(i)??1);
      if(m.name==='Stadium_RoofCanopy'&&ny<-.3)k*=.38; // dark underside
      colors.setXYZ(offset+i,tint.r*k,tint.g*k,tint.b*k);
      // Seated crowd on the stepped tiers (up-facing concrete in the bowl, above the boundary wall).
      crowd.setX(offset+i,stands&&ny>-.3&&position.getY(i)>2.5?1:0); // risers too: the batting camera sees the tiers face-on
    }
    for(let i=0;i<(g.index?.count??position.count);i++)indices.push(offset+(g.index?.getX(i)??i));
    offset+=position.count;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',positions);
  g.setAttribute('color',colors);
  g.setAttribute('crowd',crowd);
  g.setIndex(indices);
  const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  material.onBeforeCompile=paintCrowd;
  material.customProgramCacheKey=()=>'phone-shell-crowd';
  const mesh=new THREE.Mesh(g,material);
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
