/**
 * Faces and hands up close, for both ways of drawing a player (characterMaterials.ts and onePiece.ts). Everything is placed
 * in the bind pose of the one body all players share, in metres: stubble along the jaw, colour in the cheeks, ears and lips,
 * shade in the eye sockets, pale palms, creases over the finger joints and finger nails.
 */
import { NECK_LIFT } from './kitFit';

/** Finger ends in the bind pose, the hand lying flat along +x with its back up (y): tip x, z, and how the finger leans in z. */
export const NAILS: readonly (readonly [x: number, z: number, lean: number])[] = [
  [.9005, -.0083, -.013], [.9080, -.0344, -.023], [.8995, -.0590, .003], [.8760, -.0842, -.033], [.8172, .0342, .48],
];
/**
 * Heights in the face (m), read from the profile of the four modelled heads (they agree within 2 mm): the line between the lips, the edges of
 * the lips, the fold under them, where the nose meets the upper lip. Everything used to be painted 12 mm higher than the face has it.
 */
export const FACE = { mouth: 1.554, upper: 1.5637, lower: 1.5428, fold: 1.5385, nose: 1.5715, eyes: 1.6250 } as const;
/** A place on the forehead in the picture of the skin, the same on every head. */
export const FOREHEAD_UV = '.240, .500';
const glsl = (v: number) => v.toFixed(4);

export const FACE_GLSL = /* glsl */`
float faceBeard, faceFlush, faceNail, faceOil, faceEar, faceInner, faceGrain;
const vec3 faceNails[5] = vec3[5](${NAILS.map(n => `vec3(${n.map(glsl).join(', ')})`).join(', ')});
/** dye: the skin as its picture has it; tint: this player's skin colour; p, n: place and normal in the bind pose;
    grain: how many hairs of the beard fall in a pixel (taken outside any branch, it needs derivatives). */
vec3 faceTone(vec3 dye, vec3 tint, vec3 p, vec3 n, float stubble, float grain) {
  p.y -= ${glsl(NECK_LIFT)} * smoothstep(1.455, ${glsl(1.512 + NECK_LIFT)}, p.y) * step(abs(p.x), .25); // the head as it was modelled, before kitFit.ts gave it a longer neck
  vec3 sp = vec3(abs(p.x), p.yz);
  faceBeard = faceFlush = faceNail = faceOil = faceEar = faceInner = 0.;
  dye.gb = max(dye.gb, dye.r * vec2(.27, .15)); // the picture has pure red in the ear holes, which sparkled
  // Hairs of the beard: a short stroke, lying downwards, in most cells of a bent grid (round dots looked printed).
  vec3 hair = vec3(p.x * 1150. + p.y * 230., p.y * 430., p.z * 1150. - p.y * 210.) + .8 * sin(p.yzx * 610.), root = floor(hair);
  float each_ = fract(sin(dot(root, vec3(41.3, 73.7, 19.1))) * 43758.54), dot_ = 1. - smoothstep(.22, .62, length(hair - root - .5));
  float speck = mix(.22, .5 + .9 * each_, dot_), resolved = 1. - smoothstep(.6, 1.6, grain);
  float mottle = sin(p.x * 310. + 1.3 * sin(p.z * 220.)) * sin(p.y * 270. + 1.7 * sin(p.x * 190.)) * sin(p.z * 330.);
  dye *= 1. + (.05 * mottle + .05 * (speck - .5)) * resolved;
  faceGrain = 1. + (.35 * mottle + .30 * (speck - .6)) * resolved; // skin does not shine evenly
  if (sp.x > .3) {
    if (sp.x < .66) return dye;
    float hand = smoothstep(.66, .70, sp.x), palm = hand * (1. - smoothstep(-.35, .15, n.y));
    dye = mix(dye, dye * .72 + vec3(.115, .062, .046), palm); // palms hardly tan
    float back_ = hand * smoothstep(.1, .5, n.y);
    for (int i = 0; i < 5; i++) {
      vec3 f = faceNails[i]; // tip x, tip z, lean
      float along = f.x - sp.x, across = sp.z - (f.y - f.z * along);
      if (along < -.004 || along > .075 || abs(across) > .0095) continue;
      vec2 nail = vec2((along - .0075) / .0062, across / .0046);
      float on = back_ * (1. - smoothstep(.72, 1.05, dot(nail, nail)));
      faceNail = max(faceNail, on);
      // Two joints, each with a few fine creases.
      if (i < 4) for (int j = 0; j < 2; j++) {
        float d = along - (j == 0 ? .024 : .047);
        dye *= 1. - .30 * back_ * exp(-d * d * 60000.) * (.6 + .4 * sin(d * 5200.)) * (1. - smoothstep(.006, .0095, abs(across)));
      }
    }
    dye = mix(dye, dye * .55 + vec3(.24, .135, .115), .8 * faceNail);
    return dye;
  }
  float cheek = smoothstep(.014, .058, sp.x);
  float lip = 1. - smoothstep(.0085, .0125, abs(sp.y - ${glsl(FACE.mouth)}));
  // Where a beard grows: along the jaw from the ear, up to a line that runs from there down to the corner of the mouth; on the chin below the lower lip;
  // over the upper lip; and beside the mouth, where the two meet. (It went up to the cheekbones: a smear.)
  float rough = .5 * sin(p.x * 830. + 2. * sin(p.y * 510.)) * sin(p.y * 640. + 1.7 * sin(p.z * 420.)) + .25 * sin(p.z * 910. + p.y * 700.);
  float top = mix(${glsl(FACE.fold)}, ${glsl(FACE.mouth)} + .003 + .043 * smoothstep(.084, .010, sp.z), smoothstep(.016, .031, sp.x)) + .0020 * rough;
  float corner = smoothstep(.021, .027, sp.x) * (1. - smoothstep(.034, .041, sp.x)) * (1. - smoothstep(${glsl(FACE.mouth + .006)}, ${glsl(FACE.mouth + .014)}, sp.y));
  float upper = (1. - smoothstep(.027, .036, sp.x)) * (1. - smoothstep(.0026, mix(.0056, .0046, smoothstep(.004, .028, sp.x)), abs(sp.y - ${glsl((FACE.nose + FACE.upper) / 2 + .0004)} + .36 * max(0., sp.x - .010)) + .0010 * rough));
  float side_ = smoothstep(-.006, .014, sp.z), under_ = smoothstep(1.505, 1.528, sp.y), bare = 1. - lip * (1. - smoothstep(.017, .027, sp.x));
  float grows = max(max(1. - smoothstep(top - .010, top + .009, sp.y), .8 * corner), .8 * upper) * side_ * under_ * bare;
  faceBeard = min(stubble, 1.) * grows;
  // Up to 1 it is stubble. From 1 to 2 it grows into a trimmed beard: nearly black, with an edge along the cheek, thinner under the lip.
  float grown = clamp(stubble - 1., 0., 1.);
  dye *= mix(vec3(1.), vec3(.54, .59, .63), faceBeard * (1. + (speck - .5) * resolved));
  if (grown > 0.) {
    // Thick on the chin and along the bone of the jaw, over the lip and down beside the mouth; it thins out up the cheek, and its edge is rough.
    float jawed = 1. - smoothstep(top - .006, top + .004, sp.y);
    // Before the ear it runs up into the hair.
    float burn = .85 * smoothstep(.058, .064, sp.x) * smoothstep(.002, .010, sp.z) * (1. - smoothstep(.026, .036, sp.z)) * (1. - smoothstep(1.625, 1.645, sp.y)) * smoothstep(1.56, 1.58, sp.y);
    float full = max(max(max(jawed, .9 * corner), upper) * side_ * under_ * bare, burn) * grown;
    full *= 1. - .35 * (1. - smoothstep(.0, .006, abs(sp.y - ${glsl(FACE.fold + .001)}))) * (1. - smoothstep(.008, .016, sp.x)); // thinner in the fold under the lower lip
    vec3 hairs = vec3(.020, .0145, .012) * (.55 + 1.1 * mix(.5, speck, resolved)) + .05 * dye;
    faceBeard = max(faceBeard, full);
    dye = mix(dye, hairs, full * mix(.90, .70 + .30 * dot_, resolved) * (.80 + .20 * (1. - smoothstep(top - .03, top, sp.y))));
  }
  faceFlush = smoothstep(.73, .84, sp.x) + cheek * smoothstep(.055, .088, sp.z) * (1. - smoothstep(.008, .031, abs(sp.y - 1.6)));
  dye *= mix(vec3(1.), vec3(1.06, .93, .89), faceFlush);
  float ear = smoothstep(.064, .079, sp.x) * (1. - smoothstep(.022, .046, abs(sp.z - .01))) * smoothstep(1.55, 1.58, sp.y) * (1. - smoothstep(1.62, 1.65, sp.y));
  dye *= mix(vec3(1.), vec3(1.12, .79, .71), ear);
  faceEar = ear;
  // Lips with an edge: the upper one bowed, the lower one fuller, and the dark line where they meet. (As a soft band they were a muzzle.)
  float wide_ = 1. - min(1., sp.x * sp.x / (.0262 * .0262)), bow = ${glsl(FACE.mouth)} + ${glsl(FACE.upper - FACE.mouth)} * sqrt(wide_) * (1. - .16 * exp(-sp.x * sp.x / .000012)), full_ = ${glsl(FACE.mouth)} - ${glsl(FACE.mouth - FACE.lower)} * pow(wide_, .62);
  float mouth = smoothstep(bow + .0014, bow - .0008, sp.y) * smoothstep(full_ - .0016, full_ + .0010, sp.y) * step(.0001, wide_) * smoothstep(.075, .09, sp.z);
  dye *= mix(vec3(1.), vec3(.86, .72, .71), mouth) * (1. - .45 * mouth * (1. - smoothstep(.0006, .0019, abs(sp.y - ${glsl(FACE.mouth)})))); // darker than the skin round them: paler ones looked made up
  // With fewer triangles the closed lips let slivers of the teeth through: whatever is pale there takes the colour of the lips.
  float around = (1. - smoothstep(.0045, .0085, sp.y - ${glsl(FACE.mouth)})) * (1. - smoothstep(.0105, .0140, ${glsl(FACE.mouth)} - sp.y)) * (1. - smoothstep(.026, .031, sp.x)) * smoothstep(.05, .065, sp.z);
  float pale = 1. - smoothstep(.30, .45, (dye.r - dye.b) / max(dye.r, .001));
  dye = mix(dye, tint * vec3(.46, .27, .25), around * pale);
  // The wet inner side of the lower lip faces the sky: a white line through the mouth. It lies in the dark between the lips.
  faceInner = exp(-pow((sp.y - ${glsl(FACE.mouth - .0010)}) / .0034, 2.)) * (1. - smoothstep(.022, .029, sp.x)) * smoothstep(.055, .070, sp.z) * smoothstep(.0, .45, n.y);
  dye *= 1. - .50 * faceInner;
  // The forehead is a little yellower, the middle of the face a little redder: the blood lies nearer the surface there.
  float front = smoothstep(.045, .085, sp.z);
  dye *= mix(vec3(1.), vec3(1.03, 1.0, .93), front * smoothstep(1.645, 1.67, sp.y));
  float nose = (1. - smoothstep(.008, .02, sp.x)) * smoothstep(${glsl(FACE.nose)}, 1.584, sp.y) * (1. - smoothstep(1.625, 1.645, sp.y)) * smoothstep(.088, .106, sp.z);
  dye *= mix(vec3(1.), vec3(1.03, .96, .94), nose);
  // It shines where it is oily: forehead, nose, the top of the cheeks, the lips.
  float brow = (1. - smoothstep(.02, .05, sp.x)) * smoothstep(1.65, 1.67, sp.y) * front;
  float bone = (1. - smoothstep(.006, .016, length(vec2(sp.x - .047, (sp.y - 1.607) * 1.3)))) * front;
  faceOil = max(max(.30 * brow, .8 * nose), max(.5 * bone, .5 * mouth));
  // Shade where little of the sky gets in: beside and under the nose, under the lower lip, under the chin.
  float nook = exp(-dot((vec3(sp.x - .011, sp.y - 1.5765, 0.)) * vec3(150., 230., 0.), (vec3(sp.x - .011, sp.y - 1.5765, 0.)) * vec3(150., 230., 0.))) * front;
  nook = max(nook, .50 * exp(-pow((sp.y - ${glsl(FACE.fold)}) * 210., 2.) - pow(sp.x * 48., 2.)) * front);
  nook = max(nook, .6 * smoothstep(-.35, -.85, n.y) * (1. - smoothstep(1.53, 1.56, sp.y)));
  float socket = length((sp.xy - vec2(.032, ${glsl(FACE.eyes)})) / vec2(.024, .0135));
  return dye * (1. - .36 * (1. - smoothstep(.55, 1.45, socket)) * smoothstep(.07, .095, sp.z)) * (1. - nook * vec3(.42, .50, .52));
}
`;

/** Small bumps of the skin, as far as the picture can show them. at: view position, p: place in the bind pose, dx and dy: its steps to the next pixels. */
export const PORES_GLSL = /* glsl */`
float poreNoise(vec3 q) {
  vec3 i = floor(q), f = q - i; f = f * f * (3. - 2. * f);
  vec4 a = vec4(0., 57., 113., 170.) + dot(i, vec3(1., 57., 113.));
  vec4 low = mix(fract(sin(a) * 43758.5453), fract(sin(a + 1.) * 43758.5453), f.x);
  vec2 deep = mix(low.xz, low.yw, f.y);
  return mix(deep.x, deep.y, f.z);
}
vec3 poreNormal(vec3 n, vec3 at, vec3 p, vec3 dx, vec3 dy, float strength, float facing) {
  float step_ = max(length(dx), length(dy));
  vec2 slope = vec2(0.);
  float wide = strength * (1. - smoothstep(.0009, .0022, step_)), fine = strength * (1. - smoothstep(.0003, .0008, step_));
  if (wide > 0.) { float h = poreNoise(p * 330.); slope += vec2(poreNoise((p + dx) * 330.) - h, poreNoise((p + dy) * 330.) - h) * .00042 * wide; }
  if (fine > 0.) { float h = poreNoise(p * 1050.); slope += vec2(poreNoise((p + dx) * 1050.) - h, poreNoise((p + dy) * 1050.) - h) * .00016 * fine; }
  vec3 sx = dFdx(at), sy = dFdy(at), r1 = cross(sy, n), r2 = cross(n, sx);
  float size = dot(sx, r1) * facing;
  return normalize(abs(size) * n - sign(size) * (slope.x * r1 + slope.y * r2));
}
`;

/**
 * Light that goes into skin and comes out again a little further on, red furthest: where a face turns away from the lamp it does not
 * stop at a line, it fades through red (after Penner's pre-integrated skin, SIGGRAPH 2011, by formula in place of his table).
 * turned: normal towards light; returns what to use for it, colour by colour.
 */
export const BLEED_GLSL = /* glsl */`
vec3 skinBleed(float turned, float curve) {
  vec3 far = curve * vec3(.46, .17, .09), soft = clamp((turned + far) / (1. + far), 0., 1.);
  return soft * mix(vec3(1.), soft, far);
}
`;

/**
 * An eye, painted by angle on the ball: every model has the same two, looking straight ahead in the bind pose, so the normal there says how
 * far from the pupil a place is. White that is never quite white, redder in the corners; a dark ring round a brown iris with its fibres; the
 * shade of the lid across the top.
 */
export const EYE_GLSL = /* glsl */`
float eyeIris;
vec3 eyeLook(vec3 p, vec3 n) {
  n = normalize(n);
  vec2 at = vec2(n.x, n.y) - vec2(0., EYE_UP);
  float r = n.z > 0. ? length(at) : 1., turn = atan(at.y, at.x), soft = max(fwidth(r), .012);
  float fibre = .5 + .25 * sin(turn * 41. + 2.6 * sin(turn * 9.)) + .25 * sin(turn * 23. + 1.7 * sin(turn * 5. + 1.));
  vec3 brown = mix(vec3(.018, .007, .004), vec3(.060, .023, .009), smoothstep(.13, .33, r) * (.4 + .6 * fibre));
  brown *= 1. + .55 * smoothstep(.1, -.35, at.y); // the light from above gathers on the lower side
  brown *= 1. - .8 * smoothstep(.31, .43, r);
  brown = mix(vec3(.004), brown, smoothstep(.145 - soft, .145 + soft, r));
  vec3 white = mix(vec3(.36, .335, .315), vec3(.29, .15, .12), smoothstep(.45, .95, abs(n.x)));
  eyeIris = 1. - smoothstep(.43 - soft, .43 + soft, r);
  float lid = (1. - .80 * smoothstep(-.02, .50, n.y)) * (1. - .28 * smoothstep(.25, .75, -n.y)) * (1. - .4 * smoothstep(.45, .95, abs(n.x)));
  return mix(white, brown, eyeIris) * lid;
}
`.replace('EYE_UP', '0.');
