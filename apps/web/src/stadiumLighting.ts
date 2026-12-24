import { CustomToneMapping, ShaderChunk, type ToneMapping } from 'three';
import type { CamState } from './cameraDirector';

/** Graphics V3 step 3: the sun's shadow box per camera state (half span in metres, centre along the pitch, +z toward the
 * striker). CSM was measured out (one 4096 pass already costs 6.6 ms on an Intel UHD; cascades re-draw the casters per
 * cascade), so the single map is kept tight instead: batting views cover the bowler at release (z -10.6), the striker
 * (9.5) and a keeper standing up (13.6) at +7 % texel density; wide views cover every shadow-casting player. */
export function shadowFrame(state: CamState): { halfSpan: number; centerZ: number } {
  return state === 'batting' || state === 'delivery' || state === 'wicket' || state === 'lobby' ? { halfSpan: 13, centerZ: 2 } : { halfSpan: 26, centerZ: 0 };
}

export function shadowHalfSpan(state: CamState) {
  return shadowFrame(state).halfSpan;
}

/** Scene props too small to need a sun shadow (their own shading / contact shadow is enough). */
export const NO_SHADOW_PROPS = /^(PitchMarker|PitchMarkerRing|PitchMarkerFill|BigScreen|HandBall|BallStreak)$/;

/** Edge smoothing of the plain renderer. Webcam play has it too: with a person's swing as the picture, the pose rate was the
 * same with it (16.4 and 14.3 a second) as without (11.8 and 13.7). It goes with the crowd at the last step (`short`). */
export function stadiumMSAA(quality: string, short: boolean, requested: boolean) {
  return quality !== 'low' && !short && requested;
}

/** Keep exposure and the stadium light balance shared between the composer and direct renderer. */
export const STADIUM_EXPOSURE = 0.96;

/** Graphics V2 (stadium-pitch-ball plan, part 4): tone mapping for both the direct renderer and the post chain.
 * Neutral (Khronos PBR Neutral) keeps true hues; AgX (Graphics V3) is flatter; ACES is punchier but drifts greens
 * toward yellow. `?tm=agx|aces|neutral` overrides it for comparisons. */
export type ToneCurve = 'neutral' | 'agx' | 'aces';
export const TONE_EXPOSURE: Record<ToneCurve, number> = { neutral: 1.0, agx: STADIUM_EXPOSURE, aces: 0.9 };
export function toneCurve(search = typeof location === 'undefined' ? '' : location.search): ToneCurve {
  const q = new URLSearchParams(search).get('tm');
  return q === 'agx' || q === 'aces' || q === 'neutral' ? q : DEFAULT_TONE;
}
export const DEFAULT_TONE: ToneCurve = 'neutral';
/** Broadcast grade: an S-curve (darks down, lights up), colours at about the strength a camera records (15 % more was
 * candy-coloured: lime grass, orange and blue shirts that glowed), and film's split of cool shadows and warm lights. The
 * post chain applies it as a LUT (postfx.ts gradeLut); Performance has no post chain, so its tone mapping does the same. */
export const GRADE = { curve: 0.17, saturation: 0.96, split: 0.075 } as const;
/** How much warmer (above 0) or cooler a tone of this brightness is drawn. Black, white and mid grey stay put. */
export const splitTone = (l: number) => GRADE.split * 4 * l * (1 - l) * (l - .48);
/** Neutral tone mapping followed by GRADE, for direct rendering. Used by materials only (the post chain has its own). */
export function gradedNeutral(): ToneMapping {
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
vec3 CustomToneMapping( vec3 color ) {
  vec3 c = pow( clamp( NeutralToneMapping( color ), 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
  c -= ${GRADE.curve.toFixed(3)} * c * ( 1.0 - c ) * ( 1.0 - 2.0 * c );
  c = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, ${GRADE.saturation.toFixed(3)} );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), warm = ${(GRADE.split * 4).toFixed(3)} * l * ( 1.0 - l ) * ( l - 0.48 );
  c += vec3( warm, warm * 0.25, - warm );
  return pow( clamp( c, 0.0, 1.0 ), vec3( 2.2 ) );
}`);
  return CustomToneMapping;
}
/** Where the key light stands, from the pitch. Premium graphics: it was behind the bowler, so the batting camera saw every
 * player from the shaded side. Real pitches run roughly north to south with the sun to one side. Here it is over the off
 * side, a little behind the batting camera. */
export const SUN_POSITION = { day: [30, 33, 15], dusk: [30, 48, 15], night: [30, 48, 15] } as const;
export const DIRECTIONAL_LIGHT = {
  // Sun and sky in about the ratio of a clear afternoon (it was close to equal, which flattened faces and cloth). The fill
  // follows the camera (stadium.ts) and only lifts the faces that look away from the sun.
  // 24 December: beside pictures of television and of the big games ours was still lit from everywhere, and nothing had a dark side.
  day: { key: 5.0, fill: 0.26 },
  // The playing area under floodlights is the brightest thing in the ground, and even all over: television asks for 1,000
  // lux and more on the players from every side (Free TV Australia OP-31). The stands stay much darker.
  night: { key: 3.1, fill: 2.9 },
  // The lamps have just come on, and the sky still gives a third of the light: long shadows are gone, colours are at their warmest.
  dusk: { key: 2.35, fill: 2.05 },
} as const;

/** By day, in close-ups and on the front page, the camera's soft light becomes a photographer's reflector: so many times as strong, so far beside
 * the camera and above it (m). */
export const PORTRAIT = { more: 4.2, aside: 2.4, up: 1.3 } as const;

/** The HDRI provides ambient colour, with a broad hemisphere fill for shaded seating and players. */
export const AMBIENT = {
  // Graphics V2: the old exponential fog lifted every shadow toward light grey; without it, sky fill must keep whites
  // white in shade (the batting and broadcast cameras often look toward the sun).
  // Premium graphics: the sun no longer faces the batting camera, so the sky fill can drop to a natural level.
  day: { environment: 0.52, hemisphere: 0.10 },
  night: { environment: 0.5, hemisphere: 0.62 },
  dusk: { environment: 1.05, hemisphere: 0.46 },
} as const;

/** Graphics V3 step 9: sky backdrop brightness (scene.backgroundIntensity). Night is a dark sky under floodlights;
 * the environment lighting keeps AMBIENT's intensity. */
export const SKY_BACKGROUND = { day: 0.9, dusk: 0.8, night: 0.2 } as const;
/** Where the brightest part of the evening sky stands, seen from the middle (x, z): behind the bowler, a little to the side, over the roof in front of
 * the batter. By day and by night the sky is turned to the key light. */
export const SUNSET = [-0.45, -1] as const;
/** How much of the floodlight falls on the stands. */
export const STANDS_AT_NIGHT = 0.26;
/** Haze between the camera and the far stands: about 7 % at the seats behind the bowler, 15 % at the back of the ground, and
 * none on the field in front of the rope. Without any, the far side was as black and sharp as the batter's helmet and the
 * ground had no depth. (An early version put 11-24 % grey on the outfield: too much.) */
export const STADIUM_FOG = { day: { near: 72, far: 620 }, dusk: { near: 76, far: 760 }, night: { near: 80, far: 900 } } as const;

/** The air on Balanced and Ultra, where it is lit by the sun or the floodlights (render/airLight.ts) and the plain haze above is
 * left out: about a tenth of the light is lost on the way across the ground. */
export const AIR = {
  day: { thickness: .0007, sunlight: '#ffe9cb', sun: .8, sky: '#a9c0e2', shade: .42, lamplight: '#ffffff', lamps: 0 },
  dusk: { thickness: .0010, sunlight: '#000000', sun: 0, sky: '#b58a94', shade: .20, lamplight: '#ffe6d2', lamps: 460 },
  night: { thickness: .0011, sunlight: '#000000', sun: 0, sky: '#6f8cc4', shade: .10, lamplight: '#dfe8ff', lamps: 760 },
} as const;

/** Keep bloom concentrated at the floodlight lenses. */
export const FLOODLIGHT_EMISSIVE = { day: 0.12, dusk: 7, night: 7 } as const;

/**
 * Azimuth (radians, three.js equirect convention: atan2(z, x)) of the brightest texel above the horizon of an RGBA
 * equirectangular sky (half floats as three's HDRLoader gives them, or floats). Returns null for an empty image.
 */
export function skyPeakAzimuth(data: ArrayLike<number>, width: number, height: number, halfFloat: (v: number) => number = v => v): number | null {
  let best = -1, bestX = -1;
  for (let y = 0; y < Math.floor(height / 2); y++) for (let x = 0; x < width; x++) {
    const o = 4 * (y * width + x);
    const l = 0.2126 * halfFloat(data[o]) + 0.7152 * halfFloat(data[o + 1]) + 0.0722 * halfFloat(data[o + 2]);
    if (l > best) { best = l; bestX = x; }
  }
  return bestX < 0 ? null : ((bestX + 0.5) / width - 0.5) * Math.PI * 2;
}

/** Y rotation (scene.backgroundRotation / environmentRotation) that puts the sky's peak at the key light's azimuth.
 * three.js samples the sky at R^T * direction, so a sky feature at azimuth p appears at p - yaw. */
export function skyYawToKey(peakAzimuth: number, keyAzimuth: number): number {
  const d = peakAzimuth - keyAzimuth;
  return Math.atan2(Math.sin(d), Math.cos(d));
}
