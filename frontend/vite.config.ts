import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local-only dev server; no CDN, no external origins (12 §12.4).
export default defineConfig({
  plugins: [react()],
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
