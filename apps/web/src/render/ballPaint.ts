/**
 * How the ball is drawn while it is small on the screen: a lit leather ball with its seam, in place of the flat disc with a
 * black outline and a yellow halo it used to be. Shared by the three places that draw it (the overlay of Performance, the
 * display pass and the effects chain), so it looks the same on every setting.
 *
 * What keeps it easy to follow is the light on it and a soft shade on whatever is behind it (`surround`: dark behind the
 * white ball, light behind the red one), not a line round it.
 */
export const BALL_PAINT_UNIFORMS = /* glsl */`
  uniform vec4 ball; // centre in CSS pixels, radius in CSS pixels, fade
  uniform float feather;
  uniform float glow; // how far the soft shade reaches outside the ball (CSS px)
  uniform vec2 smear; // CSS px from the ball back along its motion on the screen
  uniform vec3 leatherBase, leatherSpec, seamColour; // sRGB
  uniform vec4 surround; // sRGB and strength
  uniform vec3 ballLight, seamAxis; // directions as the camera sees them: to the light, and the axle of the seam
`;

export const BALL_PAINT = /* glsl */`
  /** Colour (sRGB, already multiplied by its cover) and cover of the ball at \`delta\` CSS px from its centre. */
  vec4 paintBall(vec2 delta) {
    float smearLength = dot(smear, smear);
    float along = smearLength > 0.0 ? clamp(dot(delta, smear) / smearLength, 0.0, 1.0) : 0.0;
    vec2 at = delta - smear * along;
    float r = length(at);
    float cover = 1.0 - smoothstep(ball.z - feather, ball.z + feather, r);
    float shade = 1.0 - smoothstep(ball.z * .72, ball.z + glow, r);
    shade *= shade * surround.a * (1.0 - .6 * along);
    if (cover <= 0.0 && shade <= 0.0) return vec4(0.0);

    vec2 flat_ = at / ball.z;
    vec3 n = vec3(flat_, sqrt(max(0.0, 1.0 - dot(flat_, flat_))));
    float facing = dot(n, ballLight);
    // Leather, lit from one side: a wide soft terminator, and never black in the shade (the turf lights it from below).
    float lit = smoothstep(-.7, .6, facing);
    // A ball only a few pixels wide keeps its brightness: shading and seam would only make it greyer there.
    float tiny = 1.0 - smoothstep(3.4, 6.5, ball.z);
    vec3 leather = leatherBase * mix(mix(.56, .88, tiny), 1.0, lit) * mix(mix(.86, 1.0, tiny), 1.0, smoothstep(0.0, .5, n.z));
    // The seam: a raised band with a row of stitches on either side, as wide as the ball's size can show.
    float line = abs(dot(n, seamAxis)), soft = max(.035, .8 / ball.z);
    float band = 1.0 - smoothstep(.07, .07 + soft, line);
    leather = mix(leather, seamColour * mix(.6, 1.0, lit), band * mix(.7, .22, tiny));
    // Polished on one side: a small bright spot, not a white disc.
    float shine = pow(max(0.0, dot(n, normalize(ballLight + vec3(0.0, 0.0, 1.0)))), 26.0);
    leather = mix(leather, leatherSpec, shine * .75);

    float a1 = shade * ball.w, a2 = cover * ball.w * (1.0 - .35 * along);
    return vec4(surround.rgb * a1 * (1.0 - a2) + leather * a2, 1.0 - (1.0 - a1) * (1.0 - a2));
  }
`;

/** Leather, polish, seam and the shade behind the ball (sRGB). White ball: dark green seam. Red ball: pale seam. */
type Rgb = [number, number, number];
export const BALL_COLOURS: Record<'white' | 'red', { base: Rgb; spec: Rgb; seam: Rgb; surround: [...Rgb, number] }> = {
  white: { base: [1, .985, .945], spec: [1, 1, .985], seam: [.33, .40, .34], surround: [.02, .03, .06, .82] },
  red: { base: [.56, .055, .06], spec: [.98, .62, .55], seam: [.90, .82, .72], surround: [1, .95, .86, .34] },
};
