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
  await io.write(out,doc);
} else if (mode === 'clips') {
  // Replace every clip of `src` with those of clips.glb (tools/cricket/anim_bat.py on the same rig).
  const from = (await io.read('clips.glb')).getRoot().listAnimations();
  const nodes = new Map(root.listNodes().map(n=>[n.getName(),n])), buf = root.listBuffers()[0];
  const before = root.listAnimations().map(a=>a.getName()).sort().join();
  for (const a of root.listAnimations()) { for (const s of a.listSamplers()) s.dispose(); for (const c of a.listChannels()) c.dispose(); a.dispose(); }
  for (const clip of from) {
    const made = doc.createAnimation(clip.getName()), shared = new Map();
    for (const c of clip.listChannels()) {
      const s = c.getSampler(), node = nodes.get(c.getTargetNode().getName());
      if (!node) throw Error('No joint '+c.getTargetNode().getName());
      const times = s.getInput().getArray(), values = s.getOutput().getArray(), n = values.length/times.length;
      const still = values.every((v,i)=>Math.abs(v-values[i%n])<1e-6);       // one pose for the whole clip: keep its ends
      if (still && c.getTargetPath() === 'scale') continue;
      const t = still ? new Float32Array([times[0],times.at(-1)]) : new Float32Array(times);
      const v = still ? new Float32Array([...values.slice(0,n),...values.slice(0,n)]) : new Float32Array(values);
      const key = t.join();
      if (!shared.has(key)) shared.set(key,doc.createAccessor().setType('SCALAR').setArray(t).setBuffer(buf));
      const sampler = doc.createAnimationSampler().setInterpolation(s.getInterpolation()).setInput(shared.get(key))
        .setOutput(doc.createAccessor().setType(n===4?'VEC4':'VEC3').setArray(v).setBuffer(buf));
      made.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(c.getTargetPath()).setSampler(sampler));
    }
  }
  const after = root.listAnimations().map(a=>a.getName()).sort().join();
  if (after !== before) throw Error('Clips changed: '+before+' -> '+after);
  await doc.transform(prune({propertyTypes:[PropertyType.ACCESSOR],keepLeaves:true}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await io.write(out,doc);
  console.log('clips',after,fs.statSync(out).size,'bytes');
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
        mat = doc.createMaterial(p.material).setRoughnessFactor(.86)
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
      // Linear vertex colours carry the gear's paint and its baked contact shade.
      if (p.tint.length) prim.setAttribute('COLOR_0',attr('VEC3',new Uint8Array(p.tint)).setNormalized(true));
      if (p.pos.length/3>65535) throw Error('Vertex budget');
      mesh.addPrimitive(prim);
    }
    // Runtime flag (render/gloves.ts): authored at its final size, so the bind-pose fitting leaves it alone.
    if (nodeName==='BatterGloveRolls') mesh.setExtras({crease:'modelled'});
  }
  const image = name => doc.createTexture(name).setImage(fs.readFileSync(name+'.ktx2')).setMimeType('image/ktx2');
  const fabric=image('kit-colour'), normal=image('kit-normal'), orm=image('kit-orm');
  // The factor warms the cloth to the fielders' cream under the stadium's blue sky light.
  for (const name of ['Batter_KitWhite','Batter_Trousers']) mats.get(name)
    .setBaseColorFactor([1,.97,.9,1]).setBaseColorTexture(fabric).setNormalTexture(normal)
    .setNormalScale(1.25).setOcclusionTexture(orm).setOcclusionStrength(1).setMetallicRoughnessTexture(orm).setRoughnessFactor(1);
  // Runtime flags (stadium.ts): the folds and ribs are modelled, so the procedural ones stay off.
  for (const name of ['Batter_KitWhite','Batter_Trousers','Batter_Pads','Batter_Gloves','Batter_PadStraps','Batter_Collar','Batter_Helmet']) mats.get(name).setExtras({crease:'modelled'});
  for (const name of ['Batter_Pads','Batter_Gloves','Batter_PadStraps','Batter_Helmet']) mats.get(name).setBaseColorFactor([1,1,1,1]).setBaseColorTexture(null)
    .setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setMetallicFactor(0);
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
  mats.get('Batter_Skin').setBaseColorFactor([.62,.53,.49,1]).setBaseColorTexture(image('skin-colour')).setNormalTexture(image('skin-normal'))
    .setNormalScale(1).setMetallicRoughnessTexture(null).setRoughnessFactor(.55).setMetallicFactor(0).setExtras({stubble:.62});
  await doc.transform(prune({propertyTypes:[PropertyType.ACCESSOR,PropertyType.TEXTURE,PropertyType.MATERIAL],keepLeaves:true}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  // No quantize() transform. Meshopt compresses the original float positions.
  await io.write(out,doc);
  const result = (await io.read(out)).getRoot();
  const triangles=result.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+p.getIndices().getCount()/3,0);
  console.log('export',triangles,'triangles',result.listMaterials().length,'materials',fs.statSync(out).size,'bytes');
  if (JSON.stringify(result.listSkins()[0].listJoints().map(j=>j.getName()))!==JSON.stringify(joints)) throw Error('Joint order changed');
} else if (mode === 'squad') {
  // Only meshes and their maps on the shared rig: the game takes clips, cloth, shoes and eye maps from the other players.
  const made = JSON.parse(fs.readFileSync('squad.json','utf8')), buf = root.listBuffers()[0];
  for (const a of root.listAnimations()) { for (const s of a.listSamplers()) s.dispose(); for (const c of a.listChannels()) c.dispose(); a.dispose(); }
  const skin = root.listSkins()[0], old = root.listNodes().filter(n=>n.getMesh());
  const parent = old[0].getParentNode();
  for (const n of old) { n.getMesh().dispose(); n.dispose(); }
  for (const m of root.listMaterials()) m.dispose();
  for (const t of root.listTextures()) t.dispose();
  const attr = (type,data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buf);
  const image = name => doc.createTexture(name).setImage(fs.readFileSync(name+'.ktx2')).setMimeType('image/ktx2');
  const mats = new Map();
  const material = name => {
    if (!mats.has(name)) mats.set(name, doc.createMaterial(name).setRoughnessFactor(.86).setMetallicFactor(0).setDoubleSided(true));
    return mats.get(name);
  };
  for (const [name, primitives] of Object.entries(made)) {
    const mesh = doc.createMesh(name);
    for (const p of primitives) {
      if (p.pos.length/3>65535) throw Error('Vertex budget');
      const prim = doc.createPrimitive().setMaterial(material(p.material)).setIndices(attr('SCALAR', new Uint16Array(p.indices)))
        .setAttribute('POSITION', attr('VEC3',new Float32Array(p.pos))).setAttribute('NORMAL', attr('VEC3',new Float32Array(p.normal)))
        .setAttribute('JOINTS_0',attr('VEC4',new Uint8Array(p.joints)))
        .setAttribute('WEIGHTS_0',attr('VEC4',new Float32Array(p.weights)));
      // Eye and trouser maps come from the batter's file, so these look unused here: keep them. Hats and gloves have no map.
      if (!/^Squad_(Cap|Hat|Gloves)$/.test(p.material)) prim.setAttribute('TEXCOORD_0',attr('VEC2',new Float32Array(p.uv)));
      if (p.tint.length) prim.setAttribute('COLOR_0',attr('VEC3',new Uint8Array(p.tint)).setNormalized(true));
      mesh.addPrimitive(prim);
    }
    parent.addChild(doc.createNode(name).setMesh(mesh).setSkin(skin));
  }
  mats.get('Squad_Skin').setBaseColorTexture(image('squad-skin-colour')).setNormalTexture(image('squad-skin-normal')).setRoughnessFactor(.55);
  mats.get('Squad_Hair').setBaseColorTexture(image('squad-hair')).setAlphaMode('BLEND').setDoubleSided(false);
  for (const name of ['Squad_Cap','Squad_Hat','Squad_Gloves','Squad_Hair']) mats.get(name).setExtras({crease:'modelled'});
  await doc.transform(prune({keepLeaves:true,keepAttributes:true}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await io.write(out,doc);
  const result = (await io.read(out)).getRoot();
  for (const m of result.listMeshes()) console.log(m.getName(), m.listPrimitives().reduce((n,p)=>n+p.getIndices().getCount()/3,0));
  console.log('squad',fs.statSync(out).size,'bytes');
  if (JSON.stringify(result.listSkins()[0].listJoints().map(j=>j.getName()))!==JSON.stringify(joints)) throw Error('Joint order changed');
} else throw Error('unknown mode');
