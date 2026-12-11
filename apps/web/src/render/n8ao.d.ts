// n8ao 2.1.1 ships without type declarations; only the post pass used by postfx.ts is declared.
declare module 'n8ao' {
  import type { Camera, Scene } from 'three';
  import { Pass } from 'postprocessing';
  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    autosetGamma: boolean;
    configuration: Record<string, unknown>;
    setSize(width: number, height: number): void;
  }
}
