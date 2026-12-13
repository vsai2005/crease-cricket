/**
 * Cache-busting for the files in public/assets (models, textures, environment maps). The host serves /assets/* with a
 * one-year immutable cache (right for Vite's hashed bundles, which share the folder), so a phone that played once kept
 * the old batter.glb after every redeploy. Each build stamps its own version (the deployed commit on Render, else the
 * build time), which changes the URL and forces a fresh download once per deploy.
 */
declare const __ASSET_VERSION__: string;
const VERSION = typeof __ASSET_VERSION__ === 'string' ? __ASSET_VERSION__ : 'dev';

export function assetUrl(path: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}v=${VERSION}`;
}
