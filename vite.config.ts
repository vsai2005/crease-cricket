import { defineConfig } from 'vite';
export default defineConfig({ server: { host: '127.0.0.1', port: 5173 }, build: { chunkSizeWarningLimit: 1000, rollupOptions: { input: { game: 'index.html', motionLab: 'apps/motion-lab/index.html' } } } });
