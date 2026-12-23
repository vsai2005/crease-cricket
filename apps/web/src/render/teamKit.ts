/**
 * Limited-overs clothing: each side in its own colours, with a printed pattern, contrast sleeves, a stripe down the
 * trousers, and the player's name and number on the back. Everything is painted by the cloth's own shader from where a
 * point sits on the body in the bind pose (arms out along x, front towards +z), so it needs no texture per team and no
 * extra draw. Colours, names and pattern are original.
 */
import * as THREE from 'three';
import { AWAY, HOME, type Team } from '../../../../packages/cricket/teams';

export type TeamSide = 'home' | 'away';
export interface TeamColours { main: string; side: string; trim: string; legs: string; pads: string; ink: string }
export const TEAM_COLOURS: Record<TeamSide, TeamColours> = {
  home: { main: '#1f55c4', side: '#12265e', trim: '#5fd0f2', legs: '#1b46a6', pads: '#3f74e0', ink: '#ffffff' },
  away: { main: '#f0601c', side: '#1c2440', trim: '#ffc247', legs: '#1c2440', pads: '#4a5578', ink: '#ffffff' },
};
const TEAMS: Record<TeamSide, Team> = { home: HOME, away: AWAY };

const CELLS = 5, PER_TEAM = 11; // the atlas is 5 x 5 names and numbers, home first

/** Names and numbers of both sides, white on nothing: only the alpha is read. */
export function marksTexture(cell = 192): THREE.Texture {
  const size = CELLS * cell, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    [...HOME.players, ...AWAY.players].forEach((p, i) => {
      const x = (i % CELLS + .5) * cell, y = Math.floor(i / CELLS) * cell;
      c.font = `700 ${Math.round(cell * .2)}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
      c.fillText(p.name, x, y + cell * .24, cell * .92);
      c.font = `900 ${Math.round(cell * .74)}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
      c.fillText(String(p.number), x, y + cell * .9, cell * .8);
    });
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
    (u.kitInk.value as THREE.Color).set(coloured ? c.ink : '#1c2a4e');
    u.kitOn.value = coloured ? 1 : 0;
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
  get who() { return TEAMS[this.team].players[this.player % PER_TEAM]; }
}

/** `kitCloth(p, n, part)`: the dye at a point of the bind pose. part 0 shirt, 1 trousers, 2 collar and waistband. */
export const KIT_GLSL = /* glsl */`
uniform vec3 kitMain, kitSide, kitTrim, kitLegs, kitInk, kitCell;
uniform float kitOn, kitFlip;
uniform sampler2D kitMarks;
float kitBand(float d, float w) { float a = fwidth(d) + 1e-4; return 1. - smoothstep(w - a, w + a, abs(d)); }
vec3 kitCloth(vec3 p, vec3 n, int part) {
  if (kitOn < .5) return vec3(1.);
  float ax = abs(p.x), front = p.z + .025;
  if (part == 2) return p.y < 1.14 ? kitLegs : kitSide * 1.5;
  if (part == 1) {
    // Trousers: a stripe down the outer seam.
    float stripe = kitBand(p.z + .035, .014) * step(.55, n.x * sign(p.x)) * step(p.y, 1.02);
    return mix(kitLegs, kitTrim, stripe);
  }
  // Shirt: darker towards the hem, with slashes rising out of it.
  vec3 c = kitMain * mix(.66, 1.06, smoothstep(1.0, 1.36, p.y));
  float lean = (p.y + .62 * p.x * sign(front)) * 23., edge = fwidth(lean) + .02;
  float saw = abs(fract(lean) - .5) * 2.;
  float width = .16 + .62 * smoothstep(1.30, 1.02, p.y);
  float slash = smoothstep(1. - width - edge, 1. - width + edge, saw) * smoothstep(1.34, 1.20, p.y) * (1. - smoothstep(.35, 1.2, edge));
  c = mix(c, kitSide, .62 * slash);
  // Side panels under the arms, edged with the trim colour.
  float torso = 1. - smoothstep(1.33, 1.37, p.y + max(0., ax - .2));
  float reach = .030 + .10 * max(0., 1.30 - p.y);
  c = mix(c, kitTrim, kitBand(abs(front) - reach, .004) * torso * step(.55, abs(n.x)));
  c = mix(c, kitSide, (1. - smoothstep(reach - .003, reach, abs(front))) * torso * step(.35, abs(n.x)));
  // Contrast sleeves from the neck to under the arm, piped, with a cuff.
  float raglan = p.y + 1.25 * ax - 1.625, ra = fwidth(raglan) + .001;
  float sleeve = smoothstep(-ra, ra, raglan);
  c = mix(c, kitSide, sleeve);
  c = mix(c, kitTrim, kitBand(raglan, .0045));
  c = mix(c, kitTrim, smoothstep(.412, .414, ax));
  return c;
}
/** Name and number across the shoulder blades (0..1). */
float kitMark(vec3 p, vec3 n) {
  vec2 at = vec2(.145 - p.x * kitFlip, p.y - 1.135) / .29;
  vec2 cell = clamp(at, 0., 1.);
  float ink = texture2D(kitMarks, kitCell.xy + cell * kitCell.z).a;
  return ink * step(n.z, -.15) * step(p.z, -.06) * step(abs(at.x - .5), .499) * step(abs(at.y - .5), .499);
}
`;

const PART = { shirt: 0, trousers: 1, collar: 2 } as const;
export type KitPart = keyof typeof PART;
export function kitPart(name: string): KitPart | null {
  return /KitWhite|TeamKit/.test(name) ? 'shirt' : /Trousers/.test(name) ? 'trousers' : /_Collar$/.test(name) ? 'collar' : null;
}

/** Paint a cloth material (full-detail players: their fabric maps are near white). */
export function paintKit(material: THREE.MeshStandardMaterial, paint: KitPaint, part: KitPart) {
  const id = PART[part];
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, paint.uniforms);
    shader.vertexShader = 'varying vec3 kitP, kitN;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nkitP = position; kitN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 kitP, kitN;\n' + KIT_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= kitCloth(kitP, kitN, ${id});${id === 0 ? `
        diffuseColor.rgb = mix(diffuseColor.rgb, kitInk * .86, .95 * kitMark(kitP, kitN));` : ''}`);
  };
  material.customProgramCacheKey = () => 'team-kit-' + part;
  material.needsUpdate = true;
}
