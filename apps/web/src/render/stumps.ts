import * as THREE from 'three';
import { WICKET_HEIGHT } from '../../../../packages/cricket/config';

/**
 * The stumps of a white-ball match: moulded, in the dark blue of the ground, with its mark printed on each side and a
 * pale cap where the lamps sit that flash when the wicket goes down (effects.ts, WicketLights). With a red ball they stay ash.
 * Painted by the wood's own material from where a point lies on the stump, so the phone's instanced wickets have it too.
 */
export const printedStumps = { value: 1 };

const PRINT = (bail: boolean) => /* glsl */`
  if (stumpsPrinted > .5) {
    vec3 body = vec3(.0095, .0165, .062);
    ${bail ? `
    diffuseColor.rgb = mix(body, vec3(.52, .56, .62), smoothstep(.026, .030, abs(vWicket.x)) * (1. - smoothstep(.044, .048, abs(vWicket.x))));` : `
    float up = vWicket.y + ${(WICKET_HEIGHT / 2).toFixed(4)}, fine = fwidth(up) + 1e-4;
    // The mark, once, below the ring: a ball with its seam, facing down the pitch and back, and a short bar over and under it. (Three times up
    // every stump they ran together into dots from where the batter stands.)
    vec2 at = vec2(vWicket.x * sign(vWicket.z), up - .560) / .0125;
    float shown = step(.004, abs(vWicket.z)), soft_ = max(fwidth(at.y), .02);
    float ball = (1. - smoothstep(1. - soft_, 1. + soft_, length(at))) * smoothstep(.12, .12 + soft_, abs(length(at - vec2(1.5, 0.)) - 1.55));
    float bar = (1. - smoothstep(.55, .55 + soft_, abs(at.x))) * (1. - smoothstep(.22, .22 + soft_, abs(abs(at.y) - 2.35)));
    vec3 paint = mix(body, vec3(.74, .77, .82), max(ball, bar) * shown);
    paint = mix(paint, vec3(.62, .36, .08), 1. - smoothstep(.0035, .0035 + fine, abs(up - .640)));
    diffuseColor.rgb = mix(paint, vec3(.56, .60, .66), smoothstep(.668 - fine, .668 + fine, up));`}
  }`;

export function printStumps(material: THREE.MeshStandardMaterial, bail: boolean): void {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.stumpsPrinted = printedStumps;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWicket;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWicket = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWicket;\nuniform float stumpsPrinted;').replace('#include <color_fragment>', '#include <color_fragment>\n' + PRINT(bail));
  };
  material.customProgramCacheKey = () => 'printed-' + (bail ? 'bail' : 'stump');
  material.roughness = .42; material.needsUpdate = true;
}
