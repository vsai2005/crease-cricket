import { phoneGround, phonePlayer, phoneWickets } from './phoneLods';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// Keep the original vertex buffers (including skinning and crowd VAT addresses).
// Only the index stream changes, so no second skeleton, pose update or material.
function reduce(g: THREE.BufferGeometry, fraction: number, materials?: THREE.Material[]) {
  const index = g.index!, pos = g.attributes.position;
  const points = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    points[3*i] = pos.getX(i);
    points[3*i+1] = pos.getY(i);
    points[3*i+2] = pos.getZ(i);
  }
  const lod = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) lod.setAttribute(name, a);
  const indices: number[] = [];
  // Two slots can hold the very same material (trousers above and below the knee): join those groups into one draw.
  const groups = materials ? g.groups.map(x=>({...x,materialIndex:materials.indexOf(materials[x.materialIndex??0])})).sort((a,b)=>a.materialIndex-b.materialIndex) : [{start:0, count:index.count, materialIndex:0}];
  for (const group of groups) {
    const name = materials?.[group.materialIndex ?? 0]?.name ?? '';
    if (/eyebrow|eyelashes|high-poly|PadStraps|_Trim/.test(name)) continue;
    const src = new Uint32Array(index.array.subarray(group.start, group.start + group.count));
    const [out] = MeshoptSimplifier.simplify(src, points, 3, 3*Math.ceil(src.length*fraction/3),
      materials ? .014 : .065, ['Sparse','Permissive']);
    const last = lod.groups.at(-1);
    if (materials && last?.materialIndex === group.materialIndex) last!.count += out.length;
    else if (materials) lod.addGroup(indices.length, out.length, group.materialIndex);
    for (const i of out) indices.push(i);
  }
  lod.setIndex(indices);
  return lod;
}

// Compact complete seat records, including the VAT phase and clothing. A padded
// sphere keeps spectators in the draw through the full standing cheer.
function visibleSeats(crowd: THREE.InstancedMesh) {
  const fields = [crowd.instanceMatrix, crowd.instanceColor, crowd.geometry.attributes.crowdAnim,
    crowd.geometry.attributes.crowdLook].filter((a): a is THREE.InstancedBufferAttribute =>
      a instanceof THREE.InstancedBufferAttribute).map(attribute => ({attribute, source: attribute.array.slice()}));
  const positions = fields[0].source;
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), previous = new THREE.Matrix4();
  const seat = new THREE.Sphere(new THREE.Vector3(), 2.6);
  let lastCount = -1;
  return (camera: THREE.Camera) => {
    const count = crowd.userData.seatCount ?? positions.length / 16;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (lastCount === count && previous.equals(vp)) return;
    previous.copy(vp);
    lastCount = count;
    frustum.setFromProjectionMatrix(vp);
    let visible = 0;
    for (let i = 0; i < count; i++) {
      seat.center.fromArray(positions, i * 16 + 12);
      if (!frustum.intersectsSphere(seat)) continue;
      for (const {attribute, source} of fields) {
        const n = attribute.itemSize;
        for (let j = 0; j < n; j++) attribute.array[visible*n+j] = source[i*n+j];
      }
      visible++;
    }
    crowd.count = visible;
    for (const {attribute} of fields) {
      attribute.clearUpdateRanges();
      if (visible) attribute.addUpdateRange(0, visible * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  };
}

/** Player LODs install with the match; the crowd attaches later through `setCrowd` once it has streamed in. */
export async function installMatchLods(scene: THREE.Scene, roots: THREE.Object3D[], performanceTier=()=>false, phoneTier=()=>false, phoneDisplay=()=>false, cameraTier=()=>false) {
  if (!MeshoptSimplifier.supported) return undefined;
  await MeshoptSimplifier.ready;
  const cache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const distant = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const players = roots.flatMap(root => {
    const mesh = root.getObjectByName('CharacterMerged');
    if (!(mesh instanceof THREE.SkinnedMesh) || !Array.isArray(mesh.material) || !mesh.geometry.index) return [];
    // A static envelope covers a full stretch, jump and dive. Build it in
    // mesh space once, avoiding a CPU skin of every vertex for bounds.
    root.updateMatrixWorld(true);
    const localFromRoot = mesh.matrixWorld.clone().invert().multiply(root.matrixWorld);
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,.94,0),2.85).applyMatrix4(localFromRoot);
    mesh.frustumCulled = true;
    const near = mesh.geometry;
    const far = cache.get(near) ?? reduce(near, .28, mesh.material);
    cache.set(near, far);
    const proxy = mesh.getObjectByName('ShadowProxy');
    if (proxy instanceof THREE.Mesh) proxy.geometry.setIndex(far.index);
    const longShot = distant.get(near) ?? reduce(far,.54,mesh.material);
    distant.set(near,longShot);
    return [{root,mesh,near,far,longShot,materials:mesh.material,phone:null as ReturnType<typeof phonePlayer>|null}];
  });
  let crowdLods:{crowd:THREE.InstancedMesh,cull:(camera:THREE.Camera)=>void,full:THREE.BufferGeometry,seats:THREE.BufferGeometry,distantSeats:THREE.BufferGeometry}|undefined;
  const setCrowd=(crowd:THREE.InstancedMesh)=>{
    const full = crowd.geometry;
    // Keep seat count and animation addresses intact at broadcast distances.
    crowdLods={crowd,cull:visibleSeats(crowd),full,seats:full.index ? reduce(full, .44) : full,distantSeats:full.index ? reduce(full,.24) : full};
  };
  const eye = new THREE.Vector3();
  // Phone, full scene: shadows too small to see still cost a call per part. A far bat's is under a pixel wide, the
  // grip and handle (Bat_1, Bat_4) are inside the gloves, and the umpire's coat falls inside the body's shadow.
  const smallShadows:{mesh:THREE.Object3D,reach:number}[]=[];
  scene.traverse(o=>{if(o.castShadow&&/^Bat_[1-4]$|^Umpire_Jacket$/.test(o.name))smallShadows.push({mesh:o,reach:/^Bat_[14]$/.test(o.name)?5:16});});
  const unshadowed:THREE.Object3D[]=[]; // switched off for one draw only; onAfterRender puts them back
  const at=new THREE.Vector3();
  // Skinning reads bone matrices even when the render-list walk skips a
  // bone-only subtree. Keep any branches with props (notably HandBall).
  const boneOnly:THREE.Bone[]=[];
  for(const root of roots)root.traverse(o=>{
    if(!(o instanceof THREE.Bone)||o.parent instanceof THREE.Bone)return;
    let prop=false;
    o.traverse(child=>{if(child instanceof THREE.Mesh)prop=true;});
    if(!prop&&o.visible)boneOnly.push(o);
  });
  let wickets:ReturnType<typeof phoneWickets>|undefined;
  let lastPacked=false;
  const flat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  // Graphics V2: the phone path has no environment light, so players lit from behind (the batting camera faces the
  // sun) turned grey. A third of the kit colour lights itself, so whites stay white in shade.
  flat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * .35;');};
  flat.customProgramCacheKey=()=>'phone-player-selflit';
  let ground:ReturnType<typeof phoneGround>|undefined;
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    const phone=phoneTier(),small=phoneDisplay();
    // Performance camera play on a computer shares the batched distant stands and wickets, and keeps the textured
    // pitch, turf and scoreboard.
    const cameraLow=!phone&&cameraTier(),packed=phone||cameraLow;
    if(packed&&!ground)ground=phoneGround(scene);
    if((small||cameraLow)&&!wickets)wickets=phoneWickets(scene); // instanced stumps and bails (10 calls -> 2)
    if(packed!==lastPacked){
      for(const bone of boneOnly)bone.visible=!packed;
      lastPacked=packed;
    }
    wickets?.draw(small||cameraLow);
    ground?.(packed);
    if(crowdLods?.crowd.visible)crowdLods.cull(camera);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const low=performanceTier();
    // Phone, full scene (Balanced and up): distant players take the one-call flat path too. A fully drawn player is
    // ~12 calls (one per material); at 16 m and beyond the difference is not visible on a phone screen.
    const flatFar=!phone&&phoneDisplay();
    if(flatFar)for(const {mesh,reach} of smallShadows){
      // The coat's own matrix stays at the origin (its vertices are posed), so it always counts as far.
      if(!mesh.castShadow||(mesh.name!=='Umpire_Jacket'&&at.setFromMatrixPosition(mesh.matrixWorld).distanceTo(eye)<reach))continue;
      mesh.castShadow=false;unshadowed.push(mesh);
    }
    for (const player of players) {
      const {root,mesh,near,far,longShot,materials}=player;
      const d2=root.position.distanceToSquared(eye);
      // Camera play: the striker always keeps the authored kit and skin; distant players are one draw each.
      const distantCameraPlayer=cameraLow&&root!==roots[0]&&!!root.parent&&d2>16*16;
      if(root.visible&&(phone||(flatFar&&d2>16*16)||distantCameraPlayer)){
        player.phone??=phonePlayer(longShot,materials);
        player.phone.refresh();
        mesh.geometry=player.phone.geometry;
        mesh.material=flat;
        continue;
      }
      // On a phone screen the full mesh (eyes, brows, straps: extra calls) only pays off close to the camera.
      mesh.geometry = low && d2>24*24 ? longShot : d2>(small?5:16)**2 ? far : near;
    }
    if(crowdLods){
      const radius2=eye.x*eye.x + eye.z*eye.z;
      crowdLods.crowd.geometry = radius2>=45*45 ? crowdLods.full : low ? crowdLods.distantSeats : crowdLods.seats;
    }
  };
  // Kit changes and tier transitions must see the authored materials.
  scene.onAfterRender=()=>{
    for(const o of unshadowed)o.castShadow=true;
    unshadowed.length=0;
    for(const p of players)if(p.mesh.material===flat)p.mesh.material=p.materials;
  };
  const dispose = () => {
    scene.onBeforeRender=()=>{};
    scene.onAfterRender=()=>{};
    ground?.(false);
    wickets?.dispose();
    flat.dispose();
    for(const p of players)p.phone?.geometry.dispose();
    for (const [near,far] of cache) { near.dispose(); far.dispose(); }
    for (const lod of distant.values()) lod.dispose();
    if (crowdLods) {
      const {full,seats,distantSeats}=crowdLods;
      if (distantSeats !== full) distantSeats.dispose();
      if (seats !== full) { seats.dispose(); full.dispose(); }
    }
  };
  return { dispose, setCrowd };
}
