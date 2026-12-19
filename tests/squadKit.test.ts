import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { crop, OUTFITS, tailor } from '../apps/web/src/render/squadKit';

function player(meshes: readonly (readonly [name: string, material: string])[], jointOrder = ['pelvis', 'Head']) {
  const root = new THREE.Group(), rig = new THREE.Group();
  root.add(rig);
  const bones = jointOrder.map(name => { const b = new THREE.Bone(); b.name = name; b.position.y = name === 'Head' ? .7 : .9; return b; });
  const by = (name: string) => bones.find(b => b.name === name)!;
  rig.add(by('pelvis')); by('pelvis').add(by('Head'));
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  for (const [name, material] of meshes) {
    const g = new THREE.BufferGeometry(), n = 6;
    // One triangle at the ankle and one at the chin.
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, .05, 0, .1, .05, 0, 0, .1, 0, 0, 1.6, 0, .1, 1.6, 0, 0, 1.7, 0], 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).fill(jointOrder.indexOf('Head')), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    if (!materials.has(material)) materials.set(material, new THREE.MeshStandardMaterial({ name: material }));
    const mesh = new THREE.SkinnedMesh(g, materials.get(material));
    mesh.name = name;
    mesh.userData = {};
    rig.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  }
  return root;
}
const batter = () => player([['Suit', 'Batter_KitWhite'], ['Suit', 'Batter_Trousers'], ['Boots', 'Batter_Shoes'], ['BatterPad_l', 'Batter_Pads'],
  ['BatterTailoring', 'Batter_Collar'], ['BatterTailoring', 'Batter_PadStraps'], ['BatterHelmet', 'Batter_Helmet'], ['UBC_Eyes', 'Batter.high-poly'], ['UBC_Body', 'Batter_Skin']]);
const squad = () => player([...['ash', 'oak', 'elm'].flatMap(who => [['Squad_Skin_' + who, 'Squad_Skin'], ['Squad_Eyes_' + who, 'Batter.high-poly'],
  ['Squad_HairCap_' + who, 'Squad_Hair']] as const), ['Squad_Hair_ash', 'Squad_Hair'], ['Squad_Legs', 'Batter_Trousers'], ['Squad_Cap', 'Squad_Cap'], ['Squad_Hat', 'Squad_Hat'], ['Squad_Gloves', 'Squad_Gloves']]);
const worn = (root: THREE.Object3D) => {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
  return meshes;
};
const name = (m: THREE.SkinnedMesh) => (m.material as THREE.Material).name;

describe('full-detail squad', () => {
  it('dresses a standard player in the batter\'s clothes and a head of its own, on its own joints', () => {
    const source = batter(), target = player([['Old', 'Bowler_KitWhite']], ['Head', 'pelvis']); // another joint order
    const head = target.getObjectByName('Head');
    tailor(source, squad(), OUTFITS.bowler)(target);
    const meshes = worn(target);
    expect(meshes.map(name).sort()).toEqual(['Batter.high-poly', 'Bowler_Collar', 'Bowler_Hair', 'Bowler_KitWhite', 'Bowler_Shoes', 'Bowler_Skin', 'Bowler_Trousers', 'Bowler_Trousers']);
    expect(new Set(meshes.filter(m => name(m) === 'Bowler_Trousers').map(m => m.material)).size).toBe(1); // thigh and shin are one cloth
    expect(new Set(meshes.map(m => m.skeleton)).size).toBe(1);
    for (const m of meshes) expect(m.skeleton.bones[m.geometry.attributes.skinIndex.getX(0)]).toBe(head);
    // Moving the joint moves the clothes: the binding is right, not only the names.
    head!.position.y += .25;
    target.updateMatrixWorld(true);
    const skin = meshes.find(m => name(m) === 'Bowler_Skin')!;
    skin.skeleton.update();
    expect(skin.getVertexPosition(5, new THREE.Vector3()).y).toBeCloseTo(1.95, 5);
    expect(worn(source)).toHaveLength(9); // the batter keeps everything
  });

  it('gives only the keeper pads and gloves, and shares eye maps but no tinted material', () => {
    const source = batter(), file = squad();
    const dressed = [OUTFITS.keeper, ...OUTFITS.outfield, OUTFITS.umpire].map(outfit => {
      const target = player([['Old', 'Old']]);
      tailor(source, file, outfit)(target);
      return worn(target);
    });
    expect(dressed.map(m => m.some(q => name(q) === 'Fielder_Pads'))).toEqual([true, false, false, false, false]);
    expect(dressed.map(m => m.some(q => name(q) === 'Fielder_Gloves'))).toEqual([true, false, false, false, false]);
    expect(dressed.map(m => m.map(name).find(n => /_(Cap|Hat)$/.test(n)))).toEqual(['Fielder_Cap', 'Fielder_Cap', 'Fielder_Hat', 'Fielder_Cap', 'Umpire_Hat']);
    expect(dressed[0].some(m => name(m) === 'Fielder_TeamKit') && dressed[4].some(m => name(m) === 'Umpire_Shirt')).toBe(true);
    // The shins behind the keeper's pads are the batter's own.
    expect(dressed.map(m => m.filter(q => name(q).endsWith('_Trousers')).map(q => q.geometry.index!.count))).toEqual([[6], [3, 6], [3, 6], [3, 6], [3, 6]]);
    // Pad straps without the helmet's chin strap.
    expect(dressed[0].find(m => name(m) === 'Fielder_PadStraps')!.geometry.index!.count).toBe(3);
    const of = (part: string) => dressed.map(m => m.find(q => name(q).endsWith(part))!.material);
    expect(new Set(of('high-poly')).size).toBe(1);
    expect(new Set(of('_Skin')).size).toBe(5);
    // Pressing the keeper's shins in under the pads must not reach anyone else.
    const cloth = dressed.map(m => m.find(q => name(q).endsWith('_Trousers'))!.geometry.attributes.position);
    expect(new Set(cloth).size).toBe(5);
  });

  it('fails before touching the player when the file misses a part or the rig differs', () => {
    expect(() => tailor(batter(), new THREE.Group(), OUTFITS.bowler)).toThrow('Squad_Legs');
    const other = player([['Old', 'Old']]);
    other.getObjectByName('Head')!.name = 'Skull';
    expect(() => tailor(batter(), squad(), OUTFITS.bowler)(other)).toThrow('Head');
    expect(worn(other)).toHaveLength(1);
  });

  it('crops to whole triangles', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, .2, 0, 0, .1, 0], 3));
    g.setIndex([0, 1, 2, 0, 1, 3]);
    expect(crop(g, (_, y) => y < .15)).toEqual([0, 1, 3]);
  });
});
