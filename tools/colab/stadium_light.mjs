// On the Colab VM, for job_stadium_sun.py. `read`: an uncompressed copy for Blender and the old light map. `write`: put the
// new light map and the seats' new shade into the same file; every other accessor, node and material stays as it was.
import fs from 'node:fs';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {MeshoptDecoder, MeshoptEncoder} from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [mode, src, out] = process.argv.slice(2);
const doc = await io.read(src), root = doc.getRoot();
const light = root.listTextures().find(t => t.getName() === 'StadiumLight');
if (mode === 'read') {
  fs.writeFileSync('stadium-light-old.ktx2', light.getImage());
  for (const t of root.listTextures()) t.dispose();
  for (const e of root.listExtensionsUsed()) if (['EXT_meshopt_compression','KHR_texture_basisu'].includes(e.extensionName)) e.dispose();
  await io.write(out, doc);
} else {
  light.setImage(fs.readFileSync('stadium-light.ktx2'));
  const seats = new Float32Array(new Uint8Array(fs.readFileSync('/content/game/public/assets/stadium_seats.bin')).buffer), sun = fs.readFileSync('seat-sun.bin');
  const cell = (x, z) => Math.round(x)+','+Math.round(z), grid = new Map();
  for (let i = 0; i < seats.length/4; i++) {
    const k = cell(seats[4*i], seats[4*i+2]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  const node = root.listNodes().find(n => n.getName() === 'Seats'), m = node.getWorldMatrix();
  let far = 0, count = 0;
  for (const prim of node.getMesh().listPrimitives()) {
    const p = prim.getAttribute('POSITION'), c = prim.getAttribute('COLOR_0'), v = [], w = [];
    for (let i = 0; i < p.getCount(); i++) {
      p.getElement(i, v);
      const x = m[0]*v[0]+m[12], y = m[5]*v[1]+m[13], z = m[10]*v[2]+m[14];      // translation and scale only
      let best = -1, d = Infinity;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const s of grid.get((Math.round(x)+a)+','+(Math.round(z)+b)) ?? []) {
        const e = (seats[4*s]-x)**2+(seats[4*s+1]-y)**2*.5+(seats[4*s+2]-z)**2;
        if (e < d) { d = e; best = s; }
      }
      count++;
      if (best < 0) { far++; continue; }
      const k = (.45+.55*sun[2*best+1]/255)/(.45+.55*sun[2*best]/255);            // stadium_lightmap.py: ao * (.45 + .55 sun)
      c.getElement(i, w);
      for (let j = 0; j < 3; j++) w[j] = Math.min(1, w[j]*k);
      c.setElement(i, w);
    }
  }
  console.log('[sun] seat vertices', count, 'without a seat near', far);
  if (far > count*.01) throw Error('Seats and seat list differ');
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await io.write(out, doc);
  console.log('[sun] stadium', fs.statSync(src).size, '->', fs.statSync(out).size, 'bytes');
}
