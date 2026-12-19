/**
 * Realistic players plan step 2: proportions and kit on the one shared skeleton (every character uses the same 70
 * UE-mannequin bones).
 * - Proportions (measured in the rest pose with tools/proportions.mjs): the MakeHuman players stood ~8.4 heads tall
 *   (1.77-1.84 m, head 0.21-0.22 m); a 12 % larger head brings them to ~7.5. Forearms just above the wrist measured
 *   7.3-9 cm across (an adult male's is ~6 cm): the forearm is slimmed radially to 85 % and the hand counter-scaled,
 *   so the hand keeps its size. Applied to bone scale at load; constant unit-scale animation tracks are dropped so the
 *   mixer does not reset it (lossless: those tracks only ever held 1).
 * - Kit: whites, or coloured (the same fabric texture tinted with team colours: the kit textures are GPU-compressed,
 *   so a recoloured copy cannot be drawn at runtime).
 */
import * as THREE from 'three';

export const HEAD_SCALE = 1.16;
export const FOREARM_SLIM = 0.8;

/** Remove animation scale tracks whose every value is 1 (they would overwrite the proportion scales each frame). */
export function stripUnitScaleTracks(clips: THREE.AnimationClip[]): number {
  let removed = 0;
  for (const clip of clips) {
    const keep = clip.tracks.filter(t => !(t.name.endsWith('.scale') && Array.from(t.values).every(v => Math.abs(v - 1) < 1e-4)));
    removed += clip.tracks.length - keep.length;
    clip.tracks = keep;
  }
  return removed;
}

/** Bone scales for the shared skeleton (bones point along their local +Y, as exported from Blender). */
export function proportionScales(): Record<string, [number, number, number]> {
  const w = FOREARM_SLIM, iw = 1 / w;
  return {
    Head: [HEAD_SCALE, HEAD_SCALE, HEAD_SCALE],
    lowerarm_l: [w, 1, w], lowerarm_r: [w, 1, w],
    hand_l: [iw, 1, iw], hand_r: [iw, 1, iw],
  };
}

/** Apply the proportions to every bone of a character scene (before it is cloned per actor). */
export function applyProportions(root: THREE.Object3D): number {
  const scales = proportionScales();
  let n = 0;
  root.traverse(o => { const s = (o as THREE.Bone).isBone ? scales[o.name] : undefined; if (s) { o.scale.set(...s); n++; } });
  return n;
}

export type KitKind = 'whites' | 'coloured';
/** Coloured kit: batting side navy with a lighter trouser, fielding side orange (tints over the fabric texture). */
export const COLOURED_KIT: Record<'batting' | 'fielding' | 'umpire', { shirt: string; trousers: string }> = {
  batting: { shirt: '#24407e', trousers: '#1b2f5c' },
  fielding: { shirt: '#e0742a', trousers: '#2b2f38' },
  umpire: { shirt: '#cfe1f5', trousers: '#2b2f38' },
};

/**
 * Set a character's kit. Remembers each kit material's whites colour the first time, so switching back restores it.
 * `side` picks the coloured team; umpires keep their own colours.
 */
export function setKit(root: THREE.Object3D, kind: KitKind, side: 'batting' | 'fielding' | 'umpire'): void {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!(m instanceof THREE.MeshStandardMaterial) || !/KitWhite|TeamKit|Trousers|Umpire_Shirt/.test(m.name)) continue;
      // Kept as a Color, not a hex: the textured whites are lifted above 1 (stadium.ts), and getHex() clamped that to 1,
      // so the first kit change undid the lift and every fully drawn kit read grey (high-end step 2).
      const ud = m.userData as { whites?: THREE.Color };
      if (ud.whites === undefined) ud.whites = m.color.clone();
      if (kind === 'whites' || side === 'umpire') { m.color.copy(ud.whites); continue; }
      const c = COLOURED_KIT[side];
      m.color.set(/Trousers/.test(m.name) ? c.trousers : c.shirt);
    }
  });
}
