// On the Colab VM. Keep the original glTF graph, bind matrices and animation accessors.
// Blender contributes only the newly authored or refitted mesh primitives.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {NodeIO, PropertyType} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {prune} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [mode, src, out] = process.argv.slice(2);
const doc = await io.read(src), root = doc.getRoot();
const joints = root.listSkins()[0].listJoints().map(n => n.getName());
if (mode === 'decode') {
  for (const ext of root.listExtensionsUsed()) {
    if (['EXT_meshopt_compression','KHR_texture_basisu'].includes(ext.extensionName)) ext.dispose();
  }
  const tag = out.replace(/\W/g,'');
  for (const [i,t] of root.listTextures().entries()) {
    if (t.getMimeType() !== 'image/ktx2') continue;
    const base = '/content/'+tag+'-' + i;
    fs.writeFileSync(base + '.ktx2', t.getImage());
    execFileSync('ktx',['extract','--transcode','rgba8',base+'.ktx2',base+'.png'],{stdio:'inherit'});
    t.setImage(fs.readFileSync(base + '.png')).setMimeType('image/png');
  }
  if (out === 'decoded.glb') fs.writeFileSync('joints.json',JSON.stringify(joints));
  // The job crops the face out of the body maps.
  if (out === 'head.glb') for (const [slot,t] of Object.entries({colour:'getBaseColorTexture',normal:'getNormalTexture',rough:'getMetallicRoughnessTexture'}))
    fs.writeFileSync('skin-'+slot+'.png',root.listMaterials().find(m=>m.getName()==='Batter_Skin')[t]().getImage());
  await io.write(out,doc);
} else if (mode === 'assemble') {
  const made = JSON.parse(fs.readFileSync('authored.json','utf8'));
  const mats = new Map(root.listMaterials().map(m=>[m.getName(),m]));
  const nodes = new Map(root.listNodes().map(n=>[n.getName(),n]));
  const buf = root.listBuffers()[0];
  const attr = (type,data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buf);
  for (const [nodeName, primitives] of Object.entries(made)) {
    const node = nodes.get(nodeName);
    if (!node || !node.getSkin()) throw Error('Missing original skin on ' + nodeName);
    const mesh = node.getMesh();
    for (const p of mesh.listPrimitives()) mesh.removePrimitive(p);
    for (const p of primitives) {
      let mat = mats.get(p.material);
      if (!mat) {
        mat = doc.createMaterial(p.material).setBaseColorFactor(p.color).setRoughnessFactor(.72)
          .setMetallicFactor(0).setDoubleSided(true);
        if (p.material === 'Batter_Hair') mat.setExtras({crease:'solid-hair'});
        mats.set(p.material, mat);
      }
      const prim=doc.createPrimitive().setMaterial(mat)
        .setIndices(attr('SCALAR', new Uint16Array(p.indices)))
        .setAttribute('POSITION', attr('VEC3',new Float32Array(p.pos)))
        .setAttribute('NORMAL', attr('VEC3',new Float32Array(p.normal)))
        .setAttribute('TEXCOORD_0',attr('VEC2',new Float32Array(p.uv)))
        .setAttribute('JOINTS_0',attr('VEC4',new Uint8Array(p.joints)))
        .setAttribute('WEIGHTS_0',attr('VEC4',new Float32Array(p.weights)));
      if (p.pos.length/3>65535) throw Error('Vertex budget');
      mesh.addPrimitive(prim);
    }
  }
  const image = name => doc.createTexture(name).setImage(fs.readFileSync(name+'.ktx2')).setMimeType('image/ktx2');
  const fabric=image('kit-colour'), normal=image('kit-normal'), orm=image('kit-orm');
  // The factor warms the cloth to the fielders' cream under the stadium's blue sky light.
  for (const name of ['Batter_KitWhite','Batter_Trousers']) mats.get(name)
    .setBaseColorFactor([1,.97,.9,1]).setBaseColorTexture(fabric).setNormalTexture(normal)
    .setNormalScale(1.25).setOcclusionTexture(orm).setOcclusionStrength(1).setMetallicRoughnessTexture(orm).setRoughnessFactor(1);
  // Runtime flags (stadium.ts): the folds and ribs are modelled, so the procedural ones stay off.
  for (const name of ['Batter_KitWhite','Batter_Trousers','Batter_Pads']) mats.get(name).setExtras({crease:'modelled'});
  // Face materials come from the MakeHuman batter; hair from the bowler. Their KTX2 payloads are copied unchanged.
  const borrow = async (file, from, to) => {
    const source = (await io.read(file)).getRoot().listMaterials().find(m=>m.getName()===from);
    const m = mats.get(to);
    m.setAlphaMode(source.getAlphaMode()).setAlphaCutoff(source.getAlphaCutoff()).setDoubleSided(source.getDoubleSided())
      .setBaseColorFactor(source.getBaseColorFactor()).setRoughnessFactor(source.getRoughnessFactor()).setMetallicFactor(0)
      .setExtras(source.getExtras()).setNormalTexture(null).setMetallicRoughnessTexture(null);
    const t = source.getBaseColorTexture();
    m.setBaseColorTexture(t ? doc.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType()) : null);
  };
  for (const name of ['Batter.eyebrow001','Batter.eyelashes01','Batter.high-poly']) await borrow('/content/game/sources/head.glb',name,name);
  await borrow('/content/game/sources/hair.glb','Bowler_Hair','Batter_Hair');
  mats.get('Batter_Skin').setBaseColorFactor([.69,.478,.375,1]).setBaseColorTexture(image('skin-colour')).setNormalTexture(image('skin-normal'))
    .setNormalScale(1).setMetallicRoughnessTexture(image('skin-rough')).setRoughnessFactor(1).setMetallicFactor(0).setExtras({});
  await doc.transform(prune({propertyTypes:[PropertyType.ACCESSOR,PropertyType.TEXTURE,PropertyType.MATERIAL],keepLeaves:true}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  // No quantize() transform. Meshopt compresses the original float positions.
  await io.write(out,doc);
  const result = (await io.read(out)).getRoot();
  const triangles=result.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+p.getIndices().getCount()/3,0);
  console.log('export',triangles,'triangles',result.listMaterials().length,'materials',fs.statSync(out).size,'bytes');
  if (JSON.stringify(result.listSkins()[0].listJoints().map(j=>j.getName()))!==JSON.stringify(joints)) throw Error('Joint order changed');
} else throw Error('unknown mode');
