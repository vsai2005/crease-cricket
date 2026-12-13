import { Suspense, useMemo } from 'react';
import { assetUrl } from './assetUrl';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF, Bounds, Center } from '@react-three/drei';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
const ALLOWED=new Set(['stadium','athlete','equipment','quaternius_base','batter','bowler','fielder']);
function Model({name}:{name:string}){const gltf=useGLTF(assetUrl(`/assets/${name}.glb`));const object=useMemo(()=>clone(gltf.scene),[gltf.scene]);return <Bounds fit clip observe margin={1.35}><Center><primitive object={object}/></Center></Bounds>;}
export function AssetViewer({name}:{name:string}){
 if(!ALLOWED.has(name))return <p>Unknown asset.</p>;
 return <div style={{height:'100svh',background:'#0b1426'}}><Canvas camera={{position:[5,4,7],fov:45}} dpr={[1,1.5]}><ambientLight intensity={1.6}/><directionalLight position={[5,8,3]} intensity={3}/><Suspense fallback={null}><Model name={name}/></Suspense><OrbitControls makeDefault/></Canvas><div style={{position:'absolute',bottom:20,left:20,fontFamily:'sans-serif',color:'#f4f7fa',fontSize:12}}>{name.replaceAll('_',' ')} · drag to orbit · scroll to zoom</div></div>;
}
