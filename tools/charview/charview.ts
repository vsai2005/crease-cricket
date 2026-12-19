import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const q = new URLSearchParams(location.search);
const files = (q.get('f') ?? '/assets/batter.glb').split(',');
const animUrl = q.get('anim'), clipName = q.get('clip'), t = Number(q.get('t') ?? 0), cam = q.get('cam') ?? 'front';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#8fa3b8');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture;
scene.environmentIntensity = .5;
const sun = new THREE.DirectionalLight('#fff4e0', 2.6); sun.position.set(3, 6, 4); sun.castShadow = true;
sun.shadow.camera.left = sun.shadow.camera.bottom = -4; sun.shadow.camera.right = sun.shadow.camera.top = 4;
scene.add(sun, new THREE.HemisphereLight('#cfe3ff', '#4a6a2a', .8));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: '#5d8a3a', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const ktx = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, .05, 100);
const info: string[] = [];
const box = new THREE.Box3();
const heads: THREE.Vector3[] = [];

(async () => {
  // `anim`: a .glb with clips, or a .json of AnimationClip.toJSON clips (tools/retarget_ual.mjs).
  const extra = !animUrl ? [] : animUrl.endsWith('.json')
    ? ((await (await fetch(animUrl)).json()).clips as Parameters<typeof THREE.AnimationClip.parse>[0][]).map(c => THREE.AnimationClip.parse(c))
    : (await loader.loadAsync(animUrl)).animations;
  for (const [i, f] of files.entries()) {
    const g = await loader.loadAsync(f);
    const root = g.scene; root.position.x = (i - (files.length - 1) / 2) * 1.2; scene.add(root);
    let tris = 0; root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; const gi = m.geometry.index; tris += (gi ? gi.count : m.geometry.attributes.position.count) / 3; } });
    const clip = clipName ? [...g.animations, ...extra].find(a => a.name === clipName) : undefined;
    if (clip) { const mix = new THREE.AnimationMixer(root); mix.clipAction(clip).play(); mix.setTime(t); }
    root.updateMatrixWorld(true);
    root.traverse(o => { if ((o as THREE.Bone).isBone) { const p = o.getWorldPosition(new THREE.Vector3()); box.expandByPoint(p); if (/^head$/i.test(o.name)) heads.push(p); } });
    info.push(`${f.split('/').pop()}: ${Math.round(tris)} tris, ${g.animations.length} clips${clip ? ' @' + clip.name : ''}`);
  }
  if (box.isEmpty()) box.setFromObject(scene);
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const close = cam === 'close';
  const headY = heads.length ? heads.reduce((a, h) => a + h.y, 0) / heads.length + .08 : box.max.y - .12;
  const target = close ? new THREE.Vector3(c.x, headY, c.z) : c;
  const span = close ? Math.max(.5, files.length * 1.2 / camera.aspect) : Math.max(s.y * 1.15, s.x * 1.1 / camera.aspect, 1);
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dir = cam === 'side' ? new THREE.Vector3(1, .08, 0) : new THREE.Vector3(0, .08, 1);
  camera.position.copy(target).addScaledVector(dir.normalize(), dist); camera.lookAt(target);
  renderer.render(scene, camera);
  document.getElementById('l')!.textContent = info.join(' | ');
  (window as unknown as { __ready: boolean }).__ready = true;
})().catch(e => { document.getElementById('l')!.textContent = String(e); console.error(e); });
