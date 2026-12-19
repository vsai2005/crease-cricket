import * as THREE from 'three';

/** Heads, hands, hats and gloves for everyone except the batters. Same tiers as the full-detail batter, also optional. */
export const SQUAD = '/assets/squad_premium.glb';

type Side = 'Bowler' | 'Fielder' | 'Umpire';
export type Outfit = {
  side: Side;
  /** Which of the three heads in the squad file. */
  who: 'ash' | 'oak' | 'elm';
  hat: 'Cap' | 'Hat' | null;
  keeper?: boolean;
  /** Skin colour over the shared skin map. */
  skin: readonly [number, number, number];
};

const TONE = [.62, .53, .49] as const; // the batter's; outfielders are tinted around it, one by one (squad.ts)
export const OUTFITS = {
  bowler: { side: 'Bowler', who: 'ash', hat: null, skin: [.50, .41, .36] },
  keeper: { side: 'Fielder', who: 'oak', hat: 'Cap', keeper: true, skin: [.72, .63, .58] },
  umpire: { side: 'Umpire', who: 'elm', hat: 'Hat', skin: TONE },
  // By fielding slot % 3, so that the sun hats fall on the slots that always wore one.
  outfield: [
    { side: 'Fielder', who: 'ash', hat: 'Cap', skin: TONE },
    { side: 'Fielder', who: 'oak', hat: 'Hat', skin: TONE },
    { side: 'Fielder', who: 'elm', hat: 'Cap', skin: TONE },
  ],
} as const satisfies Record<string, Outfit | readonly Outfit[]>;

/** Hair colour over its light brown map: dark brown. Outfielders are lightened from here one by one (squad.ts). */
const HAIR = [.34, .28, .24] as const;
const CLOTH = /^Batter_(KitWhite|Trousers|Collar)$/, SOCK = .135, SHIN = .4; // as premium_squad.py

/** Triangles of a mesh whose corners all pass a test in the bind pose. */
export function crop(geometry: THREE.BufferGeometry, inside: (x: number, y: number) => boolean): number[] {
  const index = geometry.index!, p = geometry.attributes.position, keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (tri.every(v => inside(p.getX(v), p.getY(v)))) keep.push(...tri);
  }
  return keep;
}

/** The batter's collar is shaded for a helmet above it. Under a bare head its white cloth is lighter; its navy edge stays. */
function openShade(geometry: THREE.BufferGeometry) {
  const c = geometry.attributes.color;
  if (!c) return;
  for (let i = 0; i < c.count; i++) {
    const rgb = [c.getX(i), c.getY(i), c.getZ(i)];
    if (rgb[2] < 1.5 * rgb[0]) c.setXYZ(i, ...rgb.map(v => v ** .55) as [number, number, number]);
  }
}

/** What an outfit takes from the batter's file and from the squad's, as [mesh, triangles or null for all]. */
export function pieces(batter: THREE.Object3D, squad: THREE.Object3D, outfit: Outfit): [THREE.SkinnedMesh, number[] | null][] {
  const found: [THREE.SkinnedMesh, number[] | null][] = [];
  batter.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const name = (o.material as THREE.Material).name;
    // Without pads in front, the boots' thick socks would show through the trouser leg that falls over them.
    if (name === 'Batter_Shoes') found.push([o, crop(o.geometry, (_, y) => y < SOCK)]);
    // Below the knee his cloth is bunched up behind the pads. Everyone else gets straight trouser legs from the squad file.
    else if (name === 'Batter_Trousers' && !outfit.keeper) found.push([o, crop(o.geometry, (_, y) => y > SHIN)]);
    else if (CLOTH.test(name) || (outfit.keeper && name === 'Batter_Pads')) found.push([o, null]);
    else if (outfit.keeper && name === 'Batter_PadStraps') found.push([o, crop(o.geometry, (_, y) => y < .8)]); // not the helmet's
  });
  const wanted = [...(outfit.keeper ? [] : ['Squad_Legs']), 'Squad_Skin_' + outfit.who, 'Squad_Eyes_' + outfit.who,
    (outfit.hat ? 'Squad_HairCap_' : 'Squad_Hair_') + outfit.who,
    ...(outfit.hat ? ['Squad_' + outfit.hat] : []), ...(outfit.keeper ? ['Squad_Gloves'] : [])];
  for (const name of wanted) {
    const part = squad.getObjectByName(name);
    if (!part) throw new Error('squad file has no ' + name);
    part.traverse(o => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      const gloved = outfit.keeper && name.startsWith('Squad_Skin');
      found.push([o, gloved ? crop(o.geometry, x => Math.abs(x) < .69) : null]);
    });
  }
  return found;
}

/**
 * Change standard players into the batter's clothes and a squad head. The skeleton stays the player's own (one rig for
 * everyone), so every clip, socket and prop still fits. Call this before the character passes of loadModels: they merge
 * the batter into one mesh and press its shins and hands in under pads and gloves, which the others do not wear. The
 * returned function can dress a player later.
 */
export function tailor(batter: THREE.Object3D, squad: THREE.Object3D, outfit: Outfit): (player: THREE.Object3D) => void {
  // Eye and trouser maps come with the batter: in the squad file those materials are only names.
  const own = new Map<string, THREE.Material>(), made = new Map<THREE.Material, THREE.Material>();
  batter.traverse(o => { if (o instanceof THREE.Mesh) own.set(o.material.name, o.material); });
  const material = (named: THREE.Material) => {
    const source = own.get(named.name) ?? named;
    if (source.name.startsWith('Batter.')) return source;
    let m = made.get(source);
    if (m) return m;
    m = source.clone();
    m.name = m.name.replace(/^(Batter|Squad)_/, outfit.side + '_');
    if (outfit.side === 'Fielder') m.name = m.name.replace('KitWhite', 'TeamKit');
    if (outfit.side === 'Umpire') m.name = m.name.replace('KitWhite', 'Shirt');
    const { color } = m as THREE.MeshStandardMaterial;
    if (m.name.endsWith('_Skin')) color.setRGB(...outfit.skin);
    if (m.name.endsWith('_Hair')) color.setRGB(...HAIR);
    if (m.name === 'Umpire_Collar') color.set('#cfe1f5'); // as the shirt and trousers (stadium.ts)
    made.set(source, m);
    return m;
  };
  const parts = pieces(batter, squad, outfit), rig = parts[0][0].skeleton;
  const clothes = parts.map(([source, triangles]) => {
    const geometry = source.geometry.clone();
    if (triangles) geometry.setIndex(triangles);
    if ((source.material as THREE.Material).name === 'Batter_Collar') openShade(geometry);
    return { name: source.name, geometry, material: material(source.material as THREE.Material), bind: source.bindMatrix };
  });
  return player => {
    const old: THREE.SkinnedMesh[] = [], joints = new Map<string, THREE.Bone>();
    player.traverse(o => {
      if (o instanceof THREE.SkinnedMesh) old.push(o);
      else if (o instanceof THREE.Bone) joints.set(o.name, o);
    });
    const skeleton = new THREE.Skeleton(rig.bones.map(b => {
      const own = joints.get(b.name);
      if (!own) throw new Error('no joint ' + b.name);
      return own;
    }), rig.boneInverses.map(m => m.clone()));
    for (const c of clothes) {
      const mesh = new THREE.SkinnedMesh(c.geometry, c.material);
      mesh.name = c.name;
      old[0].parent!.add(mesh);
      mesh.bind(skeleton, c.bind);
    }
    for (const m of old) { m.removeFromParent(); m.geometry.dispose(); }
  };
}
