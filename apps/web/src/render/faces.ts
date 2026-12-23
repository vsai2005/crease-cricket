/**
 * Faces and hands up close, for both ways of drawing a player (characterMaterials.ts and onePiece.ts). Everything is placed
 * in the bind pose of the one body all players share, in metres: stubble along the jaw, colour in the cheeks, ears and lips,
 * shade in the eye sockets, pale palms, creases over the finger joints and finger nails.
 */
/** Finger ends in the bind pose, the hand lying flat along +x with its back up (y): tip x, z, and how the finger leans in z. */
export const NAILS: readonly (readonly [x: number, z: number, lean: number])[] = [
  [.9005, -.0083, -.013], [.9080, -.0344, -.023], [.8995, -.0590, .003], [.8760, -.0842, -.033], [.8172, .0342, .48],
];
/** A place on the forehead in the picture of the skin, the same on every head. */
export const FOREHEAD_UV = '.240, .500';
const glsl = (v: number) => v.toFixed(4);

export const FACE_GLSL = /* glsl */`
float faceBeard, faceFlush, faceNail;
const vec3 faceNails[5] = vec3[5](${NAILS.map(n => `vec3(${n.map(glsl).join(', ')})`).join(', ')});
/** dye: the skin as its picture has it; tint: this player's skin colour; p, n: place and normal in the bind pose;
    grain: how many hairs of the beard fall in a pixel (taken outside any branch, it needs derivatives). */
vec3 faceTone(vec3 dye, vec3 tint, vec3 p, vec3 n, float stubble, float grain) {
  vec3 sp = vec3(abs(p.x), p.yz);
  faceBeard = faceFlush = faceNail = 0.;
  dye.gb = max(dye.gb, dye.r * vec2(.27, .15)); // the picture has pure red in the ear holes, which sparkled
  float speck = fract(sin(dot(floor(p * 740.), vec3(41.3, 73.7, 19.1))) * 43758.54), resolved = 1. - smoothstep(.45, 1.4, grain);
  float mottle = sin(p.x * 310. + 1.3 * sin(p.z * 220.)) * sin(p.y * 270. + 1.7 * sin(p.x * 190.)) * sin(p.z * 330.);
  dye *= 1. + (.05 * mottle + .05 * (speck - .5)) * resolved;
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
  float jaw = smoothstep(1.515, 1.544, sp.y) * (1. - smoothstep(1.552, 1.576, sp.y - .036 * cheek));
  float lip = 1. - smoothstep(.002, .009, abs(sp.y - 1.566));
  float moustache = (1. - smoothstep(.019, .031, sp.x)) * (1. - smoothstep(.002, .007, abs(sp.y - 1.578)));
  faceBeard = stubble * max(jaw, moustache) * smoothstep(.016, .064, sp.z) * (1. - lip * (1. - smoothstep(.014, .026, sp.x)));
  dye *= mix(vec3(1.), vec3(.54, .59, .63), faceBeard * (1. + (speck - .5) * resolved));
  faceFlush = smoothstep(.73, .84, sp.x) + cheek * smoothstep(.055, .088, sp.z) * (1. - smoothstep(.008, .031, abs(sp.y - 1.6)));
  dye *= mix(vec3(1.), vec3(1.06, .93, .89), faceFlush);
  float ear = smoothstep(.064, .079, sp.x) * (1. - smoothstep(.022, .046, abs(sp.z - .01))) * smoothstep(1.55, 1.58, sp.y) * (1. - smoothstep(1.62, 1.65, sp.y));
  dye *= mix(vec3(1.), vec3(1.12, .79, .71), ear);
  float mouth = lip * (1. - smoothstep(.015, .031, sp.x)) * smoothstep(.075, .09, sp.z);
  dye *= mix(vec3(1.), vec3(.92, .66, .68), mouth);
  // With fewer triangles the closed lips let slivers of the teeth through: whatever is pale there takes the colour of the lips.
  float around = (1. - smoothstep(.010, .017, abs(sp.y - 1.565))) * (1. - smoothstep(.028, .038, sp.x)) * smoothstep(.05, .065, sp.z);
  float pale = 1. - smoothstep(.30, .45, (dye.r - dye.b) / max(dye.r, .001));
  dye = mix(dye, tint * vec3(.50, .27, .24), around * pale);
  float socket = length((sp.xy - vec2(.032, 1.628)) / vec2(.024, .012));
  return dye * (1. - .29 * (1. - smoothstep(.55, 1.45, socket)) * smoothstep(.07, .095, sp.z));
}
`;
