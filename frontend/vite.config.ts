import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { injectApiToken } from './scripts/api-base.ts';

// Browsers have no node:crypto; determinism modules import createHash from
// 'node:crypto'. Alias to the pure-JS SHA-256 shim so the bundle boots
// (issue #42). Backend/Bun keep the native module.
const sha256Shim = fileURLToPath(new URL('../shared/src/determinism/sha256-browser.ts', import.meta.url));

// Dev parity with serve-static (#44/A21): OPERATOR_TOKEN reaches the shell
// meta at transform time only, never the bundle.
const shellMetaPlugin = {
  name: 'thecity-shell-meta',
  transformIndexHtml(html: string): string {
    return injectApiToken(html, process.env.OPERATOR_TOKEN);
  },
};

// Local-only dev server; no CDN, no external origins (12 §12.4).
export default defineConfig({
  plugins: [react(), shellMetaPlugin],
  resolve: {
    alias: { 'node:crypto': sha256Shim },
  },
  server: {
    host: '127.0.0.1',
    port: 3000,
    // Same-origin /api wiring for dev (09 §9.2/9.4): HTTP + WS upgrade to
    // the backend live server; the SPA keeps using its own origin.
    proxy: {
      '/api': { target: process.env.BACKEND_URL ?? 'http://127.0.0.1:8080', ws: true },
    },
  },
  build: { outDir: 'dist', target: 'es2022' },
});
