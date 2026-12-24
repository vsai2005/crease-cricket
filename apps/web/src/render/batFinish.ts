import * as THREE from 'three';

/**
 * A used match bat: original CREASE maker's stickers, faint ball marks around the middle of the face, and willow that is
 * darker at the edges and toe. One canvas holds the face (left half) and the back (right half); the willow material
 * projects it flat on the blade, so nothing is downloaded and no draw call is added.
 */
export function bladeArt(width = 256, height = 1024): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2; canvas.height = height;
  const c = canvas.getContext('2d')!;
  const word = (text: string, x: number, y: number, size: number, fill: string, edge?: string) => {
    c.save(); c.translate(x, y); c.rotate(-Math.PI / 2);
    c.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (edge) { c.lineWidth = size * .16; c.strokeStyle = edge; c.lineJoin = 'round'; c.strokeText(text, 0, 0); }
    c.fillStyle = fill; c.fillText(text, 0, 0); c.restore();
  };
  const slash = (x: number, y: number, w: number, h: number, fill: string) => {
    c.fillStyle = fill; c.beginPath(); c.moveTo(x, y + w * .5); c.lineTo(x + w, y); c.lineTo(x + w, y + h); c.lineTo(x, y + h + w * .5); c.fill();
  };
  // Face: a long label from the shoulder down, a dark field with blades of colour across it; the hitting area is left bare.
  const mid = width / 2, label = (x: number, top: number, wide: number, high: number) => {
    c.save(); c.beginPath(); c.moveTo(x - wide / 2, top); c.lineTo(x + wide / 2, top); c.lineTo(x + wide / 2, top + high - wide * .62); c.lineTo(x - wide / 2, top + high); c.closePath(); c.clip();
    const field = c.createLinearGradient(0, top, 0, top + high); field.addColorStop(0, '#0c1430'); field.addColorStop(.6, '#152a5e'); field.addColorStop(1, '#274a90');
    c.fillStyle = field; c.fillRect(x - wide / 2, top, wide, high);
    for (const [at, h, fill] of [[.70, 26, '#dd8b34'], [.77, 12, '#e9c878'], [.86, 40, '#0c1430'], [.12, 8, '#dd8b34']] as const) slash(x - wide / 2, top + high * at - wide * .3, wide, h, fill);
    c.restore();
  };
  label(mid, 62, 206, 430);
  word('CREASE', mid + 4, 226, 74, '#f5f6fa');
  // The maker's round mark low on the blade.
  c.fillStyle = '#152a5e'; c.beginPath(); c.arc(mid, 938, 34, 0, 7); c.fill(); c.strokeStyle = '#dd8b34'; c.lineWidth = 5; c.beginPath(); c.arc(mid, 938, 26, 0, 7); c.stroke(); word('C', mid, 938, 34, '#f5f6fa');
  // Where it has met the ball: faint, a white ball leaves little. Always in the same places.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 22; i++) {
    const spread = i < 15 ? 1 : 1.9, x = mid + (next() + next() - 1) * 88 * spread, y = height * .68 + (next() + next() - 1) * 150 * spread;
    const r = 9 + next() * 14, g = c.createRadialGradient(x, y, 0, x, y, r), a = .05 + next() * .10;
    g.addColorStop(0, `rgba(96,58,40,${a})`); g.addColorStop(.6, `rgba(96,58,40,${a * .7})`); g.addColorStop(1, 'rgba(96,58,40,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, r, r * (.65 + next() * .5), next() * 3, 0, 7); c.fill();
  }
  // Back: the same blades either side of the spine and the maker's name.
  const back = width + mid;
  label(back, 110, 214, 520);
  word('CREASE', back, 330, 80, '#f5f6fa');
  word('PRO', back, 730, 54, '#152a5e');
  return canvas;
}

export function finishBat(material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry): THREE.Texture {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const art = new THREE.CanvasTexture(bladeArt());
  art.colorSpace = THREE.SRGBColorSpace; art.anisotropy = 8;
  material.onBeforeCompile = shader => {
    shader.uniforms.bladeArt = { value: art };
    shader.uniforms.bladeBox = { value: new THREE.Vector4(min.x, min.y, max.x - min.x, max.y - min.y) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlade; varying float vBladeSide; varying float vBladeHand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlade = position; vBladeSide = normal.z; vBladeHand = sign(determinant(mat3(modelMatrix)));');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D bladeArt; uniform vec4 bladeBox; varying vec3 vBlade; varying float vBladeSide; varying float vBladeHand;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 q = (vBlade.xy - bladeBox.xy) / bladeBox.zw;
          float face = step(0., vBladeSide);
          // A left-hander's bat is the mirrored model: turn the lettering back.
          float across = mix(1. - q.x, q.x, face); if (vBladeHand < 0.) across = 1. - across;
          vec2 uvArt = vec2(clamp(across, .004, .996) * .5 + .5 * (1. - face), q.y);
          vec4 art = texture2D(bladeArt, uvArt);
          float flat_ = smoothstep(.45, .75, abs(vBladeSide));
          diffuseColor.rgb *= mix(vec3(.80, .70, .56), vec3(1.), smoothstep(.0, .055, min(q.x, 1. - q.x)) * .7 + .3);
          diffuseColor.rgb *= mix(vec3(.70, .62, .50), vec3(1.), smoothstep(.0, .05, q.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, art.rgb / max(art.a, .001), art.a * flat_);
        }`);
  };
  material.customProgramCacheKey = () => 'match-bat';
  material.needsUpdate = true;
  return art;
}
