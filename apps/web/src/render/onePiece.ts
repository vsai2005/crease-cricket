/**
 * A full-detail player drawn in ONE call: every texture of the character (cloth, skin, boots, hair, eyes, brows) is bound
 * at once and a number on each vertex says which one it wears. The normal way costs a call per material, about twelve a
 * player and 150 for the field, which is what kept phones on flat, single-colour figures.
 *
 * Light: the scene's sun and fill with a sky and grass bounce written into the shader (no environment map), the cloth's
 * own normal map and baked creases, and a soft edge of sky light. Shared by phones and by far players everywhere.
 */
import * as THREE from 'three';
import { KIT_GLSL, kitPart, type KitPaint } from './teamKit';

export const PARTS = { cloth: 0, legs: 1, collar: 2, skin: 3, shoes: 4, hair: 5, eyes: 6, brows: 7, plain: 8 } as const;
export type Part = keyof typeof PARTS;

/** What a material is drawn as. Lashes, straps and other slivers are left out (null). */
export function partOf(name: string): Part | null {
  const kit = kitPart(name);
  if (kit) return kit === 'shirt' ? 'cloth' : kit === 'trousers' ? 'legs' : 'collar';
  if (/Umpire_Shirt/.test(name)) return 'cloth';
  if (/_Skin$/.test(name)) return 'skin';
  if (/_Shoes$/.test(name)) return 'shoes';
  if (/_Hair$/.test(name)) return 'hair';
  if (/high-poly/.test(name)) return 'eyes';
  if (/eyebrow/.test(name)) return 'brows';
  if (/eyelash/.test(name)) return null;
  return 'plain';
}

/** Can this character be drawn in one piece? Only the full-detail ones: their cloth, skin and gear carry authored shade. */
export const onePieceable = (materials: THREE.Material[]) => materials.some(m => /_Collar$/.test(m.name));

const SAMPLERS: readonly [Part, string][] = [['cloth', 'opCloth'], ['skin', 'opSkin'], ['shoes', 'opShoes'], ['hair', 'opHair'], ['eyes', 'opEyes'], ['brows', 'opBrows']];
let blank: THREE.DataTexture | undefined;
const none = () => {
  if (!blank) { blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true; }
  return blank;
};

/** The vertex paint is stored at half strength, so that cloth lifted a little above white still fits in a byte. */
const HALF = 2;

export interface OnePiece { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial; refresh(): void }

/**
 * `source` keeps the character's groups; `materials` are the ones it is drawn with elsewhere, so a change of kit or skin
 * there shows here too (`refresh`). `near` adds the cloth's normal map and creases.
 */
export function onePiece(source: THREE.BufferGeometry, materials: THREE.Material[], paint: KitPaint | undefined, near: boolean, night: boolean): OnePiece {
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) geometry.setAttribute(key, source.attributes[key]);
  geometry.setIndex(source.index);
  const count = source.attributes.position.count;
  const colour = new THREE.BufferAttribute(new Uint8Array(count * 4), 4, true);
  geometry.setAttribute('opPaint', colour);
  const own = source.attributes.color, index = source.index!;
  const pick = (part: Part) => materials.find(m => partOf(m.name) === part) as THREE.MeshStandardMaterial | undefined;
  const uniforms: Record<string, { value: unknown }> = {};
  for (const [part, name] of SAMPLERS) uniforms[name] = { value: pick(part)?.map ?? none() };
  const cloth = pick('cloth');
  uniforms.opClothNormal = { value: cloth?.normalMap ?? none() };
  uniforms.opClothShade = { value: cloth?.aoMap ?? none() };
  uniforms.opSky = { value: new THREE.Color(night ? '#5a6c93' : '#a9c4ea') };
  uniforms.opGround = { value: new THREE.Color(night ? '#2c3526' : '#66703c') };
  Object.assign(uniforms, paint?.uniforms);

  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, name: near ? 'OnePieceNear' : 'OnePiece' });
  const kit = !!paint;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 opPaint;\nvarying vec4 vPaint; varying vec2 vWear; varying vec3 vBind, vBindN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaint = vec4(opPaint.rgb * ${HALF.toFixed(1)}, opPaint.a * 255.); vWear = uv; vBind = position; vBindN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPaint; varying vec2 vWear; varying vec3 vBind, vBindN;
        uniform sampler2D opCloth, opSkin, opShoes, opHair, opEyes, opBrows, opClothNormal, opClothShade;
        uniform vec3 opSky, opGround;
        ${kit ? KIT_GLSL : ''}`)
      .replace('#include <color_fragment>', `
        int part = int(vPaint.a + .5);
        vec2 wx = dFdx(vWear), wy = dFdy(vWear); // one set of gradients: the look-ups below sit in branches
        vec3 dye = vPaint.rgb;
        float shade = 1.;
        if (part < 2) {
          dye *= textureGrad(opCloth, vWear, wx, wy).rgb;
          ${near ? 'shade = textureGrad(opClothShade, vWear, wx, wy).r;' : ''}
          ${kit ? `dye *= kitCloth(vBind, vBindN, part);
          if (part == 0) dye = mix(dye, kitInk * .86, .95 * kitMark(vBind, vBindN));` : ''}
        } else if (part == 2) {
          ${kit ? 'dye *= kitCloth(vBind, vBindN, 2);' : ''}
        } else if (part == 3) dye *= textureGrad(opSkin, vWear, wx, wy).rgb;
        else if (part == 4) dye *= textureGrad(opShoes, vWear, wx, wy).rgb;
        else if (part == 5) {
          vec4 strand = textureGrad(opHair, vWear, wx, wy);
          if (strand.a < .38) discard;
          dye *= strand.rgb;
        } else if (part == 6) dye *= textureGrad(opEyes, vWear, wx, wy).rgb;
        else if (part == 7) {
          vec4 brow = textureGrad(opBrows, vWear, wx, wy);
          if (brow.a < .4) discard;
          dye *= brow.rgb;
        }
        diffuseColor.rgb = dye;`)
      .replace('#include <normal_fragment_maps>', near ? `#include <normal_fragment_maps>
        if (part < 2) {
          // The cloth's folds and seams, in the frame of its own texture (as three's perturbed normals).
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 a = cross(py, normal), b = cross(normal, px);
          vec3 T = a * wx.x + b * wy.x, B = a * wx.y + b * wy.y;
          float size = max(dot(T, T), dot(B, B));
          vec3 fold = textureGrad(opClothNormal, vWear, wx, wy).xyz * 2. - 1.;
          if (size > 0.) { float k = faceDirection / sqrt(size); normal = normalize(T * k * fold.x + B * k * fold.y + normal * fold.z); }
        }` : '#include <normal_fragment_maps>')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        vec3 upward = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        float open = .5 + .5 * dot(normal, upward);
        irradiance += mix(opGround, opSky, open) * ${night ? '1.5' : '2.35'} * shade;`)
      .replace('#include <opaque_fragment>', `
        // Skin lets a little warm light through; everything catches the sky along its edge.
        float edge = 1. - saturate(dot(normal, normalize(vViewPosition)));
        outgoingLight += (part == 3 ? dye * vec3(.075, .022, .012) : vec3(0.)) + opSky * (.07 * edge * edge * edge * open) * (.35 + dye);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `one-piece-${near}-${kit}-${night}`;

  const last: string[] = [], tint = new THREE.Color();
  function refresh() {
    for (const [i, group] of source.groups.entries()) {
      const m = materials[group.materialIndex ?? 0] as THREE.MeshStandardMaterial, key = m.color.r + ',' + m.color.g + ',' + m.color.b;
      if (last[i] === key) continue;
      last[i] = key;
      const part = partOf(m.name) ?? 'plain';
      tint.copy(m.color);
      if (/HelmetGrille$/.test(m.name)) tint.multiplyScalar(.7); // steel: the mirror look it has with an environment is lost
      const drawn = part === 'cloth' || part === 'legs' || part === 'shoes' || part === 'hair' || part === 'brows';
      for (let j = group.start; j < group.start + group.count; j++) {
        const v = index.getX(j), k = own && !drawn;
        const to = (c: number, shade: number) => Math.min(255, Math.round(255 * c * shade / HALF));
        colour.setXYZW(v, 0, 0, 0, 0);
        colour.array[v * 4] = to(tint.r, k ? own.getX(v) : 1);
        colour.array[v * 4 + 1] = to(tint.g, k ? own.getY(v) : 1);
        colour.array[v * 4 + 2] = to(tint.b, k ? own.getZ(v) : 1);
        colour.array[v * 4 + 3] = PARTS[part];
      }
      colour.needsUpdate = true;
    }
  }
  refresh();
  return { geometry, material, refresh };
}
