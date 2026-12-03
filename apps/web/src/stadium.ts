import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameSnapshot, Shot } from '../../../packages/cricket';
import { bowlingClipTime } from '../../../packages/animation';
import { HumanRig } from './rig';
import { poseBatter, poseBowler, poseFielder, poseCelebrate, poseRun, poseCatch, poseFielderRun, poseThrow, poseDismissed, THROW_RELEASE, poseBatterLive } from './poses';
import { RELEASE_TIME } from '../../../packages/cricket';
import { RESULT_DELAY } from '../../../packages/cricket/config';

/**
 * glTF splits a character into one SkinnedMesh per primitive; Three updates the skeleton once per
 * SkinnedMesh per pass. Merge them into one mesh with material groups so each character costs one
 * skeleton update (measured: 57 skinned meshes cost ~11 ms of a 17 ms frame on Intel UHD).
 */
function mergeSkinned(root: THREE.Object3D) {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
  if (meshes.length < 2) return;
  const first = meshes[0];
  const common = Object.keys(first.geometry.attributes).filter(k => meshes.every(m => m.geometry.attributes[k]));
  const geoms = meshes.map(m => {
    const g = m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!common.includes(k)) g.deleteAttribute(k);
    return g;
  });
  const merged = mergeGeometries(geoms, true);
  if (!merged) return;
  const materials = meshes.map(m => m.material as THREE.Material);
  const mesh = new THREE.SkinnedMesh(merged, materials);
  mesh.name = 'CharacterMerged';
  first.parent!.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
  meshes.forEach(m => m.removeFromParent());
  geoms.forEach(g => g.dispose());
}

/** Skinned character posed procedurally each frame by the IK rig (no free-running clips). */
class Actor {
  readonly rig: HumanRig;
  constructor(readonly root: THREE.Object3D) {
    this.rig = new HumanRig(root);
    root.traverse(o => { if (o instanceof THREE.SkinnedMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; } });
  }
}

const THROW_SECONDS=0.95;

export class Stadium {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(47, 1, .1, 260);
  ball: THREE.Mesh;
  batter?: Actor;
  bowler?: Actor;
  fielders: Actor[] = [];
  private handBall?: THREE.Mesh;
  private runClock = 0;
  /** Live tracked bat in world metres (same transform the physics uses); null = classic animation. */
  private liveBat: { grip: { x: number; y: number; z: number }; tip: { x: number; y: number; z: number } } | null = null;
  private wasLive = false;
  private resultClock = 0;
  private dismissBlend = 0;
  // Visual-only fielding (the engine's ball/outcome are untouched): the nearest outfielder chases, picks up and throws.
  private home: THREE.Vector3[] = [];
  private fm: { i: number; mode: 'idle' | 'chase' | 'throw' | 'return'; t: number; flight: number; from: THREE.Vector3 } = { i: -1, mode: 'idle', t: 0, flight: -1, from: new THREE.Vector3() };
  private fieldBall = false;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private lastDt = 0;
  private hand: 'left' | 'right' = 'right';
  private idleClock = 0;
  /** Dev/test only: fixed camera for visual inspection and forced clip pose. */
  debug?: { pos: [number, number, number]; look: [number, number, number]; shot?: Shot; progress?: number; outcome?: string; runT?: number; blend?: number; mode?: 'catch'|'run'|'throw'; k?: number };
  private batPivot = new THREE.Group();
  private look = new THREE.Vector3(0, 1, -3);
  private tmpWant = new THREE.Vector3();
  ready: Promise<void>;
  trail: THREE.Mesh[] = [];
  private observer: ResizeObserver;
  private previousBall = new THREE.Vector3();
  private frame = 0;
  private elapsed = 0;
  fps = 0;
  error = '';
  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // refreshed every other frame in draw()
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#728a9e');
    this.scene.fog = new THREE.Fog('#8c9aab', 90, 220);
    this.addSky();
    this.camera.position.set(2.4, 3.3, 15.5);
    this.camera.lookAt(0, 1.1, -4);
    this.scene.add(new THREE.HemisphereLight('#d5e7ff', '#344e2b', 2.2));
    const sun = new THREE.DirectionalLight('#ffdbab', 3.1);
    sun.position.set(-22, 38, -25); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -35; sun.shadow.camera.right = 35;
    sun.shadow.camera.top = 35; sun.shadow.camera.bottom = -35; sun.shadow.normalBias = .04;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight('#93baff', 1.2); fill.position.set(30, 18, 20); this.scene.add(fill);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(.085, 16, 12), new THREE.MeshStandardMaterial({ color: '#fc523c', roughness: .38, emissive: '#ba2406', emissiveIntensity: .4 }));
    this.ball.castShadow = true; this.scene.add(this.ball);
    for (let i=0;i<12;i++) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.035, 6, 4), new THREE.MeshBasicMaterial({ color:'#ffca65', transparent:true, opacity: (1-i/12)*.65 }));
      this.trail.push(dot); this.scene.add(dot); dot.visible = false;
    }
    this.ready = this.load();
    this.observer = new ResizeObserver(()=>this.resize()); this.observer.observe(host); this.resize();
  }
  private async load() {
    const loader = new GLTFLoader();
    const [stadium, batterGltf, bowlerGltf, fielderGltf, fielderLod, equipment] = await Promise.all(['/assets/stadium.glb','/assets/batter.glb','/assets/bowler.glb','/assets/fielder.glb','/assets/fielder_lod.glb','/assets/equipment.glb'].map(p=>loader.loadAsync(p)));
    // Merge static stadium parts by material. Retain independent articulated
    // athlete nodes below. Thousands of exported objects need only a few draws.
    stadium.scene.updateMatrixWorld(true);
    const batches=new Map<string,{material:THREE.Material,geometries:THREE.BufferGeometry[],canopy:boolean}>();
    stadium.scene.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material)){
      const canopy=o.name.includes('Canopy'),key=o.material.uuid+canopy;
      let group=batches.get(key);if(!group){group={material:o.material,geometries:[],canopy};batches.set(key,group);}
      group.geometries.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
    }});
    batches.forEach(group=>{const geometry=mergeGeometries(group.geometries);if(geometry){const mesh=new THREE.Mesh(geometry,group.material);mesh.name='stadium_batch'+(group.canopy?'_canopy':'');mesh.receiveShadow=true;mesh.castShadow=group.canopy;this.scene.add(mesh);}group.geometries.forEach(g=>g.dispose());});
    stadium.scene.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});
    // Grass, pitch, creases, rope and floodlights come from the textured stadium.glb (PBR maps).
    for(const radius of [28,43]){
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius,radius+.09,128),new THREE.MeshBasicMaterial({color:'#e2ded1',side:THREE.DoubleSide,transparent:true,opacity:radius===43?1:.35}));
      ring.rotation.x=-Math.PI/2;ring.position.y=.025;this.scene.add(ring);
    }
    [batterGltf,bowlerGltf,fielderGltf,fielderLod].forEach(g=>mergeSkinned(g.scene));
    const spawn=(gltf:typeof batterGltf)=>new Actor(clone(gltf.scene));
    batterGltf.scene.traverse(o=>{if(o instanceof THREE.Mesh){(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{const mm=m as THREE.MeshStandardMaterial;if(mm.name==='Batter_Pads')mm.color.set('#d8cfae');else if(mm.name==='Batter_Gloves')mm.color.set('#e8742a');else if(mm.name==='Batter_Shoes')mm.color.set('#b9c0c8');});}});
    this.batter=spawn(batterGltf);this.addGrille(this.batter);this.batter.root.position.set(-.65,0,9.5);this.batter.root.rotation.y=Math.PI;this.scene.add(this.batter.root);
    const bat=equipment.scene.getObjectByName('Bat')?.clone();if(bat){bat.name='Bat';bat.position.set(0,0,0);bat.rotation.set(0,0,0);this.batPivot.add(bat);this.scene.add(this.batPivot);}
    this.bowler=spawn(bowlerGltf);{const hb=new THREE.Mesh(this.ball.geometry,this.ball.material);hb.name='HandBall';hb.castShadow=true;this.handBall=hb;const hand=this.bowler.rig.b('hand_r');const ws=new THREE.Vector3();hand.getWorldScale(ws);hb.scale.setScalar(1/Math.max(ws.x,1e-4));hand.add(hb);}this.bowler.root.position.set(.2,0,-10.3);this.scene.add(this.bowler.root);
    for(const [x,z] of [[-1.1,13.6],[-18,-12],[21,-19],[-30,8],[29,13],[12,-32]]){
      const keeper=this.fielders.length===0,f=spawn(keeper?fielderGltf:fielderLod);if(!keeper)f.root.traverse(o=>{if(o instanceof THREE.Mesh)o.castShadow=false;});f.root.position.set(x,0,z);f.root.rotation.y=Math.atan2(-x,-z);this.scene.add(f.root);this.fielders.push(f);
    }
    this.home=this.fielders.map(f=>f.root.position.clone());
    for(const z of [-10.06,10.06]) {const e=equipment.scene.clone();['Bat','Helmet','Pads','Ball'].forEach(n=>e.getObjectByName(n)?.removeFromParent());e.position.z=z;this.scene.add(e);}
    this.scene.traverse(o=>{if(o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh) && !o.name.startsWith('stadium_batch')){o.castShadow=o.name!=='Field';o.receiveShadow=true;}});
    // Deterministic instanced crowd; no individual runtime character rigs.
    const geo=new THREE.SphereGeometry(.2,5,4),mat=new THREE.MeshStandardMaterial({roughness:1});
    const crowd=new THREE.InstancedMesh(geo,mat,1152);const dummy=new THREE.Object3D();let idx=0;
    for(let section=0;section<48;section++)for(let row=0;row<4;row++)for(let seat=0;seat<6;seat++){
      const a=section*Math.PI/24+(seat-2.5)*.018,r=53+row*2.7;dummy.position.set(Math.sin(a)*r,2.65+row*1.35,Math.cos(a)*r);dummy.scale.set(1,1.5,1);dummy.updateMatrix();crowd.setMatrixAt(idx,dummy.matrix);crowd.setColorAt(idx,new THREE.Color(['#d1a978','#e7e0cc','#214e88','#172435'][idx%4]));idx++;
    }this.scene.add(crowd);
  }
  private quality='balanced';private budget=false;
  setQuality(quality:string) {this.quality=quality;this.applyPixelRatio();this.renderer.shadowMap.enabled=quality!=='low';this.resize();}
  /** Camera batting shares the GPU with pose detection: render at reduced resolution while it is on. */
  setCameraBudget(on:boolean){if(on===this.budget)return;this.budget=on;this.applyPixelRatio();this.resize();}
  private applyPixelRatio(){const base=this.quality==='low'?1:Math.min(devicePixelRatio,1.5);this.renderer.setPixelRatio(this.budget?Math.max(0.5,base*0.7):base);}
  /** Gradient dusk sky dome plus additive glow sprites at the four floodlight towers. */
  private addSky(){
    const sky=new THREE.Mesh(new THREE.SphereGeometry(240,24,12),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,
      uniforms:{top:{value:new THREE.Color('#1c3a6e')},mid:{value:new THREE.Color('#7f9fc4')},low:{value:new THREE.Color('#f0b98a')}},
      vertexShader:'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'uniform vec3 top;uniform vec3 mid;uniform vec3 low;varying float h;void main(){float t=clamp(h,0.,1.);vec3 c=mix(low,mid,smoothstep(0.,.25,t));c=mix(c,top,smoothstep(.2,.8,t));gl_FragColor=vec4(c,1.);}'}));
    sky.renderOrder=-10;this.scene.add(sky);
    const cv=document.createElement('canvas');cv.width=cv.height=64;const g=cv.getContext('2d')!;
    const gr=g.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(255,248,225,1)');gr.addColorStop(.25,'rgba(255,236,190,.55)');gr.addColorStop(1,'rgba(255,230,170,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);
    const tex=new THREE.CanvasTexture(cv);tex.colorSpace=THREE.SRGBColorSpace;
    for(let i=0;i<4;i++){const a=Math.PI/4+i*Math.PI/2;
      const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false}));
      sp.position.set(Math.sin(a)*66,36,Math.cos(a)*66);sp.scale.setScalar(26);this.scene.add(sp);}
  }
  private addGrille(a:Actor){
    const head=a.rig.b('Head'),inv=a.rig.restRootQuat('Head').clone().invert();
    const ws=new THREE.Vector3();head.getWorldScale(ws);const g=new THREE.Group();g.name='HelmetGrille';g.quaternion.copy(inv);g.scale.setScalar(1/Math.max(ws.x,1e-4));
    const mat=new THREE.MeshStandardMaterial({color:'#9aa3ad',metalness:.8,roughness:.35});
    for(let i=0;i<4;i++){const bar=new THREE.Mesh(new THREE.BoxGeometry(.2,.008,.008),mat);bar.position.set(0,.04+i*.035,.125);g.add(bar);}
    for(const x of[-.09,0,.09]){const bar=new THREE.Mesh(new THREE.BoxGeometry(.008,.11,.008),mat);bar.position.set(x,.075,.125);g.add(bar);}
    head.add(g);
  }
  setLiveBat(bat:{grip:{x:number;y:number;z:number};tip:{x:number;y:number;z:number}}|null){this.liveBat=bat;}
  setHandedness(hand:'left'|'right'){this.hand=hand;if(this.batter)this.batter.root.position.x=hand==='left'?.65:-.65;const k=this.fielders[0];if(k)k.root.position.x=hand==='left'?1.1:-1.1;}
  private resize(){const {width,height}=this.host.getBoundingClientRect();if(!height)return;this.renderer.setSize(width,height);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();}
  draw(s:GameSnapshot,dt:number,lobby:boolean){
    this.elapsed+=dt;this.frame++;if(this.elapsed>=1){this.fps=Math.round(this.frame/this.elapsed);this.elapsed=0;this.frame=0;}
    const inHand=!this.debug&&(s.phase==='ready'||(s.phase==='bowling'&&s.time<RELEASE_TIME));
    if(this.handBall)this.handBall.visible=inHand||(!!this.debug&&this.debug.outcome===undefined);
    this.ball.visible=s.phase!=='ready'&&s.phase!=='complete'&&!inHand;
    this.ball.position.set(s.ball.x,s.ball.y,s.ball.z);
    if(s.phase==='flight') {for(let i=this.trail.length-1;i>0;i--)this.trail[i].position.copy(this.trail[i-1].position);this.trail[0].position.copy(this.previousBall);}
    if(this.fieldBall){this.ball.visible=true;this.ball.position.copy(this.fieldBallPos);}
    this.previousBall.copy(this.ball.position);this.trail.forEach(x=>x.visible=s.phase==='flight');
    this.idleClock+=dt;this.lastDt=dt;
    this.resultClock=s.phase==='result'?this.resultClock+dt:0;
    this.updateFielding(s,dt);
    if(this.debug)this.poseAll(this.debug.shot??s.shot,this.debug.progress??0,s);else this.poseAll(s.shot,s.swingProgress,s);
    if(this.debug){this.camera.position.set(...this.debug.pos);this.camera.lookAt(...this.debug.look);this.renderer.shadowMap.needsUpdate=true;this.renderer.render(this.scene,this.camera);return;}
    if(lobby){this.camera.position.set(15,9,26);this.camera.lookAt(0,.4,-7);}else{const side=this.hand==='left'?-1:1;
      // Readable broadcast view; after a delivery resolves the view drifts toward where the ball finished.
      const follow=s.phase==='result'?1:0;
      const want=this.tmpWant.set(THREE.MathUtils.clamp(s.ball.x,-20,20)*.4*follow,1,-3*(1-.55*follow)+s.ball.z*.45*follow*(s.ball.z<9?1:0));
      this.look.lerp(want,1-Math.exp(-2.2*dt));
      this.camera.position.set(side*1.8+this.look.x*.15,4.5,21);this.camera.lookAt(this.look);}
    this.renderer.shadowMap.needsUpdate=(this.frame&1)===0;
    this.renderer.render(this.scene,this.camera);
  }
  private fieldBallPos = new THREE.Vector3();
  private face(a:Actor,dx:number,dz:number){a.root.rotation.y=Math.atan2(dx,dz);}
  private updateFielding(s:GameSnapshot,dt:number){
    if(this.debug||this.fielders.length<2)return;
    const fm=this.fm,out=s.phase==='result'?s.lastResult?.outcome:undefined;
    const struck=s.contactQuality!==undefined&&s.contactQuality!=='miss';
    if(s.phase==='bowling'&&fm.mode==='throw'){this.fieldBall=false;fm.mode='return';}
    if(fm.mode==='idle'&&s.phase==='flight'&&struck){
      const lv=s.launchVelocity,tx=s.ball.x+(lv?lv.x*1.2:0),tz=s.ball.z+(lv?lv.z*1.2:0);
      if(Math.hypot(tx,tz)>14){let best=-1,bd=1e9;for(let i=1;i<this.fielders.length;i++){const d=Math.hypot(this.home[i].x-tx,this.home[i].z-tz);if(d<bd){bd=d;best=i;}}
        if(best>0){fm.i=best;fm.mode='chase';fm.t=0;}}
    }
    if(fm.i<0)return;
    const a=this.fielders[fm.i],pos=a.root.position,home=this.home[fm.i];
    const moveTo=(tx:number,tz:number,speed:number)=>{const dx=tx-pos.x,dz=tz-pos.z,d=Math.hypot(dx,dz);if(d<1e-3)return 0;const st=Math.min(d,speed*dt);pos.x+=dx/d*st;pos.z+=dz/d*st;this.face(a,dx,dz);return d-st;};
    if(fm.mode==='chase'){
      if(s.phase==='result'&&(out==='bowled'||out==='caught'||out==='six'||out==='four'))fm.mode='return';
      else{const tx=THREE.MathUtils.clamp(s.ball.x,-44,44),tz=THREE.MathUtils.clamp(s.ball.z,-44,44);const dist=Math.hypot(tx-pos.x,tz-pos.z);
        // Sprint during flight; once the ball has stopped, close any remaining gap within ~0.45 s (visual only).
        const speed=s.phase==='result'?THREE.MathUtils.clamp(dist/0.45,9,24):10;
        const rem=moveTo(tx,tz,speed);
        if(s.phase==='result'&&rem<0.6){fm.mode='throw';fm.t=0;fm.flight=-1;fm.from.set(s.ball.x,.09,s.ball.z);this.fieldBall=true;this.fieldBallPos.copy(fm.from);}}
    }
    if(fm.mode==='throw'){
      fm.t+=dt;const k=Math.min(fm.t/THROW_SECONDS,1);
      const keeper=this.fielders[0].root.position;
      this.face(a,keeper.x-pos.x,keeper.z-pos.z);
      if(k<0.25)this.fieldBallPos.copy(fm.from);
      else if(k<THROW_RELEASE){a.rig.b('hand_r').getWorldPosition(this.fieldBallPos);}
      else{
        if(fm.flight<0){fm.flight=0;a.rig.b('hand_r').getWorldPosition(fm.from);}
        fm.flight+=dt;const u=Math.min(fm.flight/0.5,1);
        this.tmpA.set(keeper.x,1.0,keeper.z);this.fieldBallPos.lerpVectors(fm.from,this.tmpA,u);this.fieldBallPos.y+=Math.sin(u*Math.PI)*2.2;
        if(u>=1){this.fieldBall=false;}
      }
      if(k>=1){fm.mode='return';this.fieldBall=false;}
    }
    if(fm.mode==='return'){
      this.fieldBall=false;
      const rem=moveTo(home.x,home.z,5);
      if(rem<0.05){pos.copy(home);fm.mode='idle';fm.i=-1;a.root.rotation.y=Math.atan2(-home.x,-home.z);}
    }
  }
  private lastBowlT = -1;
  private lastBatKey = '';
  private poseAll(shot:Shot,progress:number,s:GameSnapshot){
    this.scene.updateMatrixWorld(true);
    const f=this.frame;
    if(this.batter){
      // Idle sway only needs ~30 Hz; swings run every frame.
      const key=progress>0?'swing':String(f>>1);
      const runs=this.debug?.runT!==undefined?1:s.phase==='result'&&s.lastResult?.outcome==='runs'?s.lastResult.runs:0;
      const wicketNow=this.debug?this.debug.outcome==='bowled'||this.debug.outcome==='caught':s.phase==='result'&&!!s.lastResult?.wicket&&progress<=0;
      const target=wicketNow?(this.debug?.blend??1):0;
      this.dismissBlend=this.debug?target:THREE.MathUtils.clamp(this.dismissBlend+Math.sign(target-this.dismissBlend)*Math.min(Math.abs(target-this.dismissBlend),(target>this.dismissBlend?2.2:3)*this.lastDt),0,1);
      if(this.dismissBlend>0.001){
        this.lastBatKey='dismissed';
        const {batQuat,topSide}=poseDismissed(this.batter.rig,this.dismissBlend,this.idleClock,this.hand);
        this.batter.root.updateMatrixWorld(true);
        const socket=this.batter.root.getObjectByName(topSide==='l'?'Socket_BatGrip_L':'Socket_BatGrip');
        const q=this.batter.rig.toWorldQuat(batQuat);this.batPivot.quaternion.copy(q);
        if(socket){socket.getWorldPosition(this.batPivot.position);this.batPivot.position.sub(new THREE.Vector3(0,.06,0).applyQuaternion(q));}
      }else if(runs>0){
        if(this.debug?.runT!==undefined)this.runClock=this.debug.runT;else this.runClock+=this.lastDt;
        const legDur=RESULT_DELAY/runs,leg=Math.min(this.runClock/legDur,runs),i=Math.min(Math.floor(leg),runs-1),u=leg-i,fwd=i%2===0;
        const z=fwd?9.5-19*u:-9.5+19*u;
        this.batter.root.position.z=z;this.batter.root.rotation.y=fwd?Math.PI:0;
        this.lastBatKey='run';
        const {batQuat,topSide}=poseRun(this.batter.rig,this.runClock*Math.max(1,1.5/legDur),this.hand);
        this.batter.root.updateMatrixWorld(true);
        const socket=this.batter.root.getObjectByName(topSide==='l'?'Socket_BatGrip_L':'Socket_BatGrip');
        const q=this.batter.rig.toWorldQuat(batQuat);this.batPivot.quaternion.copy(q);
        if(socket){socket.getWorldPosition(this.batPivot.position);this.batPivot.position.sub(new THREE.Vector3(0,.06,0).applyQuaternion(q));}
      }else{
      if(this.runClock>0){this.runClock=0;this.batter.root.position.z=9.5;this.batter.root.rotation.y=Math.PI;this.lastBatKey='';}
      if(this.liveBat&&!this.debug){
        // Live batting: the bat sits exactly where the physics bat is; the batter steps so the hands stay reachable.
        const w=this.liveBat,h=this.hand==='left'?-1:1,root=this.batter.root,k=Math.min(1,this.lastDt*6);
        root.position.x+=(THREE.MathUtils.clamp(w.grip.x-h*0.42,-1.4,1.4)-root.position.x)*k;
        root.position.z+=(THREE.MathUtils.clamp(w.grip.z+0.38,9.0,10.1)-root.position.z)*k;
        root.rotation.y=Math.PI;root.updateMatrixWorld(true);
        const g=root.worldToLocal(this.tmpA.set(w.grip.x,w.grip.y,w.grip.z)).clone(),tip=root.worldToLocal(this.tmpB.set(w.tip.x,w.tip.y,w.tip.z)).clone();
        const {batQuat}=poseBatterLive(this.batter.rig,g,tip.sub(g).normalize(),this.hand);
        const q=this.batter.rig.toWorldQuat(batQuat);this.batPivot.quaternion.copy(q);
        this.batPivot.position.set(w.grip.x,w.grip.y,w.grip.z).sub(new THREE.Vector3(0,.06,0).applyQuaternion(q));
        this.lastBatKey='live';this.wasLive=true;
      }else{
      if(this.wasLive){this.wasLive=false;this.batter.root.position.set(this.hand==='left'?.65:-.65,0,9.5);this.lastBatKey='';}
      if(progress>0||key!==this.lastBatKey||this.debug){
        this.lastBatKey=key;
        const {batQuat,topSide}=poseBatter(this.batter.rig,shot,progress,this.hand,this.idleClock);
        this.batter.root.updateMatrixWorld(true);
        const socket=this.batter.root.getObjectByName(topSide==='l'?'Socket_BatGrip_L':'Socket_BatGrip');
        const q=this.batter.rig.toWorldQuat(batQuat);this.batPivot.quaternion.copy(q);
        if(socket){socket.getWorldPosition(this.batPivot.position);this.batPivot.position.sub(new THREE.Vector3(0,.06,0).applyQuaternion(q));}
      }
      }
      }
    }
    const out=this.debug?.outcome??(s.phase==='result'?s.lastResult?.outcome:undefined);
    const wicketCelebration=out==='bowled'||out==='caught';
    if(this.bowler&&wicketCelebration){poseCelebrate(this.bowler.rig,this.idleClock);this.lastBowlT=-1;}
    else if(this.bowler){const t=bowlingClipTime(s.phase==='complete'?0:s.time,RELEASE_TIME);if(Math.abs(t-this.lastBowlT)>1e-4||this.debug){this.lastBowlT=t;poseBowler(this.bowler.rig,t);}}
    // Fielders barely move: staggered ~8 Hz updates.
    const fm=this.fm,d=this.debug;
    this.fielders.forEach((fl,i)=>{
      if(i===0){
        // Keeper: hands track the ball while it arrives; on a catch they cup it, then burst into celebration.
        const ballTracked=d?d.mode==='catch':(s.phase==='flight'&&s.contactQuality==='edge'&&s.ball.z>2)||(s.phase==='bowling'&&s.time>RELEASE_TIME+0.15)||(s.phase==='result'&&(out==='caught'||(out==='dot'&&s.ball.z>10)));
        if(ballTracked){
          fl.root.updateMatrixWorld(true);
          const local=fl.root.worldToLocal(this.tmpB.set(s.ball.x,s.ball.y,s.ball.z));
          if(d?.mode==='catch'&&d.k!==undefined)local.set(0.1,1.0,0.5);
          poseCatch(fl.rig,local,this.idleClock,d?.mode==='catch'?(d.k??0):out==='caught'?this.resultClock>0.45?Math.min((this.resultClock-0.45)/0.5,1):0:0);
        }else if((f+i)%4===0)poseFielder(fl.rig,this.idleClock+i*.9,1);
        return;
      }
      if(d?.mode==='run'){poseFielderRun(fl.rig,this.idleClock);return;}
      if(d?.mode==='throw'&&i===1){poseThrow(fl.rig,d.k??0);return;}
      if(fm.i===i&&fm.mode==='throw'){poseThrow(fl.rig,Math.min(fm.t/THROW_SECONDS,1));return;}
      if(fm.i===i&&fm.mode!=='idle'){poseFielderRun(fl.rig,this.idleClock);return;}
      if((f+i)%4===0)poseFielder(fl.rig,this.idleClock+i*.9,0);
    });
  }
  dispose(){this.observer.disconnect();this.scene.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>m.dispose());}});this.renderer.dispose();this.renderer.domElement.remove();}
}
