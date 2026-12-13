/**
 * Graphics V3 step 7: the crowd's vertex animation texture (VAT), baked in Blender (tools/colab/job_crowd_vat.py).
 * One InstancedMesh for the whole crowd. Per instance: a time offset and an excitability (`crowdAnim`), a skin tone
 * and a trouser shade (`crowdLook`) on top of the existing shirt colour (instanceColor). Shared: the clock and the
 * reaction level (boundaries, wickets), which blends each spectator from the seated idle loop toward the cheer loop.
 *
 * VAT layout (crowd_vat.bin): float16 RGBA, one row per frame (idle frames, then cheer frames), one texel per
 * source vertex; the mesh's uv.x = (vertex index + 0.5) / width selects the column.
 */
import * as THREE from 'three';
import { assetUrl } from '../assetUrl';

export interface CrowdVatMeta { vertices: number; idleFrames: number; cheerFrames: number; fps: number }

export interface CrowdVat {
  texture: THREE.DataTexture;
  meta: CrowdVatMeta;
}

/** Validates a downloaded VAT against its metadata (returns null when they disagree). */
export function vatFromBuffers(meta: CrowdVatMeta, bin: ArrayBuffer): CrowdVat | null {
  const frames = meta.idleFrames + meta.cheerFrames;
  if (!(meta.vertices > 0 && meta.idleFrames > 0 && meta.cheerFrames > 0 && meta.fps > 0)) return null;
  if (bin.byteLength !== frames * meta.vertices * 4 * 2) return null;
  const texture = new THREE.DataTexture(new Uint16Array(bin), meta.vertices, frames, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, meta };
}

export async function loadCrowdVat(base = '/assets/'): Promise<CrowdVat | null> {
  try {
    const [m, b] = await Promise.all([fetch(assetUrl(base + 'crowd_vat.json')), fetch(assetUrl(base + 'crowd_vat.bin'))]);
    if (!m.ok || !b.ok) return null;
    return vatFromBuffers(await m.json() as CrowdVatMeta, await b.arrayBuffer());
  } catch { return null; }
}

/**
 * The UV set carrying the VAT column (x = (vertex index + 0.5) / vertices, y constant). Blender exports the body's own
 * texture UVs too, in an order that is not guaranteed, so the channel is recognised by its values, not its slot.
 */
export function vatIndexChannel(geometry: THREE.BufferGeometry, vertices: number): 'uv' | 'uv1' | null {
  for (const name of ['uv', 'uv1'] as const) {
    const a = geometry.getAttribute(name);
    if (!a) continue;
    let ok = true;
    const y0 = a.getY(0);
    for (let i = 0; i < a.count && ok; i++) {
      const k = a.getX(i) * vertices - 0.5;
      ok = Math.abs(k - Math.round(k)) < 0.02 && k > -0.5 && k < vertices - 0.5 && Math.abs(a.getY(i) - y0) < 1e-3;
    }
    if (ok) return name;
  }
  return null;
}

/** Reaction level with a fast attack and a slow decay (a cheer swells in ~0.3 s and dies over ~4 s). */
export class CrowdReaction {
  level = 0;
  private target = 0;
  private hold = 0;
  /** strength 0..1: six 1, four 0.8, wicket 0.9. */
  trigger(strength: number, holdSeconds = 2.2) { this.target = Math.max(this.target, strength); this.hold = Math.max(this.hold, holdSeconds); }
  update(dt: number): number {
    if (this.hold > 0) this.hold -= dt; else this.target = 0;
    const rate = this.target > this.level ? 6 : 0.45;
    this.level += (this.target - this.level) * Math.min(1, rate * dt);
    if (this.level < 1e-3 && this.target === 0) this.level = 0;
    return this.level;
  }
}

/**
 * Patches the crowd material (already patched for the shirt tint) to animate from the VAT. Returns the shared
 * uniforms (time, reaction).
 */
export function applyCrowdVat(material: THREE.MeshStandardMaterial, vat: CrowdVat) {
  const uniforms = {
    crowdTime: { value: 0 },
    crowdReaction: { value: 0 },
    crowdVat: { value: vat.texture },
    crowdVatSize: { value: new THREE.Vector4(vat.meta.vertices, vat.meta.idleFrames, vat.meta.cheerFrames, vat.meta.fps) },
  };
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 crowdAnim; // x: time offset (s), y: excitability 0..1
        attribute vec2 crowdLook; // x: skin tone multiplier, y: trouser shade
        uniform float crowdTime, crowdReaction;
        uniform sampler2D crowdVat;
        uniform vec4 crowdVatSize; // vertices, idle frames, cheer frames, fps
        vec3 crowdFrame(float f, float first, float count, int col) {
          float a = mod(f, count), b = mod(floor(a) + 1., count);
          vec3 p0 = texelFetch(crowdVat, ivec2(col, int(first + floor(a))), 0).xyz;
          vec3 p1 = texelFetch(crowdVat, ivec2(col, int(first + b)), 0).xyz;
          return mix(p0, p1, fract(a));
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          int col = int(uv.x * crowdVatSize.x);
          float t = crowdTime + crowdAnim.x;
          vec3 idle = crowdFrame(t * crowdVatSize.w * (.85 + .3 * crowdAnim.y), 0., crowdVatSize.y, col);
          float react = clamp(crowdReaction * (.35 + .9 * crowdAnim.y) - .1 * (1. - crowdAnim.y), 0., 1.);
          if (react > .001) {
            vec3 cheer = crowdFrame(t * crowdVatSize.w * (.8 + .5 * crowdAnim.y), crowdVatSize.y, crowdVatSize.z, col);
            transformed = mix(idle, cheer, smoothstep(0., 1., react));
          } else transformed = idle;
        }`)
      .replace('#include <morphcolor_vertex>', `#include <morphcolor_vertex>
        #ifdef USE_COLOR_ALPHA
        if (color.a > .5) {
          float lum = dot(color.rgb, vec3(.299, .587, .114));
          if (color.r > color.b * 1.25 && lum > .3) vColor.rgb *= crowdLook.x;                       // skin
          else if (lum < .2) vColor.rgb = mix(vColor.rgb, vec3(.06, .07, .09) + crowdLook.y * vec3(.45, .42, .36), .85); // trousers
        }
        #endif`);
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => key() + '-crowd-vat';
  material.needsUpdate = true;
  return uniforms;
}

/** Per-instance animation and look attributes, seeded (same crowd every load). */
export function crowdInstanceAttributes(count: number, seed = 97): { anim: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute } {
  let state = seed | 0;
  const rnd = () => { state = (state + 0x6d2b79f5) | 0; let m = Math.imul(state ^ (state >>> 15), state | 1); m ^= m + Math.imul(m ^ (m >>> 7), m | 61); return ((m ^ (m >>> 14)) >>> 0) / 4294967296; };
  const anim = new Float32Array(count * 2), look = new Float32Array(count * 2);
  const tones = [0.55, 0.7, 0.85, 1, 1.08];
  for (let i = 0; i < count; i++) {
    anim[i * 2] = rnd() * 30;
    anim[i * 2 + 1] = Math.pow(rnd(), 0.7);
    look[i * 2] = tones[Math.floor(rnd() * tones.length)] * (0.95 + 0.1 * rnd());
    look[i * 2 + 1] = rnd() < 0.55 ? 0.05 * rnd() : rnd() < 0.5 ? 0.35 + 0.2 * rnd() : 0.8 + 0.2 * rnd(); // dark, denim/khaki, light
  }
  return { anim: new THREE.InstancedBufferAttribute(anim, 2), look: new THREE.InstancedBufferAttribute(look, 2) };
}
