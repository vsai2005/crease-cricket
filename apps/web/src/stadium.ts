import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameSnapshot } from '../../../packages/cricket';
import { sampleBattingPose, sampleBowlingPose } from '../../../packages/animation';

export class Stadium {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(47, 1, .1, 260);
  ball: THREE.Mesh;
  batter?: THREE.Object3D;
  bowler?: THREE.Object3D;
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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#728a9e');
    this.scene.fog = new THREE.Fog('#8c9aab', 90, 220);
    this.camera.position.set(5.5, 5.1, 19);
    this.camera.lookAt(0, 1, -5);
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
    const [stadium, athlete, equipment] = await Promise.all(['/assets/stadium.glb','/assets/athlete.glb','/assets/equipment.glb'].map(p=>loader.loadAsync(p)));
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
    // Striped mowing pattern, thin chalk boundary and an inner practice circle.
    for(let i=-6;i<=6;i++){
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 99),new THREE.MeshStandardMaterial({color:i%2?'#376a49':'#2d5d40',roughness:1}));
      stripe.rotation.x=-Math.PI/2;stripe.position.set(i*7.5,.005,0);stripe.receiveShadow=true;this.scene.add(stripe);
    }
    // The pitch lies above the mowing planes.
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05,20.12),new THREE.MeshStandardMaterial({color:'#b5a079',roughness:1}));
    pitch.rotation.x=-Math.PI/2; pitch.position.y=.04;pitch.receiveShadow=true;this.scene.add(pitch);
    for(const z of [-8.84,8.84]){
      const line=new THREE.Mesh(new THREE.PlaneGeometry(3.6,.06),new THREE.MeshBasicMaterial({color:'#f4f7fa'}));line.rotation.x=-Math.PI/2;line.position.set(0,.045,z);this.scene.add(line);
    }
    for(const radius of [28,43]){
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius,radius+.09,128),new THREE.MeshBasicMaterial({color:'#e2ded1',side:THREE.DoubleSide,transparent:true,opacity:radius===43?1:.35}));
      ring.rotation.x=-Math.PI/2;ring.position.y=.025;this.scene.add(ring);
    }
    this.batter=clone(athlete.scene);this.batter.position.set(-.65,0,9);this.batter.rotation.y=.2;this.scene.add(this.batter);
    this.bowler=clone(athlete.scene);this.bowler.position.set(0,0,-11);this.bowler.rotation.y=Math.PI;this.scene.add(this.bowler);
    for(const [x,z] of [[0,12],[-18,-12],[21,-19],[-30,8],[29,13],[12,-32]]){
      const f=clone(athlete.scene);f.position.set(x,0,z);f.rotation.y=Math.atan2(x,z);f.scale.setScalar(.98);f.getObjectByName('Bat')?.removeFromParent();
      f.traverse(o=>{if(o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.name.includes('jersey')){o.material=o.material.clone();o.material.color.set('#d6ad4f');}});this.scene.add(f);
    }
    for(const z of [-10.06,10.06]) {const e=equipment.scene.clone();e.position.z=z;this.scene.add(e);}
    this.scene.traverse(o=>{if(o instanceof THREE.Mesh && !o.name.startsWith('stadium_batch')){o.castShadow=o.name!=='Field';o.receiveShadow=true;}});
    // Deterministic instanced crowd; no individual runtime character rigs.
    const geo=new THREE.SphereGeometry(.2,5,4),mat=new THREE.MeshStandardMaterial({roughness:1});
    const crowd=new THREE.InstancedMesh(geo,mat,1152);const dummy=new THREE.Object3D();let idx=0;
    for(let section=0;section<48;section++)for(let row=0;row<4;row++)for(let seat=0;seat<6;seat++){
      const a=section*Math.PI/24+(seat-2.5)*.018,r=53+row*2.7;dummy.position.set(Math.sin(a)*r,2.65+row*1.35,Math.cos(a)*r);dummy.scale.set(1,1.5,1);dummy.updateMatrix();crowd.setMatrixAt(idx,dummy.matrix);crowd.setColorAt(idx,new THREE.Color(['#d1a978','#e7e0cc','#214e88','#172435'][idx%4]));idx++;
    }this.scene.add(crowd);
  }
  setQuality(quality:string) {this.renderer.setPixelRatio(quality==='low'?1:Math.min(devicePixelRatio,1.5));this.renderer.shadowMap.enabled=quality!=='low';this.resize();}
  setHandedness(hand:string){if(this.batter)this.batter.scale.x=hand==='left'?-1:1;}
  private resize(){const {width,height}=this.host.getBoundingClientRect();if(!height)return;this.renderer.setSize(width,height);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();}
  draw(s:GameSnapshot,dt:number,lobby:boolean){
    this.elapsed+=dt;this.frame++;if(this.elapsed>=1){this.fps=Math.round(this.frame/this.elapsed);this.elapsed=0;this.frame=0;}
    this.ball.visible=s.phase!=='ready'&&s.phase!=='complete';
    this.ball.position.set(s.ball.x,s.ball.y,s.ball.z);
    if(s.phase==='flight') {for(let i=this.trail.length-1;i>0;i--)this.trail[i].position.copy(this.trail[i-1].position);this.trail[0].position.copy(this.previousBall);}
    this.previousBall.copy(this.ball.position);this.trail.forEach(x=>x.visible=s.phase==='flight');
    if(this.batter){
      const pose=sampleBattingPose(s.shot,s.swingProgress,'right');
      const torso=this.batter.getObjectByName('Torso');if(torso){torso.rotation.y=pose.torsoYaw;torso.position.y=.18-pose.hipDrop;}
      const bat=this.batter.getObjectByName('Bat');if(bat){bat.rotation.set(pose.batPitch,pose.batYaw,pose.batRoll);}
      const a=this.batter.getObjectByName('RightArm');if(a)a.rotation.x=s.swingProgress>0?-Math.sin(s.swingProgress*Math.PI)*1.6:-.25;
    }
    if(this.bowler){const p=sampleBowlingPose(s.phase==='bowling'?s.time:0,.72);const arm=this.bowler.getObjectByName('RightArm');if(arm)arm.rotation.x=p.armAngle;}
    if(lobby){this.camera.position.set(15,9,26);this.camera.lookAt(0,.4,-7);}else{this.camera.position.set(5.5,5.1,19);this.camera.lookAt(0,1,-5);}
    this.renderer.render(this.scene,this.camera);
  }
  dispose(){this.observer.disconnect();this.scene.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>m.dispose());}});this.renderer.dispose();this.renderer.domElement.remove();}
}
