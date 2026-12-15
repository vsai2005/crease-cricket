import * as T from 'three';
import { BALL_RADIUS } from '../../../../packages/cricket/config';

// Generate colour, microrelief and roughness together so highlights track the grain and stitches.
function finish(material:T.MeshStandardMaterial, leather:boolean) {
  const n=leather?512:1024, count=n*n;
  const color=new Uint8Array(count*4), normal=new Uint8Array(count*4), surface=new Uint8Array(count*4);
  const height=new Float32Array(count);
  let seed=39157;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x/n,v=y/n,i=y*n+x,k=4*i;
    seed=Math.imul(seed,1664525)+1013904223|0;
    const noise=seed/4294967296;
    if(leather){
      const lat=Math.abs(v-.5), row=lat*96;
      const stitch=row<3 && Math.abs(row%1-.5)<.22 && (u*64+row*.24)%1<.71;
      const panel=Math.abs(Math.sin(2*Math.PI*(u+(v>.5?.25:0))))<.013;
      const h=stitch?1:panel?-.28:noise*.09;
      const c=stitch?255:Math.round(227+noise*28-(panel?46:0));
      color[k]=c;color[k+1]=c;color[k+2]=c;
      surface[k+1]=stitch?178:(v>.5?65:144)+noise*36;
      height[i]=h;
    }else{
      const knot=Math.exp(-(((u-.95)*62)**2+((v-.27)*28)**2));
      const line=u*118+.12*Math.sin(7*v+u*50)+.8*knot;
      const grain=Math.pow(.5+.5*Math.sin(line*2*Math.PI),9);
      const shade=1-.13*grain-.28*knot+.045*noise+.02*Math.sin(line*1.6);
      color[k]=241*shade;color[k+1]=207*shade;color[k+2]=151*shade;
      surface[k+1]=120+grain*45+noise*20;
      height[i]=-.22*grain+.035*noise;
    }
    color[k+3]=surface[k+3]=normal[k+3]=255;
  }
  for(let i=0;i<count;i++){
    const dx=height[(i+count-1)%count]-height[(i+1)%count];
    const dy=height[(i+count-n)%count]-height[(i+n)%count];
    const s=127/Math.hypot(dx,dy,1);
    normal[4*i]=128+s*dx;normal[4*i+1]=128+s*dy;normal[4*i+2]=128+s;
  }
  const maps=[color,normal,surface].map(bytes=>{
    const map=new T.DataTexture(bytes,n,n);
    map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
    map.wrapS=T.RepeatWrapping;map.needsUpdate=true;return map;
  });
  maps[0].colorSpace=T.SRGBColorSpace;
  [material.map,material.normalMap,material.roughnessMap]=maps;
  material.roughness=1;
  return maps;
}

export function dressBat(root:T.Object3D){
  const maps:T.DataTexture[]=[];
  root.traverse(o=>{
    if(!(o instanceof T.Mesh))return;
    const m=o.material as T.MeshStandardMaterial;
    if(m.name==='Equipment_BatWillow'){
      m.color.set(0xffffff);maps.push(...finish(m,false));
      m.onBeforeCompile=s=>{
        s.vertexShader='varying float bladeY;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbladeY=position.y;');
        s.fragmentShader='varying float bladeY;\n'+s.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nif(bladeY < -.772) diffuseColor.rgb=vec3(.028,.038,.052);');
      };
    }
    if(m.name==='Equipment_BatGrip'){
      // Closely spaced rubber ribs with a flared butt. Preserve the grip origin and end points.
      const profile=[new T.Vector2(.0128,-.1)];
      for(let i=0;i<44;i++)profile.push(new T.Vector2(.0148,-.096+i*.0057),new T.Vector2(.0156,-.093+i*.0057));
      profile.push(new T.Vector2(.015,.155),new T.Vector2(.0185,.165),new T.Vector2(.017,.175),new T.Vector2(0,.185));
      o.geometry.dispose();o.geometry=new T.LatheGeometry(profile,16);
    }
  });
  return maps;
}

export function dressBall(ball:T.Mesh){
  const m=ball.material as T.MeshStandardMaterial;
  const maps=finish(m,true);
  ball.geometry.dispose();
  const g=new T.SphereGeometry(BALL_RADIUS,64,64), p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const v=g.attributes.uv.getY(i),ridge=Math.max(0,1-Math.abs(v-.5)*24);
    const scale=1+.011*ridge;
    p.setXYZ(i,p.getX(i)*scale,p.getY(i),p.getZ(i)*scale);
  }
  g.computeVertexNormals();ball.geometry=g;
  m.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      float thread=smoothstep(.955,.995,texture2D(map,vMapUv).r);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.89,.78,.58),thread);`);
  };
  return maps;
}
