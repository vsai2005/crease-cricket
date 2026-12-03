import { readFileSync } from 'node:fs';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';

/** LAN HTTPS dev server for phone testing (self-signed cert in ./certs, gitignored). Not for deployment. */
const https = { key: readFileSync('certs/key.pem'), cert: readFileSync('certs/cert.pem') };
export default mergeConfig(base, defineConfig({
  server: { host: '0.0.0.0', port: 45174, strictPort: true, https },
  // Production build served over HTTPS: no HMR websocket (which breaks on self-signed certs in iOS Safari) and far fewer requests.
  preview: { host: '0.0.0.0', port: 45174, strictPort: true, https },
}));
