/**
 * A full-detail player drawn in ONE call: every texture of the character (cloth, skin, boots, hair, eyes, brows) is bound
 * at once and a number on each vertex says which one it wears. The normal way costs a call per material, about twelve a
 * player and 150 for the field, which is what kept phones on flat, single-colour figures.
 *
 * Light: the scene's sun and fill with a sky and grass bounce written into the shader (no environment map), the cloth's
 * own normal map and baked creases, and a soft edge of sky light. Shared by phones and by far players everywhere.
 *
 * Players who wear the same textures also share the material (`Coats`): the graphics chip is given the textures and the
 * light once for the whole field, not once a player. What is a player's own, his number and which side's colours he has
 * on, travels in a spare pixel of his bone texture (`badge`).
 */
import * as THREE from 'three';
import { underRoof, type RoofShade } from './roofShade';
import { BLEED_GLSL, EYE_GLSL, FACE_GLSL, FOREHEAD_UV } from './faces';
import { foldMap, FOLDS_GLSL } from './clothFolds';
import { HIDE_GLSL } from './padding';
import { shadeBody } from './bodyShade';
import { CLOTH_GLSL, CLOTH_PIXEL, LOOK_PIXEL } from './clothMotion';
import { kitDyes, kitPart, SHARED_KIT_GLSL, type KitPaint } from './teamKit';
import { CAP_GLSL } from './caps';
import { HELMET_GLSL } from './helmet';
import { FABRIC, WEAVE } from './untuck';

export const PARTS = { cloth: 0, legs: 1, collar: 2, skin: 3, shoes: 4, hair: 5, eyes: 6, brows: 7, plain: 8, felt: 9, hide: 10, shell: 11 } as const;
export type Part = keyof typeof PARTS;

/** What a material is drawn as. Lashes, straps and other slivers are left out (null). */
export function partOf(name: string): Part | null {
  const kit = kitPart(name);
  if (kit) return kit === 'shirt' ? 'cloth' : kit === 'trousers' ? 'legs' : kit === 'boots' ? 'shoes' : 'collar';
  if (/Umpire_Shirt/.test(name)) return 'cloth';
  if (/_Skin$/.test(name)) return 'skin';
  if (/_Shoes$/.test(name)) return 'shoes';
  if (/_Hair$/.test(name)) return 'hair';
  if (/high-poly/.test(name)) return 'eyes';
  if (/eyebrow/.test(name)) return 'brows';
  if (/eyelash/.test(name)) return null;
  if (/_(Cap|Hat)$/.test(name)) return 'felt';
  if (/_(Pads|PadStraps|Gloves)$/.test(name)) return 'hide';
  if (/_Helmet$/.test(name)) return 'shell';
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

const NO_KIT = [0, 0, 1, 0] as const;
/** Put a player's four numbers in the pixel after his last bone, where the shader below looks for them. */
export function badge(skeleton: THREE.Skeleton, paint: KitPaint | undefined, stubble = 0) {
  if (!skeleton.boneTexture) skeleton.computeBoneTexture();
  const to = skeleton.boneMatrices as Float32Array, at = skeleton.bones.length * 16, from = paint?.badge() ?? NO_KIT;
  const look = at + LOOK_PIXEL * 4;
  if (look + 4 > to.length) throw new Error('no spare pixel in the bone texture'); // 70 bones fill 280 of its 400
  let same = true;
  for (let i = 0; i < 4; i++) if (to[at + i] !== Math.fround(from[i])) { to[at + i] = from[i]; same = false; }
  if (to[look] !== Math.fround(stubble)) { to[look] = stubble; same = false; }
  if (!same) skeleton.boneTexture!.needsUpdate = true;
}

/** The materials of one field of players, by the textures they wear. */
export class Coats {
  private readonly made = new Map<string, THREE.MeshLambertMaterial>();
  private readonly dyes = kitDyes();
  constructor(private readonly night: boolean, private readonly roof?: RoofShade, private readonly dusk = false) {}
  /** `near` adds the cloth's normal map and creases. */
  get(materials: THREE.Material[], marks: THREE.Texture | undefined, bones: number, near: boolean): THREE.MeshLambertMaterial {
    const pick = (part: Part) => materials.find(m => partOf(m.name) === part) as THREE.MeshStandardMaterial | undefined;
    const maps = SAMPLERS.map(([part]) => pick(part)?.map ?? none()), cloth = pick('cloth');
    const folds = cloth?.normalMap ?? none(), creases = cloth?.aoMap ?? none();
    const key = [near, bones, ...[...maps, folds, creases].map(t => t.id)].join();
    let coat = this.made.get(key);
    if (!coat) {
      const uniforms: Record<string, { value: unknown }> = {
        opClothNormal: { value: folds }, opClothShade: { value: creases }, opBadge: { value: bones * 4 },
        // As the photograph of the ground has it (groundLight.ts, measured in the middle of the pitch): by day the turf and the pitch throw up
        // more light than the sky sends down on a man in the shade, by night nearly all of it. The lamps are white and cameras are set to them: with
        // the blue of the night sky in it every navy shirt came out cobalt.
        opSky: { value: this.dusk ? new THREE.Color(.58, .47, .53) : this.night ? new THREE.Color(.36, .375, .42) : new THREE.Color(.66, .76, .98) }, opGround: { value: this.night ? new THREE.Color(.62, .57, .39) : new THREE.Color(.86, .73, .44) },
        kitDyes: { value: this.dyes }, kitMarks: { value: marks ?? none() },
      };
      SAMPLERS.forEach(([, name], i) => { uniforms[name] = { value: maps[i] }; });
      coat = underRoof(coatMaterial(uniforms, near, this.night), this.roof, 1);
      this.made.set(key, near ? shadeBody(coat, bones) : coat);
    }
    // An umpire wears no number; whoever comes first with one brings the sheet.
    else if (marks) (coat.userData.marks as { value: unknown }).value = marks;
    return coat;
  }
  dispose() { this.made.forEach(m => m.dispose()); this.made.clear(); }
}

function coatMaterial(uniforms: Record<string, { value: unknown }>, near: boolean, night: boolean) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, name: near ? 'OnePieceNear' : 'OnePiece' });
  material.userData.marks = uniforms.kitMarks;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, near ? { foldMap } : {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', (near ? 'varying float vBend;\n' : '') + '#include <common>\nattribute vec4 opPaint;\nuniform int opBadge;\nvarying vec4 vPaint; varying vec2 vWear; varying vec3 vBind, vBindN; flat varying vec4 vBadge; flat varying float vStubble;')
      .replace('#include <skinning_pars_vertex>', near ? `#include <skinning_pars_vertex>${CLOTH_GLSL}` : '#include <skinning_pars_vertex>')
      .replace('#include <beginnormal_vertex>', near ? `#include <beginnormal_vertex>
        vec3 billow = vec3(0.);
        if (opPaint.a * 255. < 1.5) { billow = clothMove(position, normal, int(opPaint.a * 255. + .5), opBadge + ${CLOTH_PIXEL}); objectNormal = clothTilt; }` : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${near ? 'transformed += billow; vBend = opPaint.a * 255. < 1.5 ? clothBend : 0.;' : ''}
        vPaint = vec4(opPaint.rgb * ${HALF.toFixed(1)}, opPaint.a * 255.); vWear = uv; vBind = position; vBindN = normal;
        { int wide = textureSize(boneTexture, 0).x; vBadge = texelFetch(boneTexture, ivec2(opBadge % wide, opBadge / wide), 0);
          int look = opBadge + ${LOOK_PIXEL}; vStubble = texelFetch(boneTexture, ivec2(look % wide, look / wide), 0).x; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPaint; varying vec2 vWear; varying vec3 vBind, vBindN; flat varying vec4 vBadge; flat varying float vStubble;
        ${near ? 'float opSkinned = 0.;' : ''}
        uniform sampler2D opCloth, opSkin, opShoes, opHair, opEyes, opBrows, opClothNormal, opClothShade;
        uniform vec3 opSky, opGround;
        ${SHARED_KIT_GLSL}${HELMET_GLSL}${CAP_GLSL}${near ? 'varying float vBend;\n' + FACE_GLSL + EYE_GLSL + FOLDS_GLSL + HIDE_GLSL : ''}`)
      .replace('#include <color_fragment>', `
        int part = int(vPaint.a + .5);
        vec2 wx = dFdx(vWear), wy = dFdy(vWear); // one set of gradients: the look-ups below sit in branches
        vec3 dye = vPaint.rgb;
        // keen: how much of the sky and the sun its edges catch.
        float shade = 1., glint = 1., keen = 1.;${near ? ' vec3 opSmooth = vec3(0.);' : ''}
        ${near ? 'float hairs = length(fwidth(vBind)) * 740.; vec3 hideFacing = normalize(vBindN);' : ''}
        kitDress(vBadge); kitSteps(vBind);
        if (part < 2) {
          float woven = part == 0 ? smoothstep(${FABRIC[0].toFixed(3)}, ${FABRIC[1].toFixed(3)}, vBind.y) : 1.; // the hanging part of a shirt has no picture
          vec3 weave = textureGrad(opCloth, vWear, wx, wy).rgb;
          if (part == 0) weave = kitWeave(weave);
          dye *= mix(${WEAVE}, weave, woven);
          ${near ? 'shade = mix(1., textureGrad(opClothShade, vWear, wx, wy).r, woven);' : ''}
          dye *= kitCloth(vBind, vBindN, part);
          if (!gl_FrontFacing) { dye *= .30; shade *= .6; } // the inside of a sleeve or a hem
          else if (vBadge.w > .5) { dye = mix(dye, kitInk * .86, .95 * kitMark(vBind, vBindN, part)); vec4 crest = kitBreast(vBind, vBindN, part); dye = mix(dye, crest.rgb, crest.a); }
        } else if (part == 2) {
          kitEdge = vWear; dye *= kitCloth(vBind, vBindN, 2);
        } else if (part == 3) {
          dye *= textureGrad(opSkin, vWear, wx, wy).rgb;
          if (!gl_FrontFacing) dye *= .42; // inside an ear
          ${near ? 'dye = faceTone(dye, vPaint.rgb, vBind, vBindN, vStubble, hairs); glint = (1. - .5 * faceBeard + 2.5 * faceNail + .7 * faceOil) * faceGrain; keen = 1. - .92 * faceInner; opSkinned = 1.;' : ''}
        }
        else if (part == 4) dye = kitBoots(dye * textureGrad(opShoes, vWear, wx, wy).rgb, vBind);
        else if (part == 5) {
          vec4 strand = textureGrad(opHair, vWear, wx, wy);
          if (strand.a < .38) discard;
          dye *= strand.rgb;
          glint = 3. * dot(strand.rgb, vec3(.3, .6, .1)); // it shines strand by strand
          glint *= glint;
        } else if (part == 6) ${near ? 'dye = eyeLook(vBind, vBindN);' : 'dye *= textureGrad(opEyes, vWear, wx, wy).rgb;'}
        else if (part == 7) {
          vec4 brow = textureGrad(opBrows, vWear, wx, wy);
          if (brow.a < .16) discard;
          // Hairs over skin: the card itself stays solid, and its thin edge takes the colour of the forehead (vPaint is the skin's).
          dye = mix(dye * textureLod(opSkin, vec2(${FOREHEAD_UV}), 3.).rgb * .72, brow.rgb * vec3(.052, .031, .022), smoothstep(.15, .62, brow.a) * .86);
        }
        if (part == 9) dye = capLook(dye, vBind, vWear, ${near ? 'hairs * .00095' : '.004'});
        if (part == 11) { dye *= helmetLook(vBind, vWear, ${near ? 'hairs * .00095' : '.004'}); glint = shellShine; }
        ${near ? 'if (part == 10) { hideLook(vBind, hideFacing, hairs * .00095); dye = mix(dye, kitMain * .9, hideBand * step(1.5, vBadge.w)) * hideDye; }' : ''}
        diffuseColor.rgb = dye;`)
      .replace('#include <normal_fragment_maps>', near ? `#include <normal_fragment_maps>
        if (part < 2) {
          // The cloth's folds and seams, in the frame of its own texture (as three's perturbed normals).
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 a = cross(py, normal), b = cross(normal, px);
          vec3 T = a * wx.x + b * wy.x, B = a * wx.y + b * wy.y;
          float size = max(dot(T, T), dot(B, B));
          vec3 fold = mix(vec3(0., 0., 1.), textureGrad(opClothNormal, vWear, wx, wy).xyz * 2. - 1., part == 0 ? smoothstep(${FABRIC[0].toFixed(3)}, ${FABRIC[1].toFixed(3)}, vBind.y) : 1.);
          if (size > 0.) { float k = faceDirection / sqrt(size); normal = normalize(T * k * fold.x + B * k * fold.y + normal * fold.z); }
          opSmooth = normal;
          normal = foldedCloth(normal, -vViewPosition, vBind, vBindN, part, vBend, faceDirection);
          // An umpire's plain dark cloth shows every fold as a stripe of light, like silk: half of them is plenty.
          if (vBadge.w < .5) normal = normalize(mix(opSmooth, normal, .45)); else diffuseColor.rgb *= foldLight;
        } else if (part == 10) normal = hideNormal(normal, -vViewPosition, vBind, faceDirection);
        else if (part == 11) { hideSlope = shellSlope; normal = hideNormal(normal, -vViewPosition, vBind, faceDirection); }` : '#include <normal_fragment_maps>')
      .replace('#include <lights_lambert_pars_fragment>', near ? `#include <lights_lambert_pars_fragment>
        ${BLEED_GLSL}
        void RE_Direct_Coat(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
          float turned = dot(geometryNormal, directLight.direction);
          vec3 lit = opSkinned > .5 ? skinBleed(turned, 1.) : vec3(saturate(turned));
          reflectedLight.directDiffuse += lit * directLight.color * BRDF_Lambert(material.diffuseColor);
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Coat` : '#include <lights_lambert_pars_fragment>')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        vec3 upward = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        float open = .5 + .5 * dot(normal, upward);
        irradiance += mix(opGround, opSky, open) * ${night ? '2.5' : '1.75'} * shade;`)
      .replace('#include <opaque_fragment>', `
        // Skin lets a little warm light through; everything catches the sky along its edge.
        float edge = (1. - saturate(dot(${near ? 'part < 2 ? opSmooth : normal' : 'normal'}, normalize(vViewPosition)))) * keen; // cloth: of the body under its folds, or a crease at the knee lights up like tinsel
        // Every surface mirrors about 4 % of the sky or the grass. The tone curve takes that much off the dark end, so without it
        // navy cloth lost its grey and came out royal blue.
        outgoingLight += mix(opGround, opSky, open) * ${night ? '.026' : '.034'} * shade * keen;
        // Hair, black above all, shines with the sky, strand by strand.
        if (part == 5) outgoingLight += mix(opGround * .5, opSky, open) * (.030 + .10 * edge * edge) * glint;
        // The sky in a wet eye: the small light that makes it alive.
        if (part == 6) outgoingLight += opSky * .85 * pow(saturate(dot(normal, normalize(normalize(vViewPosition) + .75 * upward))), 90.);
        outgoingLight += (part == 3 ? dye * vec3(.075, .022, .012) : vec3(0.)) + opSky * (.07 * edge * edge * edge * open) * (.35 + dye);
        #if NUM_DIR_LIGHTS > 0
        {
          // The sun's own shine: hard and bright on steel, pads and boots, a soft sheen on skin, cloth and the matt shell of a helmet (a hard one
          // there was a white smudge). Then the thin
          // bright line it draws round whoever stands between it and the camera.
          vec3 toEye = normalize(vViewPosition), toSun = directionalLights[0].direction, halfway = normalize(toEye + toSun);
          float facing = dot(normal, toSun), gleam = saturate(dot(normal, halfway));
          vec3 gloss = part == 8 ? mix(vec3(26., .07, .05), vec3(60., .30, .05), smoothstep(.12, .38, dye.g)) : part == 4 ? vec3(40., .16, .04) : part == 3 ? vec3(21., .046 * keen, .036) : part == 5 ? vec3(13., .045, .035) : part == 6 ? vec3(60., .22, .03) : part == 10 ? vec3(18., .06, .045) : part == 11 ? vec3(120., .30, .06) : vec3(9., .014, .05);
          float sunlit = smoothstep(-.05, .25, facing);
          float line = edge * edge * edge * smoothstep(-.35, .45, facing);
          vec3 sun = directionalLights[0].color;
          #ifdef ROOF_SHADE
            sun *= roofShare;
          #endif
          if (part == 11) {
            // A lacquered shell: the sun in it small and bright with a wide glow, the sky over it and the grass below.
            float over = smoothstep(-.15, .45, dot(reflect(-toEye, normal), upward));
            outgoingLight += glint * (sun * .035 * pow(gleam, 11.) * sunlit + mix(opGround * .3, opSky, over) * (.022 + .30 * edge * edge * edge * edge) * shade);
          }
          outgoingLight += sun * (gloss.y * glint * pow(gleam, gloss.x) * sunlit + gloss.z * line * (.4 + 1.6 * dye));
        }
        #endif
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `one-piece-${near}-${night}`;
  return material;
}

/**
 * `source` keeps the character's groups; `materials` are the ones it is drawn with elsewhere, so a change of kit or skin
 * there shows here too (`refresh`).
 */
export function onePiece(source: THREE.BufferGeometry, materials: THREE.Material[], coat: THREE.MeshLambertMaterial): OnePiece {
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) geometry.setAttribute(key, source.attributes[key]);
  geometry.setIndex(source.index);
  const count = source.attributes.position.count;
  const colour = new THREE.BufferAttribute(new Uint8Array(count * 4), 4, true);
  geometry.setAttribute('opPaint', colour);
  const own = source.attributes.color, index = source.index!;
  const skin = materials.find(m => partOf(m.name) === 'skin') as THREE.MeshStandardMaterial | undefined;
  const last = new Float64Array(source.groups.length * 3).fill(NaN), tint = new THREE.Color();
  function refresh() {
    for (let i = 0; i < source.groups.length; i++) {
      const group = source.groups[i], m = materials[group.materialIndex ?? 0] as THREE.MeshStandardMaterial, part = partOf(m.name) ?? 'plain';
      const c = part === 'brows' && skin ? skin.color : m.color; // brows are drawn over the skin
      if (last[i * 3] === c.r && last[i * 3 + 1] === c.g && last[i * 3 + 2] === c.b) continue;
      last[i * 3] = c.r; last[i * 3 + 1] = c.g; last[i * 3 + 2] = c.b;
      tint.copy(c);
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
  return { geometry, material: coat, refresh };
}
