import { defineConfig, type Plugin } from 'vite';
import { attachPhoneRelay } from './packages/phone-link/relay.ts';
import { assetVersions } from './tools/asset_versions.mjs';
import { linkService } from './tools/link_service.mjs';

/** The phone link on the dev and LAN preview servers: the relay, and the website's own link service (api/). */
const phoneLink = (): Plugin => ({
  name: 'crease-phone-link',
  configureServer(server) { server.middlewares.use(linkService()); if (server.httpServer) server.middlewares.use(attachPhoneRelay(server.httpServer as never).http); },
  configurePreviewServer(server) { server.middlewares.use(linkService()); if (server.httpServer) server.middlewares.use(attachPhoneRelay(server.httpServer as never).http); },
});

const versions = assetVersions();
/** Adds the version to files from public/assets that the page or a style names itself. Scripts use assetUrl.ts. */
const versionedAssets = (): Plugin => {
  const add = (text: string) => text.replace(/\/assets\/[\w./-]+/g, path => versions[path] ? `${path}?v=${versions[path]}` : path);
  return {
    name: 'crease-versioned-assets', apply: 'build', enforce: 'pre',
    transformIndexHtml: { order: 'pre', handler: add },
    transform: (code, id) => id.endsWith('.css') ? { code: add(code), map: null } : undefined,
  };
};

/** The Motion Lab is a developer page: served by the dev server, and built only with CREASE_LAB=1. */
const lab: Record<string, string> = process.env.CREASE_LAB === '1' ? { motionLab: 'apps/motion-lab/index.html' } : {};

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [phoneLink(), versionedAssets()],
  define: { __ASSET_VERSIONS__: JSON.stringify(versions) },
  build: { chunkSizeWarningLimit: 1000, rollupOptions: { input: { game: 'index.html', ...lab, phone: 'phone.html' } } },
});
