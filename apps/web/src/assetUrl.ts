/**
 * The address of a file in public/assets (models, textures, environment maps), with the version of its content. The
 * host serves /assets/* with a one-year immutable cache, so a changed file needs a new address. The version comes from
 * the file itself (vite.config.ts), so files that did not change keep their address and are not downloaded again.
 */
declare const __ASSET_VERSIONS__: Record<string, string>;
const VERSIONS = (() => { try { return __ASSET_VERSIONS__; } catch { return {}; /* unit tests run without Vite's defines */ } })();

export function assetUrl(path: string): string {
  const version = VERSIONS[path];
  return version ? `${path}?v=${version}` : path;
}
