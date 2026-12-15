import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type XYZ=[number,number,number];
const ivory=0xf8f7ef, navy=0x142442, rubber=0x414858;

/** One vertex-coloured skin per player, sharing the clip skeleton. Coordinates are metres in the shared T pose. */
export function dressPlayer(root:T.Object3D,role:'batter'|'keeper'|'bowler'|'umpire'){
  let skin:T.SkinnedMesh|undefined;
  root.traverse(o=>{if(o instanceof T.SkinnedMesh && !skin)skin=o;});
  if(!skin)return;
  const skeleton=skin.skeleton, parts:T.BufferGeometry[]=[];
  function part(bone:string,center:XYZ,size:XYZ,color:number,box=false,angle=0){
    const index=skeleton.bones.findIndex(b=>b.name===bone);
    if(index<0)throw new Error('Missing kit bone '+bone);
    const g=box?new T.BoxGeometry():new T.SphereGeometry(.5,12,8);
    g.scale(...size).rotateZ(angle).translate(...center);
    const n=g.attributes.position.count,c=new T.Color(color);
    const colors=new Float32Array(n*3),indices=new Uint16Array(n*4),weights=new Float32Array(n*4);
    for(let i=0;i<n;i++){c.toArray(colors,i*3);indices[i*4]=index;weights[i*4]=1;}
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    g.setAttribute('skinIndex',new T.BufferAttribute(indices,4));
    g.setAttribute('skinWeight',new T.BufferAttribute(weights,4));
    parts.push(g);
  }
  // The keeper shares the fielder mesh. Tint exposed finger vertices only on this instance.
  if(role==='keeper' && Array.isArray(skin.material)){
    skin.material=skin.material.map(material=>{
      if(!material.name.endsWith('_Skin'))return material;
      const glove=material.clone();
      glove.onBeforeCompile=s=>{
        s.vertexShader='varying float gloveMask;\n'+s.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\ngloveMask=smoothstep(.69,.73,abs(position.x));');
        s.fragmentShader='varying float gloveMask;\n'+s.fragmentShader.replace('#include <map_fragment>',
          '#include <map_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.87,.87,.83),gloveMask);');
      };
      return glove;
    });
  }
  for(const dir of [-1,1]){
    const side=dir===1?'_l':'_r',hand='hand'+side,leg='calf'+side,x=.113*dir;
    if(role==='umpire'){
      if(dir===1){
        part(hand,[.792,1.41,-.035],[.071,.047,.053],navy);
        part(hand,[.792,1.394,-.012],[.028,.021,.016],0xb8b6af);
      }
      continue;
    }
    if(role==='bowler'){
      if(dir===1){
        part('lowerarm_l',[.665,1.449,-.047],[.093,.119,.123],navy);
        part('lowerarm_l',[.669,1.449,-.047],[.062,.121,.125],ivory);
      }
      part('foot'+side,[x,.029,-.008],[.117,.044,.296],navy);
      part('foot'+side,[x,.047,-.084],[.113,.076,.132],ivory);
    }else{
      const keeper=role==='keeper';
      part(hand,[dir*.708,1.449,-.047],[.09,.115,.13],navy);
      part(hand,[dir*.721,1.449,-.047],[.08,.12,.134],ivory);
      if(keeper){
        part(hand,[dir*.791,1.445,-.044],[.192,.102,.179],ivory);
        part(hand,[dir*.806,1.401,.013],[.114,.026,.093],navy);
        part(hand,[dir*.791,1.394,.026],[.123,.064,.058],ivory,false,-dir*.56);
        for(let j=0;j<4;j++){
          const z=-.102+j*.038;
          part(hand,[dir*(.851+.016*Math.sin(j)),1.444,z],[.147,.088,.048],ivory);
          part(hand,[dir*.85,1.474,z],[.098,.018,.032],navy);
        }
        for(let j=-2;j<=2;j++)part(leg,[x+j*.027,.318,.042-.006*j*j],[.037,.384,.065],ivory);
        part(leg,[x,.463,.034],[.149,.073,.097],ivory);
      }else{
        for(const y of [.206,.365,.489]){
          part(leg,[x+dir*.074,y,-.035],[.012,.034,.048],rubber,true);
          part(leg,[x+dir*.081,y,-.035],[.004,.019,.031],ivory,true);
        }
        part(leg,[x,.125,.041],[.15,.067,.104],ivory);
        part('Head',[dir*.09,1.605,-.064],[.051,.128,.064],navy);
        part('Head',[dir*.066,1.591,.052],[.016,.138,.018],rubber,false,-dir*.46);
      }
    }
    for(const z of [-.105,-.06,.058,.11])for(const dx of [-.028,.028])
      part('foot'+side,[x+dx,.008,z],[.014,.016,.014],rubber);
  }

  const gear=new T.SkinnedMesh(mergeGeometries(parts)!,new T.MeshStandardMaterial({vertexColors:true,roughness:.62}));
  gear.name='MatchKit';gear.frustumCulled=false;gear.receiveShadow=true;
  gear.bind(skeleton,skin.bindMatrix);skin.parent!.add(gear);
  parts.forEach(g=>g.dispose());
}
