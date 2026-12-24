import { phoneBats, phoneGround, phonePlayer, phoneTurf, phoneWickets, type ShellLight } from './phoneLods';
import { lateSky } from './lateSky';
import { phonePitch } from './phonePitch';
import * as THREE from 'three';
import { floodlitShadowMaterial, fourTimes, groundShadow, groundShadowMaterial } from './groundShadow';
import { badge, Coats, onePiece, onePieceable, type OnePiece } from './onePiece';
import type { KitPaint } from './teamKit';
import { underRoof, type RoofShade } from './roofShade';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// Keep the original vertex buffers (including skinning and crowd VAT addresses).
// Only the index stream changes, so no second skeleton, pose update or material.
function reduce(g: THREE.BufferGeometry, fraction: number, materials?: THREE.Material[], face = false) {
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
    if ((face ? /eyelashes|_Trim/ : /eyebrow|eyelashes|high-poly|PadStraps|_Trim/).test(name)) continue;
    const src = new Uint32Array(index.array.subarray(group.start, group.start + group.count));
    // A face and its hands keep their shape close up: a third of their triangles left flat patches and let the teeth through the lips.
    const [out] = face && (/eyebrow|high-poly|_Helmet/.test(name) || (/_(Skin|Hair)$/.test(name) && src.length < 3 * 2800)) ? [src] : MeshoptSimplifier.simplify(src, points, 3, 3*Math.ceil(src.length*(face && /_(Skin|Pads|Cap|Hat)$/.test(name) ? Math.max(fraction, /Pads/.test(name) ? .45 : .65) : fraction)/3),
      materials ? .014 : .065, face && /_Skin$/.test(name) ? ['Sparse'] : ['Sparse','Permissive']); // skin is not opened along the edges of its picture: it left a hole in every neck
    const last = lod.groups.at(-1);
    if (materials && last?.materialIndex === group.materialIndex) last!.count += out.length;
    else if (materials) lod.addGroup(indices.length, out.length, group.materialIndex);
    for (const i of out) indices.push(i);
  }
  lod.setIndex(indices);
  return lod;
}

/** The same small thing (a ball, a bat's grip) with a share of its triangles, kept within one per cent of its shape. */
function lighter(g: THREE.BufferGeometry, fraction: number) {
  const pos = g.attributes.position, points = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { points[3*i] = pos.getX(i); points[3*i+1] = pos.getY(i); points[3*i+2] = pos.getZ(i); }
  const all = Uint32Array.from({length: g.index?.count ?? pos.count}, (_, i) => g.index?.getX(i) ?? i);
  const [out] = MeshoptSimplifier.simplify(all, points, 3, 3*Math.ceil(all.length*fraction/3), .01, []);
  const lod = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) lod.setAttribute(name, a);
  lod.setIndex(new THREE.BufferAttribute(out, 1));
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

export interface LodOptions {
  /** The player's own shirt, if it has one. */
  paint?: (root: THREE.Object3D) => KitPaint | undefined;
  night?: boolean; dusk?: boolean;
  /** Towards the sun, for shadows pressed onto the turf when there is no shadow map. */
  toSun?: THREE.Vector3;
  /** Light of the one-piece stand shell. */
  shell?: ShellLight;
  /** The stadium's own shadow on the field. */
  roof?: RoofShade;
  /** Pictures of spectators are on the seats. */
  people?: () => boolean;
  /** Told what the camera sees, before each drawing of the scene. */
  look?: (view: THREE.Frustum) => void;
}

/** Player LODs install with the match; the crowd attaches later through `setCrowd` once it has streamed in. */
export async function installMatchLods(scene: THREE.Scene, roots: THREE.Object3D[], performanceTier=()=>false, lightTier=()=>false, phoneDisplay=()=>false, options: LodOptions = {}) {
  if (!MeshoptSimplifier.supported) return undefined;
  await MeshoptSimplifier.ready;
  const cache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const distant = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const faces = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const shadeOf = options.night ? floodlitShadowMaterial(.2) : options.toSun && groundShadowMaterial(options.toSun, .5, options.roof);
  // A shadow is only an outline: a third of the far body's triangles draw the same one.
  const outlines = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const onGrass = (g: THREE.BufferGeometry) => { let o = outlines.get(g); if (!o) { o = reduce(g, .34); if (options.night) o = fourTimes(o); outlines.set(g, o); } return o; };
  type Whole = { close: OnePiece; distant: OnePiece };
  const coats = new Coats(!!options.night, options.roof, !!options.dusk);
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
    if (proxy instanceof THREE.Mesh) {
      // The shadow is the outline of the body as it is now: a collar sewn on after the two were made has corners the shadow did not know,
      // and the graphics chip refused to draw it at all.
      for (const name of ['position', 'skinIndex', 'skinWeight']) proxy.geometry.setAttribute(name, near.attributes[name]);
      proxy.geometry.setIndex(far.index);
    }
    const longShot = distant.get(near) ?? reduce(far,.54,mesh.material);
    distant.set(near,longShot);
    const materials = mesh.material, noSun = proxy instanceof THREE.Mesh && !proxy.castShadow;
    // Drawn in one call, made on first use: with the cloth's folds and the face up close, and a plainer one far away.
    let whole: Whole | undefined;
    const inOnePiece = onePieceable(materials) ? () => {
      if (whole) return whole;
      const face = faces.get(near) ?? reduce(near, .3, materials, true), marks = options.paint?.(root)?.uniforms.kitMarks.value as THREE.Texture | undefined;
      faces.set(near, face);
      const coat = (close: boolean) => coats.get(materials, marks, mesh.skeleton.bones.length, close);
      return whole = { close: onePiece(face, materials, coat(true)), distant: onePiece(longShot, materials, coat(false)) };
    } : undefined;
    let cast: THREE.SkinnedMesh | undefined;
    const onTurf = (make: boolean) => make && shadeOf ? cast ??= groundShadow(mesh, shadeOf) : cast;
    const paint = options.paint?.(root), stubble = (materials.find(m => /_Skin$/.test(m.name))?.userData.stubble as number | undefined) ?? .3;
    return [{root,mesh,paint,stubble,near,far,longShot,materials,inOnePiece,noSun,onTurf,made:()=>whole,swapped:false,phone:null as ReturnType<typeof phonePlayer>|null}];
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
  for(const root of roots)root.traverse(o=>{
    if(!(o instanceof THREE.Bone)||o.parent instanceof THREE.Bone)return;
    let prop=false;
    o.traverse(child=>{if(child instanceof THREE.Mesh)prop=true;});
    if(!prop)o.visible=false;
  });
  let wickets:ReturnType<typeof phoneWickets>|undefined;
  const flat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  // Graphics V2: the phone path has no environment light, so players lit from behind (the batting camera faces the
  // sun) turned grey. A third of the kit colour lights itself, so whites stay white in shade.
  flat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * .35;');};
  flat.customProgramCacheKey=()=>'phone-player-selflit';
  let ground:ReturnType<typeof phoneGround>|undefined;
  let priming = false;
  const seen=new THREE.Frustum(), seenVP=new THREE.Matrix4(), patch=new THREE.Sphere(new THREE.Vector3(),2.7);
  // The ball in the bowler's hand is 6,500 triangles for a few pixels, 20 m away. The ball in play keeps all of its own:
  // it fills a good part of the screen as it reaches the bat.
  const held=scene.getObjectByName('HandBall'), leather=held instanceof THREE.Mesh?held as THREE.Mesh<THREE.BufferGeometry>:undefined;
  const ownLeather=leather?.geometry, plainLeather=ownLeather&&lighter(ownLeather,.16);
  let bats:ReturnType<typeof phoneBats>, smallThings=false;
  let turf:ReturnType<typeof phoneTurf>, pitch:ReturnType<typeof phonePitch>, sky:ReturnType<typeof lateSky>|undefined, backdrop:THREE.Scene['background']=null;
  scene.onBeforeRender = (renderer, _scene, camera) => {
    const packed=lightTier(),small=phoneDisplay(); // packed: the Performance setting's way of drawing, on any device
    if(packed&&!ground)ground=phoneGround(scene,options.shell);
    if((small||packed)&&!wickets)wickets=phoneWickets(scene); // instanced stumps and bails (10 calls -> 2)
    if(packed!==smallThings){
      smallThings=packed;
      if(leather){leather.geometry=packed?plainLeather!:ownLeather!;for(const seam of leather.children)seam.visible=!packed;}
      if(packed){bats??=phoneBats(scene,g=>lighter(g,.1));turf??=phoneTurf(scene,options.shell);if(!pitch&&(pitch=phonePitch(scene,options.shell)))underRoof(pitch.material,options.roof);}
      bats?.show(packed);
      turf?.show(packed);
      pitch?.show(packed);
    }
    if(packed&&renderer)pitch?.draw(renderer as unknown as THREE.WebGLRenderer);
    wickets?.draw(small||packed);
    ground?.show(packed,options.people?.());
    seen.setFromProjectionMatrix(seenVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(packed)ground?.look(seen);
    options.look?.(seen);
    if(renderer&&scene.background instanceof THREE.Texture){
      sky??=lateSky(renderer as unknown as THREE.WebGLRenderer,scene.background as THREE.Texture<{height:number}>,scene);
      backdrop=scene.background;scene.background=null; // for this drawing only
    }
    if(sky)sky.mesh.visible=!!backdrop;
    if(crowdLods?.crowd.visible)crowdLods.cull(camera);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const low=performanceTier();
    // Computers blend in linear light before the tone curve, where the same share of black looks weaker.
    if(shadeOf)shadeOf.opacity=options.night?(low?.2:.4):(low?.5:.66);
    // Phone, full scene (Balanced and up): distant players take the one-call flat path too. A fully drawn player is
    // ~12 calls (one per material); at 16 m and beyond the difference is not visible on a phone screen.
    const flatFar=!packed&&small;
    if(flatFar)for(const {mesh,reach} of smallShadows){
      // The coat's own matrix stays at the origin (its vertices are posed), so it always counts as far.
      if(!mesh.castShadow||(mesh.name!=='Umpire_Jacket'&&at.setFromMatrixPosition(mesh.matrixWorld).distanceTo(eye)<reach))continue;
      mesh.castShadow=false;unshadowed.push(mesh);
    }
    let odd=false;
    for (const player of players) {
      const {root,mesh,near,far,longShot,materials}=player;
      const d2=root.position.distanceToSquared(eye);
      const shadow=player.onTurf(false);
      if(shadow)shadow.visible=false;
      // Outfielders are not in the sun's shadow map (it covers the pitch): on a computer theirs are pressed onto the turf.
      if((options.night||(player.noSun&&!small&&!low))&&!packed&&(root.visible||priming)&&(priming||(d2<70*70&&seen.intersectsSphere(patch.set(root.position,2.7))))){
        const own=player.onTurf(true);
        if(own){own.visible=true;own.geometry=onGrass(longShot);}
      }
      if((root.visible||priming)&&(packed||(flatFar&&d2>16*16))){
        player.swapped=true;
        if(player.inOnePiece){
          const whole=player.inOnePiece(),piece=(priming?(odd=!odd):d2<(packed?144:0))?whole.close:whole.distant;
          piece.refresh();
          badge(mesh.skeleton,player.paint,player.stubble);
          mesh.geometry=piece.geometry;
          mesh.material=piece.material;
          // Performance has no shadow map: the nearer players' shadows are pressed onto the turf.
          const own=packed&&(priming||(d2<34*34&&seen.intersectsSphere(patch.set(root.position,2.7))))?player.onTurf(true):undefined;
          if(own){own.visible=true;own.geometry=onGrass(longShot);}
          continue;
        }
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
    if(backdrop){scene.background=backdrop;backdrop=null;}
    for(const o of unshadowed)o.castShadow=true;
    unshadowed.length=0;
    for(const p of players)if(p.swapped){p.mesh.material=p.materials;p.swapped=false;}
  };
  /** Put the scene in the state it is drawn in, so that a shader compile sees those materials; then back. */
  const prime = async (camera: THREE.Camera, work: () => Promise<unknown>) => {
    priming = true;
    const before = scene.onBeforeRender as (...a: unknown[]) => void, after = scene.onAfterRender as (...a: unknown[]) => void;
    before(null, scene, camera);
    priming = false;
    const done = work(); // compileAsync collects its materials before its first pause
    after();
    for (const p of players) { const shadow = p.onTurf(false); if (shadow) shadow.visible = false; }
    await done;
  };
  const dispose = () => {
    scene.onBeforeRender=()=>{};
    scene.onAfterRender=()=>{};
    ground?.show(false);
    wickets?.dispose();
    flat.dispose();
    coats.dispose();
    shadeOf?.dispose();
    for(const p of players){
      p.phone?.geometry.dispose();
      const whole=p.made();
      if(whole)for(const piece of [whole.close,whole.distant])piece.geometry.dispose();
    }
    for(const g of faces.values())g.dispose();
    for(const g of outlines.values())g.dispose();
    if(leather&&ownLeather){leather.geometry=ownLeather;for(const seam of leather.children)seam.visible=true;}
    plainLeather?.dispose();
    bats?.show(false);bats?.dispose();turf?.dispose();pitch?.dispose();sky?.dispose();
    for (const [near,far] of cache) { near.dispose(); far.dispose(); }
    for (const lod of distant.values()) lod.dispose();
    if (crowdLods) {
      const {full,seats,distantSeats}=crowdLods;
      if (distantSeats !== full) distantSeats.dispose();
      if (seats !== full) { seats.dispose(); full.dispose(); }
    }
  };
  return { dispose, setCrowd, prime, screens: (colour: THREE.Color) => ground?.screens(colour) };
}
