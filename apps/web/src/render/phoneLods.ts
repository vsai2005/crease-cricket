import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bySector, Ring, sectorOf } from './ring';
import { MEMBRANE_GLSL, membraneGlow, ROOM_POWER, ROOMS_GLSL, SCREEN_GLSL } from './standDetail';

// The packed meshes have disjoint vertices per material. Bake each group's tint
// into a separate colour stream while retaining the shared skin and bind pose.
export function phonePlayer(source: THREE.BufferGeometry, materials: THREE.Material[]) {
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position','normal','skinIndex','skinWeight']) geometry.setAttribute(key, source.attributes[key]);
  geometry.setIndex(source.index);
  const colors = new THREE.Uint8BufferAttribute(new Uint8Array(source.attributes.position.count*3),3,true);
  geometry.setAttribute('color',colors);
  const paint = source.attributes.color; // full-detail players: hat and glove colours, contact shade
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
      // The colour stream is 8-bit: kit colours above 1 (the textured whites are lifted to 1.06-1.16 on other tiers)
      // wrapped round (1.16 * 255 = 296 -> 40), and every white shirt and trouser drew dark grey on the phone path.
      tint.r=Math.min(1,tint.r);tint.g=Math.min(1,tint.g);tint.b=Math.min(1,tint.b);
      for (let j=g.start;j<g.start+g.count;j++) {
        const v = source.index!.getX(j);
        if (paint) colors.setXYZ(v,tint.r*paint.getX(v),tint.g*paint.getY(v),tint.b*paint.getZ(v));
        else colors.setXYZ(v,tint.r,tint.g,tint.b);
      }
      colors.needsUpdate=true;
    }
  }
  return {geometry,refresh};
}

/** Mid tones for textured (white base colour) or too-bright shell materials on the phone shell. */
const PHONE_TINT:Record<string,string>={Stadium_Concrete:'#5f646d',Stadium_RoofCanopy:'#aeb5bd',Stadium_Soffit:'#5a5f66',Stadium_BoundaryRope:'#e8e8e4',Stadium_AdBoardLED:'#2b3550'};

/** Phone crowd painted in the shell's shader (plan part 7.3, Low): one cell per seat takes a muted shirt colour from a
 * hash of its position, over a darker seat back, with rows shaded light to dark. Seats smaller than a few pixels fade
 * to the crowd's average tone, so the far stands never alias into a mosaic of coloured blocks. No texture, no extra
 * draw call. */
function paintCrowd(shader:{vertexShader:string;fragmentShader:string}){
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute float crowd;\nvarying float vCrowd;\nvarying vec3 vShell;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvCrowd = crowd;\nvShell = (modelMatrix * vec4(transformed, 1.)).xyz;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>',`#include <common>
varying float vCrowd;
varying vec3 vShell;
float crowdHash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } // no sin
float crowdNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(crowdHash(i), crowdHash(i + vec2(1, 0)), u.x), mix(crowdHash(i + vec2(0, 1)), crowdHash(i + vec2(1, 1)), u.x), u.y);
}`)
    .replace('#include <color_fragment>',`#include <color_fragment>
      if (vCrowd > .5) {
        // One cell per seat (0.48 m wide, 0.8 m rows). The upper ~60 % of a cell is the person, the rest the seat back.
        vec3 q = vShell * vec3(2.1, 1.25, 2.1);
        vec3 cell = floor(q);
        float h = crowdHash(cell.xy + cell.z * 7.31);
        float v = fract(h * 13.7);
        vec3 shirt = h < .3 ? vec3(.10, .13, .22) : h < .5 ? vec3(.42, .42, .40) : h < .62 ? vec3(.45, .17, .07)
          : h < .74 ? vec3(.40, .33, .11) : h < .86 ? vec3(.20, .24, .30) : vec3(.30, .18, .14);
        shirt = mix(vec3(dot(shirt, vec3(.3, .55, .15))), shirt, .5) * (.8 + .25 * v); // darker, less saturated than the field
        float row = fract(q.y);
        vec3 seat = vec3(.13, .15, .2);
        vec3 person = mix(seat, shirt, smoothstep(.3, .45, row)); // seat back below, person above
        // Anti-aliasing: where a seat covers under ~4 pixels the pattern would alias into blocks, so it fades to the
        // crowd's average tone (a fine, even texture at the far stands).
        float footprint = max(length(fwidth(q.xz)), fwidth(q.y));
        // The far tone is not flat: soft patches of a few seats (warmer / cooler, lighter / darker), as a packed crowd reads.
        vec2 along = vec2(q.x + q.z, q.y);
        float n1 = crowdNoise(along * .3), n2 = fract(n1 * 7.3); // one noise lookup: hue patches, and a brightness ripple
        vec3 average = mix(vec3(.17, .19, .26), vec3(.31, .22, .17), n1) * (.85 + .3 * n2);
        person = mix(person, average, smoothstep(.22, .5, footprint));
        float shade = mix(.78, 1., smoothstep(0., .9, row)); // rows: lighter at the top, darker toward the step below
        shade = mix(shade, .89, smoothstep(.22, .5, fwidth(q.y)));
        diffuseColor.rgb = mix(diffuseColor.rgb * .8, person * shade, .92);
      }`);
}

/** How the shell is lit when the crowd is made of pictures: by the stadium's own baked light (red: open sky, green: sun),
 * the sun's angle on each face, and the boundary boards from their texture. All in one call and one texture look-up. */
function bakedLight(shader:{uniforms:Record<string,{value:unknown}>;vertexShader:string;fragmentShader:string},uniforms:Record<string,{value:unknown}>){
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute vec4 shell;\nattribute vec2 shellUv, shellLit;\nvarying vec4 vTone;\nvarying vec2 vShellUv, vLit;\nvarying vec3 vStand;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvTone = vec4(shell.rgb * shell.rgb, shell.a * 255.); vShellUv = shellUv; vLit = shellLit; vStand = transformed;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform sampler2D shellLight, shellBoards;\nuniform vec3 shellSun, shellSky, shellScreen, roofGlow; uniform float roomPower;\nvarying vec4 vTone;\nvarying vec2 vShellUv, vLit;\nvarying vec3 vStand;\n'+MEMBRANE_GLSL+SCREEN_GLSL+ROOMS_GLSL)
    .replace('#include <color_fragment>',`
      vec2 sx = dFdx(vShellUv), sy = dFdy(vShellUv);
      if (vTone.a > 5.5) diffuseColor.rgb = vec3(1.7, 1.75, 1.85);
      else if (vTone.a > 4.5) diffuseColor.rgb = rooms(vStand, roomPower);
      else if (vTone.a > 3.5) diffuseColor.rgb = cameraPosition.y < vStand.y ? membrane(vStand, roofGlow) : vTone.rgb * (shellSun * vLit.x + shellSky);
      else if (vTone.a > 2.5) diffuseColor.rgb = screenBoard(vStand.xy, shellScreen) + .035 * shellSky;
      else if (vTone.a > 1.5) diffuseColor.rgb = textureGrad(shellBoards, vShellUv, sx, sy).rgb * .82;
      else {
        vec2 baked = vTone.a > .5 ? textureGrad(shellLight, vShellUv, sx, sy).rg : vec2(1.);
        diffuseColor.rgb = vTone.rgb * (shellSun * vLit.x * mix(1., baked.g, .8) + shellSky * vLit.y * mix(1., baked.r, .8)) + .035 * shellSky;
        #ifdef NIGHT_ROOF
          diffuseColor.rgb += vTone.rgb * roofGlow * .6 * smoothstep(17., 31., vStand.y) * step(vStand.y, 34.);
        #endif
        // and the 4 % that any surface mirrors: see onePiece.ts
      }`);
}

export interface ShellLight { toSun:THREE.Vector3; sun:number; sky:number; night:boolean }

/** Single seats that arrived after the stadium (a phone set to better graphics). */
export const SEAT_BATCH = 'stadium_batch_seats';

// Keep the marked pitch and turf textured. Bake the remaining distant shell
// into one opaque mesh, omitting individual seat plastics and thin steelwork.
export function phoneGround(scene: THREE.Scene, light?: ShellLight) {
  const batches = scene.children.filter((o):o is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial> =>
    o instanceof THREE.Mesh && o.name.startsWith('stadium_batch') &&
    !/Grass|Pitch|Apron/.test(o.material.name));
  const kept=batches.filter(m=>!/Seat|SteelDark|GlassBalustrade/.test(m.material.name));
  const lightMap=kept.find(m=>m.material.aoMap)?.material.aoMap??null, boards=kept.find(m=>m.material.name==='Stadium_AdBoardLED')?.material.map??null;
  const real=!!(light&&lightMap&&boards);
  const size=kept.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
  const positions=new THREE.BufferAttribute(new Float32Array(size*3),3);
  const colors=new THREE.BufferAttribute(new Uint8Array(size*3),3,true);
  const crowd=new THREE.BufferAttribute(new Uint8Array(size),1,true);
  const shell=new THREE.BufferAttribute(new Uint8Array(real?size*4:0),4,true);
  const shellUv=new THREE.BufferAttribute(new Float32Array(real?size*2:0),2);
  const shellLit=new THREE.BufferAttribute(new Uint8Array(real?size*2:0),2,true);
  const toSun=light?.toSun.clone().normalize();
  const indices:number[]=[];
  let offset=0;
  for(const {geometry:g,material:m} of kept){
    const {position,normal,color}=g.attributes;
    // Graphics V2 (plan part 2.4 / 7.3): textured materials have a white base colour, which baked the concrete stands
    // into near-white slabs behind the bowler. Use their real mid tones; stands are the darkest, least saturated layer.
    const tint=(PHONE_TINT[m.name]?new THREE.Color(PHONE_TINT[m.name]):m.color.clone()).add(m.emissive);
    // The colours are 8-bit: a sum above 1 wrapped round and drew the off-white sightscreen olive.
    tint.setRGB(Math.min(1,tint.r),Math.min(1,tint.g),Math.min(1,tint.b));
    const stands=m.name==='Stadium_Concrete'||m.name==='Stadium_StandsNavy';
    // The full-colour shell: the material's own colour (concrete a cool mid grey under its texture).
    const own=(m.name==='Stadium_Concrete'?new THREE.Color('#8b8e93'):m.name==='Stadium_BoundaryRope'?new THREE.Color('#ececea'):m.color.clone());
    const roof=/RoofCanopy|Soffit/.test(m.name),board=m.name==='Stadium_AdBoardLED',map=board?g.attributes.uv:m.aoMap?(m.aoMap.channel===1?g.attributes.uv1:g.attributes.uv):undefined;
    for(let i=0;i<position.count;i++){
      const v=offset+i;
      const nx=normal?.getX(i)??0,ny=normal?.getY(i)??1,nz=normal?.getZ(i)??0;
      // The boards' printed face lies 5 mm in front of its panel; at 70 m the two flickered through each other.
      const lift=board?.04:0;
      positions.setXYZ(v,position.getX(i)+nx*lift,position.getY(i)+ny*lift,position.getZ(i)+nz*lift);
      let k=(.68+.32*Math.max(0,ny))*(color?.getX(i)??1);
      if(m.name==='Stadium_RoofCanopy'&&ny<-.3)k*=.38; // dark underside
      colors.setXYZ(v,tint.r*k,tint.g*k,tint.b*k);
      // Seated crowd on the stepped tiers (up-facing concrete in the bowl, above the boundary wall).
      crowd.setX(v,stands&&ny>-.3&&position.getY(i)>2.5?1:0); // risers too: the batting camera sees the tiers face-on
      if(!real)continue;
      const shade=color?.getX(i)??1,put=(c:number)=>Math.round(255*Math.sqrt(Math.min(1,Math.max(0,c*shade))));
      shell.array[v*4]=put(own.r);shell.array[v*4+1]=put(own.g);shell.array[v*4+2]=put(own.b);
      shell.array[v*4+3]=m.name==='Stadium_FloodlightLamp'&&light!.night?6:m.name==='Stadium_BackWall'||(/PavilionGlass|Vomitory/.test(m.name)&&light!.night)?5:roof?4:m.name==='Stadium_SightScreen'?3:board?2:map?1:0;
      if(map)shellUv.setXY(v,map.getX(i),map.getY(i));
      shellLit.array[v*2]=Math.round(255*Math.max(0,nx*toSun!.x+ny*toSun!.y+nz*toSun!.z));
      shellLit.array[v*2+1]=Math.round(255*(.62+.38*ny));
    }
    for(let i=0;i<(g.index?.count??position.count);i++)indices.push(offset+(g.index?.getX(i)??i));
    offset+=position.count;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',positions);
  g.setAttribute('color',colors);
  g.setAttribute('crowd',crowd);
  if(real){g.setAttribute('shell',shell);g.setAttribute('shellUv',shellUv);g.setAttribute('shellLit',shellLit);}
  // Round the ring, twice over: whichever arc the camera sees is one run of triangles (render/ring.ts).
  const ring=new Ring(),corner=new THREE.Vector3();
  const middle=(t:number,axis:number)=>positions.array[indices[t*3]*3+axis]+positions.array[indices[t*3+1]*3+axis]+positions.array[indices[t*3+2]*3+axis];
  const {order,starts}=bySector(indices.length/3,t=>{
    const sector=sectorOf(middle(t,0),middle(t,2));
    for(let c=0;c<3;c++)ring.boxes[sector].expandByPoint(corner.fromArray(positions.array,indices[t*3+c]*3));
    return sector;
  });
  const round=new Uint32Array(indices.length*2);
  order.forEach((t,k)=>{for(let c=0;c<3;c++)round[k*3+c]=indices[t*3+c];});
  round.copyWithin(indices.length,0,indices.length);
  g.setIndex(new THREE.BufferAttribute(size>65535?round:Uint16Array.from(round),1));
  g.setDrawRange(0,indices.length);
  const painted=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  painted.onBeforeCompile=paintCrowd;
  painted.customProgramCacheKey=()=>'phone-shell-crowd';
  let lit:THREE.MeshBasicMaterial|undefined;
  const screen=(batches.find(m=>m.material.name==='Stadium_SightScreen')?.material.color??new THREE.Color('#e9e7df')).clone();
  if(real){
    lit=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,name:'PhoneShell'});
    const sun=new THREE.Color(light!.night?'#dce7ff':'#fff0d6').multiplyScalar(light!.sun),sky=new THREE.Color(light!.night?'#8fa4cc':'#d3dbe6').multiplyScalar(light!.sky);
    const uniforms={shellLight:{value:lightMap},shellBoards:{value:boards},shellSun:{value:sun},shellSky:{value:sky},shellScreen:{value:screen},roofGlow:{value:membraneGlow(light!.night)},roomPower:{value:ROOM_POWER[light!.night?'night':'day']}};
    if(light!.night)lit.defines={NIGHT_ROOF:''};
    lit.onBeforeCompile=shader=>bakedLight(shader,uniforms);
    lit.customProgramCacheKey=()=>'phone-shell-lit'+light!.night;
  }
  const mesh=new THREE.Mesh<THREE.BufferGeometry,THREE.Material>(g,painted);
  mesh.name='PhoneShell';
  mesh.matrixAutoUpdate=false;
  mesh.visible=false;
  scene.add(mesh);
  /** `people`: pictures of spectators stand on the seats, so the stand itself needs no painted ones. */
  return {
    show(enabled:boolean,people=false){
      mesh.material=people&&lit?lit:painted;
      if(mesh.visible===enabled)return;
      mesh.visible=enabled;
      for(const batch of batches)batch.visible=!enabled;
      for(const o of scene.children)if(o.name===SEAT_BATCH)o.visible=!enabled;
    },
    /** Only the arc in view is drawn. */
    look(view:THREE.Frustum){const {from,count}=ring.look(view).run(starts);g.setDrawRange(from*3,count*3);},
    /** The sightscreens change colour with the ball. */
    screens(colour:THREE.Color){screen.copy(colour);},
  };
}

/** The faint light that turf throws back: everywhere, more at a low angle, more again looking towards the sun. Fitted to the
 * full material without tone curve or fog, over eight views and 7,500 patches of grass; it is within .005 by day, .013 at night. */
const TURF_SHEEN={
  day:['.0254,.0215,.0275','.0284,.0298,.0446','.0503,.0443,.0440','.0497,.0412,.0344'],
  night:['.0174,.0155,.0233','.0336,.0346,.0434','.0370,.0367,.0446','.0113,.0111,.0121'],
};
/** Turf for the Performance setting: the same colour, blades and light of the sun and sky, with a formula in place of the
 * reflections that the full material works out for every pixel of half the screen. */
export function phoneTurf(scene:THREE.Scene,light?:Pick<ShellLight,'toSun'|'night'>){
  const turf=scene.children.find((o):o is THREE.Mesh<THREE.BufferGeometry,THREE.Material>=>o instanceof THREE.Mesh&&(o.material as THREE.Material).name==='Stadium_Grass');
  const own=turf?.material;
  if(!light||!turf||!(own instanceof THREE.MeshStandardMaterial)||!own.customProgramCacheKey().startsWith('mowing-base'))return;
  const matte=new THREE.MeshLambertMaterial({name:'PhoneTurf',side:own.side,color:own.color,map:own.map,normalMap:own.normalMap,vertexColors:own.vertexColors});
  matte.normalScale.copy(own.normalScale);
  const [flat,low,sunward,glare]=TURF_SHEEN[light.night?'night':'day'].map(c=>`vec3(${c})`),heading={value:new THREE.Vector2(light.toSun.x,light.toSun.z).normalize()};
  matte.onBeforeCompile=(shader,renderer)=>{
    own.onBeforeCompile(shader as never,renderer);
    shader.uniforms.sunHeading=heading;
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform vec2 sunHeading;')
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        vec3 sheenView = normalize(cameraPosition - turfWorld);
        float sheenLow = 1. - sheenView.y, sheenSun = -dot(sheenView.xz, sunHeading) / max(length(sheenView.xz), .001);
        sheenLow *= sheenLow; sheenLow *= sheenLow;
        vec3 sheen = ${flat} + sheenLow * (${low} + sheenSun * (${sunward} + sheenSun * ${glare}));
        #ifdef ROOF_SHADE
          sheen *= mix(.35, 1., roofLit);
        #endif
        reflectedLight.indirectDiffuse += sheen;`);
  };
  matte.customProgramCacheKey=()=>'phone-'+own.customProgramCacheKey()+(light.night?'-night':'');
  return {show(on:boolean){turf.material=on?matte:own;},dispose(){turf.material=own;matte.dispose();}};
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
        // They stand still until a ball or a hand hits them: only then is there anything to send.
        let moved=false;
        for(let i=0;i<parts.length;i++){
          const e=parts[i].matrixWorld.elements,to=batch.instanceMatrix.array;
          for(let k=0;k<16;k++)if(to[i*16+k]!==Math.fround(e[k])){to[i*16+k]=e[k];moved=true;}
        }
        if(moved)batch.instanceMatrix.needsUpdate=true;
      }
    },
    dispose(){for(const set of sets)set?.batch.dispose();}
  };
}

/**
 * A bat in one draw instead of four: blade, label, grip and cane as one shape. The blade keeps its own pictures; the
 * grip and the cane are plain colours, carried on the corners (`batPaint`, where the last number says which it is).
 */
export function phoneBats(scene: THREE.Scene, lighter: (g:THREE.BufferGeometry)=>THREE.BufferGeometry) {
  const bats:THREE.Object3D[]=[];
  scene.traverse(o=>{if(o.name==='Bat'&&!(o instanceof THREE.Mesh))bats.push(o);});
  const parts=(bats[0]?.children??[]).filter((o):o is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>=>o instanceof THREE.Mesh);
  const willow=parts.find(m=>m.material.name==='Equipment_BatWillow')?.material;
  if(!willow)return;
  const shapes=parts.map(({geometry,material,matrix})=>{
    const full=material.name==='Equipment_BatGrip'?lighter(geometry):geometry,g=new THREE.BufferGeometry();
    for(const name of ['position','normal','uv'])g.setAttribute(name,full.attributes[name]);
    g.setIndex(full.index);
    const flat=g.toNonIndexed().applyMatrix4(matrix),n=flat.attributes.position.count,paint=new Float32Array(n*4),wood=material===willow?1:0,c=material.color;
    for(let i=0;i<n;i++)paint.set([c.r,c.g,c.b,wood],i*4);
    flat.setAttribute('batPaint',new THREE.BufferAttribute(paint,4));
    return flat;
  });
  const geometry=mergeGeometries(shapes)!,material=willow.clone();
  shapes.forEach(g=>g.dispose());
  material.name='PhoneBat';
  material.onBeforeCompile=(shader,renderer)=>{
    willow.onBeforeCompile(shader,renderer); // the maker's label and the worn edges (batFinish.ts)
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 batPaint;\nvarying vec4 vBatPaint;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBatPaint = batPaint;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec4 vBatPaint;')
      .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb = mix(vBatPaint.rgb, diffuseColor.rgb, vBatPaint.a);');
  };
  material.customProgramCacheKey=()=>'phone-bat';
  const whole=bats.map(bat=>{
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name='PhoneBat';mesh.visible=false;
    bat.add(mesh);
    return {mesh,parts:bat.children.filter(o=>o!==mesh)};
  });
  return {
    show(on:boolean){for(const {mesh,parts} of whole){mesh.visible=on;for(const p of parts)p.visible=!on;}},
    dispose(){for(const {mesh} of whole)mesh.removeFromParent();geometry.dispose();material.dispose();}
  };
}
