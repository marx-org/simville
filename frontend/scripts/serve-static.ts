import { serve } from 'bun';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { injectApiBase, injectApiToken } from './api-base.ts';

/**
 * 11 §11.1 frontend container: lightweight Bun static server for the built
 * SPA. Serves only ./dist — no secrets, no hidden_laws.json, no API proxy.
 * The api-base meta is rewritten from API_BASE at serve time (prod wiring,
 * frontend/scripts/api-base.ts) so the bundle stays environment-agnostic.
 * OPERATOR_TOKEN is injected per request into the served shell only (#44,
 * A21): loopback-only exposure, never in the built bundle.
 */

const ROOT = resolve(process.cwd(), 'dist');
const PORT = Number(process.env.PORT ?? 3000);
const API_BASE = process.env.API_BASE || undefined;
const OPERATOR_TOKEN = process.env.OPERATOR_TOKEN || undefined;

const applyShellMeta = (html: string): string =>
  injectApiToken(injectApiBase(html, API_BASE), OPERATOR_TOKEN);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.woff2': 'font/woff2',
};

/**
 * Cache policy (#47): stale tabs caused "no changes" reports while the old
 * bundle kept being served. HTML always revalidates (`no-cache`); everything
 * under /assets/ is content-hashed by Vite and safe to cache forever.
 */
export function cacheControlFor(path: string): string {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  return 'no-cache';
}

/** Exported for tests (frontend/test/serve-cache.test.ts): pure fetch handler. */
export function createStaticHandler(root: string): (req: Request) => Promise<Response> {
  return async (req) => {
    const url = new URL(req.url);
    let path = url.pathname === '/' ? '/index.html' : url.pathname;
    // Path traversal guard: never escape the dist root.
    const full = resolve(root, `.${path}`);
    if (!full.startsWith(root)) {
      return new Response('forbidden', { status: 403 });
    }
    try {
      const info = await stat(full);
      if (info.isDirectory()) throw new Error('dir');
      const body = await readFile(full);
      const content = extname(full) === '.html'
        ? applyShellMeta(body.toString('utf8'))
        : body;
      return new Response(content, {
        headers: {
          'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream',
          'Cache-Control': cacheControlFor(path),
        },
      });
    } catch {
      // SPA fallback: unknown paths render the app shell.
      const shell = await readFile(resolve(root, 'index.html'));
      const html = applyShellMeta(shell.toString('utf8'));
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
      });
    }
  };
}

if (import.meta.main) {
  serve({
    port: PORT,
    hostname: '0.0.0.0',
    fetch: createStaticHandler(ROOT),
  });

  console.log(`thecity frontend static server on :${PORT}`);
}
