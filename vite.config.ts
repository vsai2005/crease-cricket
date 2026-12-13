import { defineConfig, type Plugin } from 'vite';
import { attachPhoneRelay } from './packages/phone-link/relay.ts';

/** Free-Style: the phone-as-bat WebSocket relay on the dev and LAN preview servers (not in the static deployment). */
const phoneLink = (): Plugin => ({
  name: 'crease-phone-link',
  configureServer(server) { if (server.httpServer) server.middlewares.use(attachPhoneRelay(server.httpServer as never).http); },
  configurePreviewServer(server) { if (server.httpServer) server.middlewares.use(attachPhoneRelay(server.httpServer as never).http); },
});

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [phoneLink()],
  // apps/web/src/assetUrl.ts: one version per build so phones re-download changed models (Render sets RENDER_GIT_COMMIT).
  define: { __ASSET_VERSION__: JSON.stringify((process.env.RENDER_GIT_COMMIT ?? Date.now().toString(36)).slice(0, 12)) },
  build: { chunkSizeWarningLimit: 1000, rollupOptions: { input: { game: 'index.html', motionLab: 'apps/motion-lab/index.html', phone: 'phone.html' } } },
});
