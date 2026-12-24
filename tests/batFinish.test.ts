import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, MeshStandardMaterial, ShaderChunk } from 'three';
import { finishBat } from '../apps/web/src/render/batFinish';

const context = () => new Proxy({ createRadialGradient: () => ({ addColorStop: () => undefined }), createLinearGradient: () => ({ addColorStop: () => undefined }) } as Record<string, unknown>, {
  get: (target, key) => target[key as string] ?? (() => undefined),
  set: () => true,
});

describe('match bat finish', () => {
  it('draws its own artwork and projects it on the blade without a download', () => {
    const canvas = { width: 0, height: 0, getContext: context };
    vi.stubGlobal('document', { createElement: () => canvas });
    try {
      const willow = new MeshStandardMaterial();
      const art = finishBat(willow, new BoxGeometry(.108, .56, .06).translate(0, -.4, 0));
      expect(art.image).toBe(canvas);
      expect([canvas.width, canvas.height]).toEqual([512, 1024]);
      const shader = {
        uniforms: {} as Record<string, { value: { toArray(): number[] } }>,
        vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>',
      };
      willow.onBeforeCompile(shader as never, undefined as never);
      shader.uniforms.bladeBox.value.toArray().forEach((v, i) => expect(v).toBeCloseTo([-.054, -.68, .108, .56][i]));
      // A three.js update that renames a chunk would silently drop the artwork.
      for (const chunk of ['common', 'begin_vertex', 'map_fragment'] as const) expect(ShaderChunk[chunk]).toBeTruthy();
      expect(shader.vertexShader).toContain('determinant(mat3(modelMatrix))'); // left-handers: lettering turned back
      expect(shader.fragmentShader).toContain('texture2D(bladeArt');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
