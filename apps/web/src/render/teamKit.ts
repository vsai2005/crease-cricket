/**
 * Limited-overs clothing: each side in its own colours, with a printed pattern, contrast sleeves, a stripe down the
 * trousers, and the player's name and number on the back. Everything is painted by the cloth's own shader from where a
 * point sits on the body in the bind pose (arms out along x, front towards +z), so it needs no texture per team and no
 * extra draw. Colours, names and pattern are original.
 */
import * as THREE from 'three';
import { foldMap, FOLDS_GLSL } from './clothFolds';
import { CLOTH_GLSL, CLOTH_PIXEL } from './clothMotion';
import { AWAY, HOME, type Team } from '../../../../packages/cricket/teams';
import { SLEEVE } from './sleeves';
import { FABRIC, HEM, WEAVE } from './untuck';

export type TeamSide = 'home' | 'away';
export interface TeamColours { main: string; side: string; trim: string; legs: string; pads: string; ink: string }
/** A side wears one colour from the collar to the boots, as teams do: shirt and trousers from one bolt, dark panels, thin piping. */
export const TEAM_COLOURS: Record<TeamSide, TeamColours> = {
  home: { main: '#1b3566', side: '#0b142d', trim: '#e0913a', legs: '#121f42', pads: '#0e1732', ink: '#f3f5fa' },
  away: { main: '#a11220', side: '#141829', trim: '#d9a53c', legs: '#1b2036', pads: '#171a2b', ink: '#f3f5fa' },
};
const TEAMS: Record<TeamSide, Team> = { home: HOME, away: AWAY };

/** The atlas is 6 x 6: names and numbers (home first), and under them the invented names a kit carries. */
export const CELLS = 6;
const PER_TEAM = 11;
/** Where those names lie: column, row, how many cells wide (all are one cell high). */
export const MARKS = { chest: [0, 4, 3], maker: [3, 4, 3], sleeve: [0, 5, 3], thigh: [3, 5, 3] } as const;

const WHITES_INK = '#1c2a4e'; // the number on whites

/** Names, numbers and sponsors of both sides, white on nothing: only the alpha is read. */
export function marksTexture(cell = 192): THREE.Texture {
  const size = CELLS * cell, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = c.strokeStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    [...HOME.players, ...AWAY.players].forEach((p, i) => {
      const x = (i % CELLS + .5) * cell, y = Math.floor(i / CELLS) * cell;
      c.font = `700 ${Math.round(cell * .19)}px "Barlow Condensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
      c.fillText(p.name, x, y + cell * .2, cell * .92);
      c.font = `800 ${Math.round(cell * .86)}px "Barlow Condensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
      c.fillText(String(p.number), x, y + cell * .9, cell * .86);
    });
    const at = ([col, row, wide]: readonly [number, number, number]) => ({ x: (col + wide / 2) * cell, y: row * cell, w: wide * cell });
    const chest = at(MARKS.chest), maker = at(MARKS.maker), sleeve = at(MARKS.sleeve), thigh = at(MARKS.thigh), font = (w: number, s: number, style = '') => { c.font = `${style} ${w} ${Math.round(cell * s)}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`; };
    font(800, .92, 'italic'); c.fillText('CREASE', chest.x, chest.y + cell * .82, chest.w * .95);
    // A maker's mark: three rising bars and its name.
    for (let k = 0; k < 3; k++) { c.beginPath(); const x = maker.x - maker.w * .44 + k * cell * .24, h = cell * (.34 + .2 * k); c.moveTo(x, maker.y + cell * .85); c.lineTo(x + cell * .13, maker.y + cell * .85); c.lineTo(x + cell * .13 + h * .42, maker.y + cell * .85 - h); c.lineTo(x + h * .42, maker.y + cell * .85 - h); c.fill(); }
    font(700, .66); c.fillText('KESTRO', maker.x + maker.w * .16, maker.y + cell * .82, maker.w * .62);
    // Sleeve: a plate with the letters cut out of it.
    c.beginPath(); c.roundRect(sleeve.x - sleeve.w * .47, sleeve.y + cell * .08, sleeve.w * .94, cell * .84, cell * .14); c.fill();
    c.globalCompositeOperation = 'destination-out'; font(800, .66); c.fillText('HORIZON', sleeve.x, sleeve.y + cell * .74, sleeve.w * .82); c.globalCompositeOperation = 'source-over';
    font(700, .74, 'italic'); c.fillText('PLAYFAIR', thigh.x, thigh.y + cell * .76, thigh.w * .92);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/** Where a player's name and number sit in the atlas: left, bottom (texture coordinates). */
export function marksCell(team: TeamSide, player: number): [number, number] {
  const i = (team === 'home' ? 0 : PER_TEAM) + player % PER_TEAM;
  return [i % CELLS / CELLS, 1 - (Math.floor(i / CELLS) + 1) / CELLS];
}

/** One player's paint. The objects are uniforms: changing a value recolours the player at once. */
export class KitPaint {
  readonly uniforms: Record<string, { value: unknown }>;
  private team: TeamSide = 'home';
  /** For players who share one material (onePiece.ts): 1 whites, 2 home colours, 3 away colours. 0 is no kit at all. */
  private dress = 1;
  constructor(marks: THREE.Texture, private player = 0) {
    this.uniforms = {
      kitMain: { value: new THREE.Color() }, kitSide: { value: new THREE.Color() }, kitTrim: { value: new THREE.Color() },
      kitLegs: { value: new THREE.Color() }, kitInk: { value: new THREE.Color() }, kitOn: { value: 0 },
      kitMarks: { value: marks }, kitCell: { value: new THREE.Vector3(0, 0, 1 / CELLS) }, kitFlip: { value: 1 },
    };
    this.wear('home', false);
  }
  /** Dress in a side's colours, or in whites with a navy number. */
  wear(team: TeamSide, coloured: boolean) {
    this.team = team;
    const c = TEAM_COLOURS[team], u = this.uniforms;
    (u.kitMain.value as THREE.Color).set(c.main); (u.kitSide.value as THREE.Color).set(c.side);
    (u.kitTrim.value as THREE.Color).set(c.trim); (u.kitLegs.value as THREE.Color).set(c.legs);
    (u.kitInk.value as THREE.Color).set(coloured ? c.ink : WHITES_INK);
    u.kitOn.value = coloured ? 1 : 0;
    this.dress = !coloured ? 1 : team === 'home' ? 2 : 3;
    this.number(this.player);
  }
  /** Who it is: the place in the side's list (teams.ts). */
  number(player: number) {
    this.player = player;
    const [x, y] = marksCell(this.team, player);
    (this.uniforms.kitCell.value as THREE.Vector3).set(x, y, 1 / CELLS);
  }
  /** A left-handed striker is drawn as a mirror picture: his name and number are written the other way round for that. */
  mirror(on: boolean) { this.uniforms.kitFlip.value = on ? -1 : 1; }
  /** Everything about this one player's shirt in four numbers: the corner of his name and number, which way round, and the dress. */
  badge(): readonly [x: number, y: number, flip: number, dress: number] {
    const { x, y } = this.uniforms.kitCell.value as THREE.Vector3;
    return [x, y, this.uniforms.kitFlip.value as number, this.dress];
  }
  get who() { return TEAMS[this.team].players[this.player % PER_TEAM]; }
}

/** `kitCloth(p, n, part)`: the dye at a point of the bind pose. part 0 shirt, 1 trousers, 2 collar and waistband. */
const KIT_PATTERN = /* glsl */`
uniform sampler2D kitMarks;
/** How the place on the body changes to the next pixel across and down. Set by \`kitSteps\` before any branch: names are read inside branches, and
 * there the chip guesses the size of a pixel wrongly along the edges, which drew thin lines on the cloth. */
vec3 kitPx, kitPy;
void kitSteps(vec3 p) { kitPx = dFdx(p); kitPy = dFdy(p); }
float kitBand(float d, float w) { float a = fwidth(d) + 1e-4; return 1. - smoothstep(w - a, w + a, abs(d)); }
/** The strip with the buttons, from the collar down the chest: dark, a stitched edge, two buttons. (Between the points of the collar a tongue of
 * the shirt's own colour hung out.) */
vec3 kitPlacket(vec3 c, vec3 p) {
  float ax = abs(p.x), low = p.y - 1.335, fine = fwidth(ax) + fwidth(p.y) + 1e-4; if (p.z < .02 || low < -.01 || ax > .06) return c;
  float wide = .0135 + .42 * max(0., p.y - 1.405), off = max(ax - wide, -low);
  c = mix(c, kitSide, 1. - smoothstep(-fine, fine, off));
  c *= 1. - .30 * (1. - smoothstep(.0007, .0007 + fine, abs(off + .0022))) * step(p.y, 1.43);
  float button = min(length(vec2(ax, p.y - 1.358)), length(vec2(ax, p.y - 1.396)));
  return mix(c, vec3(.50, .51, .53), .8 * (1. - smoothstep(.0036, .0036 + fine, button)));
}
/** The fabric was drawn for whites, with a badge, dark piping and a line of its own colour under the badge. Dyed cloth has other ones. */
vec3 kitWeave(vec3 picture) { return kitOn > .5 ? mix(${WEAVE}, picture, smoothstep(.45, .68, dot(picture, vec3(.3, .6, .1)))) : picture; }
/** Set before a collar is dyed: how far from its edge (decimetres), and whether it is one (collar.ts). */
vec2 kitEdge = vec2(1., 0.);
vec3 kitCloth(vec3 p, vec3 n, int part) {
  if (kitOn < .5) return vec3(1.);
  float ax = abs(p.x), front = p.z + .025;
  if (part == 2) {
    if (p.y < 1.14) return kitLegs * .82; // the waistband
    // The collar, with a line of piping inside its edge.
    return mix(kitSide * 1.25, kitTrim, .85 * kitBand(kitEdge.x - .055, .011) * step(.5, kitEdge.y));
  }
  if (part == 1) {
    // Trousers: a narrow dark panel down the outer seam with a line of piping. The leg was modelled leaning back, so its middle lies
    // further back below the knee.
    float seam = p.z + mix(.086, .012, smoothstep(.36, .70, p.y)), outer = step(.11, ax) * step(p.y, 1.02);
    vec3 c = mix(kitLegs, kitSide, .75 * kitBand(seam, .024) * outer);
    c = mix(c, kitTrim, kitBand(abs(seam) - .024, .0022) * outer);
    return c * mix(.42, 1., smoothstep(-.004, .075, ${HEM.toFixed(3)} - p.y)); // in the shadow of the shirt that hangs over them
  }
  // Shirt: deeper towards the hem, with a print in its own colour: wide chevrons, one tone apart, that fade out over the chest.
  vec3 c = kitMain * mix(.70, 1.04, smoothstep(1.0, 1.38, p.y));
  float chevron = (p.y - .55 * ax) * 13., ce = fwidth(chevron) + .06, tooth = abs(fract(chevron) - .5) * 2.;
  c *= 1. + .13 * (smoothstep(.5 - ce, .5 + ce, tooth) - .5) * smoothstep(1.38, 1.10, p.y) * (1. - smoothstep(.3, .9, ce));
  // A curved panel under each arm, widest at the hem, and a hair of piping along it.
  float torso = 1. - smoothstep(1.33, 1.37, p.y + max(0., ax - .2));
  float reach = .034 + .16 * max(0., 1.26 - p.y) * max(0., 1.26 - p.y) + .05 * max(0., 1.30 - p.y);
  c = mix(c, kitSide, (1. - smoothstep(reach - .002, reach + .001, abs(front))) * torso * step(.3, abs(n.x)));
  c = mix(c, kitTrim, kitBand(abs(front) - reach, .0016) * torso * step(.42, abs(n.x)));
  // Sleeves from the neck to under the arm in the dark colour; two stripes round the cuff.
  float raglan = p.y + 1.25 * ax - 1.625, ra = fwidth(raglan) + .001;
  c = mix(c, kitSide, smoothstep(-ra, ra, raglan) );
  c = mix(c, kitTrim, kitBand(raglan, .0017));
  float cuff = ${SLEEVE} - ax; c = mix(c, kitTrim, max(kitBand(cuff - .038, .0032), kitBand(cuff - .026, .0032)));
  c *= mix(.6, 1., smoothstep(0., .005, cuff)) * (1. - .34 * kitBand(cuff - .014, .0008));
  // The hem: a line of stitches a finger above the edge, and the edge itself.
  float hem = p.y - ${HEM.toFixed(3)};
  if (ax < .26) c *= (1. - .34 * kitBand(hem - .019, .0008)) * mix(.55, 1., smoothstep(.0, .006, hem));
  c = kitPlacket(c, p);
  // The shadow of the collar on the yoke under it.
  return c * (1. - .5 * smoothstep(.115, .080, length(vec2(p.x, p.z + .023))) * step(1.47, p.y));
}
/** White boots with the side's colours on them: the printed stripes, the cup round the heel, the edge of the sole. */
vec3 kitBoots(vec3 dye, vec3 p) {
  if (kitOn < .5) return dye;
  vec3 c = mix(kitMain * 1.15, dye, smoothstep(.04, .22, dot(dye, vec3(.3, .59, .11))));
  float sole = 1. - smoothstep(.016, .021, p.y), heel = smoothstep(-.112, -.126, p.z) * (1. - smoothstep(.070, .078, p.y));
  return mix(c, kitTrim, max(sole, .92 * heel));
}
/** The crest of the side: a shield edged in the second colour, with three stumps and a ball. \`c\`: from its middle (m), 28 by 34 mm; fine: a
 * pixel. Colour, and how much of it covers what is under it. */
vec4 kitCrest(vec2 c, float fine) {
  float low = clamp(-c.y / .0178, 0., 1.), wide = .0142 * (1. - pow(low, 2.3)), d = max(abs(c.x) - wide, abs(c.y + .0011) - .0167) ;
  float on = 1. - smoothstep(-fine, fine, d), field = 1. - smoothstep(-fine, fine, d + .0018);
  float stumps = max(min(abs(c.x), abs(abs(c.x) - .0042)) - .0011, max(c.y - .0035, -.0100 - c.y + 1.1 * abs(c.x) * .5)), ball = length(c - vec2(0., .0088)) - .0031;
  vec3 dye = mix(kitOn > .5 ? kitTrim : vec3(.55, .40, .14), kitOn > .5 ? kitSide * 1.3 : vec3(.012, .022, .06), field);
  return vec4(mix(dye, vec3(.78), (1. - smoothstep(-fine, fine, min(stumps, ball))) * field), on);
}
/** The crest on the left breast. */
vec4 kitBreast(vec3 p, vec3 n, int part) {
  vec2 c = (p.xy - vec2(.084, 1.342)) / 1.7; float fine = (length(kitPx.xy) + length(kitPy.xy)) * .3 + 1e-5;
  return part != 0 || n.z < .2 || p.z < .02 ? vec4(0.) : kitCrest(c, fine);
}
/** One of the names in the atlas (x, y, cells wide); q: from its middle, along the line and up (m); X, Y: which way those two run on the body. */
float kitStamp(vec2 q, vec3 X, vec3 Y, vec2 size, vec3 cell) {
  vec2 at = .5 + q / size, in_ = clamp(at, 0., 1.), k = vec2(cell.z, 1.) * ${(1 / CELLS).toFixed(5)};
  float ink = textureGrad(kitMarks, cell.xy * ${(1 / CELLS).toFixed(5)} + in_ * k, vec2(dot(kitPx, X), dot(kitPx, Y)) / size * k, vec2(dot(kitPy, X), dot(kitPy, Y)) / size * k).a;
  return ink * step(abs(at.x - .5), .499) * step(abs(at.y - .5), .499);
}
/** What is printed here (0..1): name and number across the shoulder blades, the sponsors on chest, sleeves and thigh. */
float kitMark(vec3 p, vec3 n, int part) {
  float side = p.x < 0. ? -1. : 1., ax = abs(p.x); vec3 across = vec3(kitFlip, 0., 0.), up = vec3(0., 1., 0.);
  if (part == 1) return p.y > .70 && n.z > .25 && p.x * kitFlip > 0. ? kitStamp(vec2(p.x * kitFlip - .108, p.y - .7925), across, up, vec2(.105, .035), vec3(${MARKS.thigh[0]}., ${CELLS - 1 - MARKS.thigh[1]}., ${MARKS.thigh[2]}.)) : 0.;
  if (part != 0) return 0.;
  if (ax > .235) return n.y > .25 ? kitStamp(vec2(-side * kitFlip * (p.z + .055), .328 - ax), vec3(0., 0., -side * kitFlip), vec3(-side, 0., 0.), vec2(.096, .032), vec3(${MARKS.sleeve[0]}., ${CELLS - 1 - MARKS.sleeve[1]}., ${MARKS.sleeve[2]}.)) : 0.; // seen with the arm hanging
  if (n.z > .2 && p.z > .02) return max(kitStamp(vec2(p.x * kitFlip, p.y - 1.2487), across, up, vec2(.262, .0873), vec3(${MARKS.chest[0]}., ${CELLS - 1 - MARKS.chest[1]}., ${MARKS.chest[2]}.)), kitStamp(vec2((p.x + .082) * kitFlip, p.y - 1.344), across, up, vec2(.072, .024), vec3(${MARKS.maker[0]}., ${CELLS - 1 - MARKS.maker[1]}., ${MARKS.maker[2]}.)));
  if (n.z > -.15 || p.z > -.06) return 0.;
  vec2 at = vec2(.155 - p.x * kitFlip, p.y - 1.125) / .31, in_ = clamp(at, 0., 1.);
  return textureGrad(kitMarks, kitCell.xy + in_ * kitCell.z, vec2(-kitPx.x * kitFlip, kitPx.y) / .31 * kitCell.z, vec2(-kitPy.x * kitFlip, kitPy.y) / .31 * kitCell.z).a * step(abs(at.x - .5), .499) * step(abs(at.y - .5), .499);
}
`;

/** One player's colours as uniforms of his own material. */
export const KIT_GLSL = `
uniform vec3 kitMain, kitSide, kitTrim, kitLegs, kitInk, kitCell;
uniform float kitOn, kitFlip;` + KIT_PATTERN;

/** The colours of both sides in one material: `kitDress(badge)` puts on those of the player being drawn. */
export const SHARED_KIT_GLSL = `
uniform vec3 kitDyes[11];
vec3 kitMain, kitSide, kitTrim, kitLegs, kitInk, kitCell;
float kitOn, kitFlip;` + KIT_PATTERN + `
void kitDress(vec4 badge) {
  int dress = int(badge.w + .5), side = dress == 3 ? 5 : 0;
  kitOn = dress > 1 ? 1. : 0.; kitFlip = badge.z; kitCell = vec3(badge.xy, ${(1 / CELLS).toFixed(4)});
  kitMain = kitDyes[side]; kitSide = kitDyes[side + 1]; kitTrim = kitDyes[side + 2]; kitLegs = kitDyes[side + 3];
  kitInk = kitDyes[dress > 1 ? side + 4 : 10];
}
`;
export const kitDyes = () => [...[TEAM_COLOURS.home, TEAM_COLOURS.away].flatMap(c => [c.main, c.side, c.trim, c.legs, c.ink]), WHITES_INK].map(c => new THREE.Color(c));

const PART = { shirt: 0, trousers: 1, collar: 2, boots: 3 } as const;
export type KitPart = keyof typeof PART;
export function kitPart(name: string): KitPart | null {
  return /KitWhite|TeamKit/.test(name) ? 'shirt' : /Trousers/.test(name) ? 'trousers' : /_Collar$/.test(name) ? 'collar' : /_Shoes$/.test(name) ? 'boots' : null;
}

/** How much of the picture of its fabric a shirt shows here: none on the part that hangs over the trousers (untuck.ts). */
const WOVEN = `smoothstep(${FABRIC[0].toFixed(3)}, ${FABRIC[1].toFixed(3)}, kitP.y)`;
/** Paint a cloth material (full-detail players: their fabric maps are near white). */
export function paintKit(material: THREE.MeshStandardMaterial, paint: KitPaint, part: KitPart, bones = 0) {
  const id = PART[part], loose = bones > 0 && id < 2;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, paint.uniforms);
    if (loose) {
      shader.uniforms.clothAt = { value: bones * 4 + CLOTH_PIXEL }; shader.uniforms.foldMap = foldMap;
      shader.vertexShader = 'uniform int clothAt;\n' + shader.vertexShader
        .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>' + CLOTH_GLSL)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 billow = clothMove(position, normal, ${id}, clothAt); objectNormal = clothTilt;`);
    }
    shader.vertexShader = `varying vec3 kitP, kitN;${id === 2 ? ' varying vec2 kitWear;' : ''}${loose ? ' varying float kitBend;' : ''}\n` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nkitP = position; kitN = normal;${id === 2 ? ' kitWear = uv;' : ''}${loose ? ' transformed += billow; kitBend = clothBend;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 kitP, kitN;${id === 2 ? ' varying vec2 kitWear;' : ''}${loose ? ' varying float kitBend;' : ''}\n` + KIT_GLSL + (loose ? FOLDS_GLSL : ''))
      .replace('#include <aomap_fragment>', id ? '#include <aomap_fragment>' : `float kitWoven = ${WOVEN};\n` + THREE.ShaderChunk.aomap_fragment.replaceAll('aoMapIntensity', '(aoMapIntensity * kitWoven)'))
      .replace('#include <normal_fragment_maps>', loose ? `${id ? '#include <normal_fragment_maps>' : `vec3 kitPlain = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(kitPlain, normal, ${WOVEN}));`}
        normal = foldedCloth(normal, -vViewPosition, kitP, kitN, ${id}, kitBend, faceDirection); diffuseColor.rgb *= foldLight;` : '#include <normal_fragment_maps>')
      .replace(id === 3 ? '#include <map_fragment>' : '#include <color_fragment>', id === 3 ? '#include <map_fragment>\ndiffuseColor.rgb = kitBoots(diffuseColor.rgb, kitP);' : `#include <color_fragment>
        kitSteps(kitP);
        ${id ? '' : `diffuseColor.rgb = diffuse * mix(${WEAVE}, kitWeave(diffuseColor.rgb / max(diffuse, vec3(.001))), ${WOVEN});`}
        ${id === 2 ? 'kitEdge = kitWear; ' : ''}diffuseColor.rgb *= kitCloth(kitP, kitN, ${id});${id < 2 ? `
        diffuseColor.rgb = mix(diffuseColor.rgb, kitInk * .86, .95 * kitMark(kitP, kitN, ${id}));${id ? '' : ' { vec4 crest = kitBreast(kitP, kitN, 0); diffuseColor.rgb = mix(diffuseColor.rgb, crest.rgb, crest.a); }'}
        if (!gl_FrontFacing) diffuseColor.rgb *= .25; // the inside of a sleeve or a hem` : ''}`);
  };
  material.customProgramCacheKey = () => 'team-kit-' + part + (loose ? '-loose' : '');
  material.needsUpdate = true;
}
