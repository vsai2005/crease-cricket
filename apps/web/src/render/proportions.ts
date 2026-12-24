/**
 * Realistic players plan step 2: proportions and kit on the one shared skeleton (every character uses the same 70
 * UE-mannequin bones).
 * - Proportions (measured in the rest pose with tools/proportions.mjs): the MakeHuman players stood ~8.4 heads tall
 *   (1.77-1.84 m, head 0.21-0.22 m); a 5 % larger head makes that 8, as athletes are. (It was 16 %: 7.2 heads, and under a helmet
 *   every player looked like a toy.) Forearms just above the wrist measured
 *   7.3-9 cm across (an adult male's is ~6 cm): the forearm is slimmed radially and the hand counter-scaled,
 *   so the hand keeps its size. (By a twentieth: it was a fifth, on figures since replaced, and left a fast bowler with a boy's arms.) Applied to bone scale at load; constant unit-scale animation tracks are dropped so the
 *   mixer does not reset it (lossless: those tracks only ever held 1).
 * - Kit: whites, or coloured (the same fabric texture tinted with team colours: the kit textures are GPU-compressed,
 *   so a recoloured copy cannot be drawn at runtime).
 */
import * as THREE from 'three';
import { TEAM_COLOURS, type TeamSide } from './teamKit';

export const HEAD_SCALE = 1.05;
export const FOREARM_SLIM = 0.95;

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

/** With a white ball the umpires wear dark: the ball leaves the bowler's hand in front of them. */
export const UMPIRE_SHIRT = '#1c2029';

/**
 * Set a character's kit. Remembers each kit material's whites colour the first time, so switching back restores it.
 * `side` picks the team; umpires keep their own colours. Cloth that paints itself (teamKit.ts) only loses its cream here.
 */
export function setKit(root: THREE.Object3D, kind: KitKind, side: TeamSide | 'umpire'): void {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!(m instanceof THREE.MeshStandardMaterial) || !/KitWhite|TeamKit|Trousers|Umpire_Shirt|_Pads$|_Collar$/.test(m.name)) continue;
      // Kept as a Color, not a hex: the textured whites are lifted above 1 (stadium.ts), and getHex() clamped that to 1,
      // so the first kit change undid the lift and every fully drawn kit read grey (high-end step 2).
      const ud = m.userData as { whites?: THREE.Color };
      if (ud.whites === undefined) ud.whites = m.color.clone();
      // White cotton has a pale bloom at grazing light. On dyed cloth the same bloom turned navy and black to grey.
      if (m instanceof THREE.MeshPhysicalMaterial && !/_Pads$/.test(m.name)) {
        const dyed = kind === 'coloured' || side === 'umpire';
        m.sheenColor.setScalar(dyed ? .07 : 1); m.specularIntensity = dyed ? .5 : 1; m.roughness = dyed ? .72 : .88; // a match shirt is polyester: a soft shine along its folds
      }
      if (side === 'umpire' && kind === 'coloured' && /_(Shirt|Collar)$/.test(m.name)) { m.color.set(UMPIRE_SHIRT); continue; }
      if (kind === 'whites' || side === 'umpire') { m.color.copy(ud.whites); continue; }
      const c = TEAM_COLOURS[side];
      if (m.userData.painted) m.color.setScalar(1.08);
      else if (/_Pads$/.test(m.name)) m.color.set(c.pads).multiplyScalar(1.5); // the pads' own shade is about two thirds
      else if (!/_Collar$/.test(m.name)) m.color.set(/Trousers/.test(m.name) ? c.legs : c.main);
    }
  });
}
