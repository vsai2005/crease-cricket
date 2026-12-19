import type { CompressedTexture } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

// GLTFLoader caches per document. Keep one transcode and one Texture per immutable
// player image across all five documents, including concurrent loads and the late umpire.
export class PlayerTextures extends KTX2Loader {
  private readonly shared = new Map<string, Promise<CompressedTexture>>();

  override load(url: string, onLoad: (texture: CompressedTexture) => void,
    progress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
    if (!url.includes('/assets/players/')) return super.load(url, onLoad, progress, onError);
    let pending = this.shared.get(url);
    if (!pending) {
      pending = new Promise<CompressedTexture>((resolve, reject) => super.load(url, resolve, progress, reject));
      this.shared.set(url, pending);
      pending.catch(() => this.shared.delete(url));
    }
    pending.then(onLoad, onError);
  }

  override dispose() {
    this.shared.clear();
    super.dispose();
  }
}
