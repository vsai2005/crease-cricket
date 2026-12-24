import { BufferAttribute, SkinnedMesh, type BufferGeometry, type InterleavedBufferAttribute, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { pieces } from './helmet';
import { NECK_LIFT } from './kitFit';
import { KIT_GLSL, type KitPaint } from './teamKit';

/**
 * Caps and sun hats in the colours of the side. The cap was a black bowl with a hexagonal jewel on it; it gets its panels and their seams,
 * eyelets, the rows of stitches on the peak and the crest of the side, all painted by place. Here every corner is only told what it
 * belongs to. In whites, and on an umpire, both stay as they were modelled.
 */
type Values = BufferAttribute | InterleavedBufferAttribute;
export const CAP = { crown: 0, peak: 1, under: 2, edge: 3, button: 4 } as const, HAT = { felt: 0, band: 1 } as const;

/** Marks the cap and the hat of the squad's file, before anybody is dressed from it. Returns how many of the two it found. */
export function headgear(squad: Object3D): number {
  let found = 0;
  squad.traverse(o => {
    if (!(o instanceof SkinnedMesh) || Array.isArray(o.material)) return;
    const { geometry: g, material } = o as SkinnedMesh<BufferGeometry, Material>, cap = /_Cap$/.test(material.name);
    if ((!cap && !/_Hat$/.test(material.name)) || !g.index || g.attributes.uv) return;
    const p = g.attributes.position as Values, c = g.attributes.color as Values | undefined, list = Array.from(g.index.array), kind = new Float32Array(p.count * 2), keep: number[] = [];
    // The three sheets of the peak hang together at nothing, so each is a piece: from the top down.
    const parts = pieces(p, list).map(part => { const all = part.flatMap(t => [list[t], list[t + 1], list[t + 2]]); return { all, count: part.length, low: Math.min(...all.map(i => p.getY(i))), far: Math.max(...all.map(i => p.getZ(i))), high: Math.max(...all.map(i => p.getY(i))) }; });
    const peak = parts.filter(q => q.far > .14).sort((a, b) => b.high - a.high);
    parts.forEach((q, n) => {
      let what: number;
      if (cap) {
        if (!n) what = CAP.crown;
        else if (peak.includes(q)) what = peak[0] === q ? CAP.peak : peak[peak.length - 1] === q ? CAP.edge : CAP.under;
        else if (q.low > 1.725) { what = CAP.button; for (const i of new Set(q.all)) p.setY(i, p.getY(i) - .0045); } // it stood off the cloth
        else return; // the jewel
      } else what = c && q.low > 1.64 && q.all.every(i => c.getX(i) < .02) ? HAT.band : HAT.felt;
      for (const i of q.all) { kind[i * 2] = what; kind[i * 2 + 1] = cap ? 1 : 2; }
      keep.push(...q.all);
    });
    g.setAttribute('uv', new BufferAttribute(kind, 2)); g.setIndex(keep); found++;
  });
  return found;
}

/** `capLook(dye, p, wear, pixel)`: a cap or hat at a point of the head as it was modelled. Uses the colours of the side (teamKit.ts). */
export const CAP_GLSL = /* glsl */`
vec3 capLook(vec3 dye, vec3 p, vec2 wear, float pixel) {
  if (wear.y < .5) return dye;
  p.y -= ${NECK_LIFT};
  float fine = pixel * .8 + 1e-5, near_ = 1. - smoothstep(.0010, .0032, pixel);
  vec3 felt = kitOn > .5 ? kitMain * .30 + kitSide * .35 : vec3(.0072, .0156, .0467);
  float weave = 1. + .10 * sin(p.x * 5200.) * sin((p.y + p.z) * 5200.) * (1. - smoothstep(.0002, .0006, pixel));
  if (wear.y > 1.5) {
    // The hat: cream with whites, or in the side's colour with a stripe of the second one round it.
    if (kitOn < .5) return dye;
    float shade = clamp(dot(dye, vec3(.33)) / .30, .55, 1.);
    if (wear.x > .5) return mix(kitSide * 1.25, kitTrim * .8, 1. - smoothstep(.0011, .0011 + fine, min(abs(p.y - 1.6545), abs(p.y - 1.6845)))) * weave;
    vec3 h = felt * shade * weave;
    if (p.z > .05 && abs(p.x) < .03 && p.y > 1.695) { vec4 crest = kitCrest(vec2(p.x, p.y - 1.7145), fine); h = mix(h, crest.rgb, crest.a); }
    return h;
  }
  if (wear.x > 3.5) return kitOn > .5 ? kitTrim * .8 : felt;
  if (wear.x > 2.5) return kitOn > .5 ? kitTrim * .85 : felt * 1.4; // piping round the peak
  if (wear.x > 1.5) return felt * .45;
  if (wear.x > .5) {
    // Rows of stitches that follow the edge of the peak.
    float row = abs(fract(length(vec2(p.x * 1.06, p.z + .012)) / .0068) - .5) * .0068;
    return felt * weave * (1. - .30 * (1. - smoothstep(.0004, .0004 + fine, row)) * near_) * mix(.55, 1., smoothstep(.052, .080, length(vec2(p.x * .8, p.z))));
  }
  vec2 out_ = vec2(p.x, p.z + .0074); float r = length(out_), turn = atan(out_.x, out_.y) / 1.0472;
  // Six panels: a seam between them, sewn down on both sides, and an eyelet in each but the front one.
  float seam = abs(fract(turn) - .5) * 1.0472 * r, sewn = abs(seam - .0021);
  float cloth = 1. - .42 * (1. - smoothstep(.0004, .0005 + fine, seam)) * near_ - .16 * (1. - smoothstep(.0003, .0004 + fine, sewn)) * near_;
  float hole = length(vec2((turn - floor(turn + .5)) * 1.0472 * r, p.y - 1.7135)), eyelet = abs(floor(turn + .5)) < .5 ? 0. : 1.;
  vec3 c = felt * weave * cloth * mix(.62, 1., smoothstep(1.622, 1.640, p.y));
  c = mix(c, felt * 1.7, (1. - smoothstep(.0026, .0026 + fine, hole)) * eyelet * near_); c = mix(c, vec3(.002), (1. - smoothstep(.0012, .0012 + fine, hole)) * eyelet * near_);
  if (p.z > .05 && abs(p.x) < .03) { vec4 crest = kitCrest(vec2(p.x, p.y - 1.6925) / 1.3, fine / 1.3); c = mix(c, crest.rgb, crest.a); }
  return c;
}
`;

/** The cap or hat of a fully drawn player (phones draw it in onePiece.ts). */
export function feltPaint(material: MeshStandardMaterial, paint: KitPaint) {
  material.customProgramCacheKey = () => 'side-felt';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, paint.uniforms);
    shader.vertexShader = 'varying vec3 feltP; varying vec2 feltWear;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfeltP = position; feltWear = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 feltP; varying vec2 feltWear;\n' + KIT_GLSL + CAP_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\nkitSteps(feltP); diffuseColor.rgb = capLook(diffuseColor.rgb, feltP, feltWear, .7 * length(fwidth(feltP)));');
  };
  material.needsUpdate = true;
}
