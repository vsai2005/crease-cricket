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
  build: { chunkSizeWarningLimit: 1000, rollupOptions: { input: { game: 'index.html', motionLab: 'apps/motion-lab/index.html', phone: 'phone.html' } } },
});
