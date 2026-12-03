import { readFileSync } from 'node:fs';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';

/** LAN HTTPS dev server for phone testing (self-signed cert in ./certs, gitignored). Not for deployment. */
export default mergeConfig(base, defineConfig({
  server: { host: '0.0.0.0', port: 45174, strictPort: true, https: { key: readFileSync('certs/key.pem'), cert: readFileSync('certs/cert.pem') } },
}));
