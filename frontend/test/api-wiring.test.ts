import { describe, expect, test } from 'bun:test';

const BACKEND = 'http://127.0.0.1:8080';

describe('API wiring (09 §9.2/9.4, 11 §11.1)', () => {
  test('vite dev proxies /api (HTTP + WS upgrade) to the backend', async () => {
    const mod = await import('../vite.config.ts');
    const cfg = mod.default as {
      server?: { proxy?: Record<string, { target?: string; ws?: boolean }> };
    };
    const api = cfg.server?.proxy?.['/api'];
    expect(api).toBeDefined();
    expect(api!.target).toBe(BACKEND);
    expect(api!.ws).toBe(true);
  });

  test('index.html api-base is the vite origin in dev (same-origin via proxy)', async () => {
    const html = await Bun.file(new URL('../index.html', import.meta.url)).text();
    const m = html.match(/<meta name="api-base" content="([^"]+)"/);
    expect(m).not.toBeNull();
    expect(m![1]).toBe('http://127.0.0.1:3000');
  });

  test('static server injects API_BASE into the served shell (prod wiring)', async () => {
    const { injectApiBase } = await import('../scripts/api-base.ts');
    const html = '<meta name="run-locale" content="en" />\n<meta name="api-base" content="http://127.0.0.1:3000" />';
    const out = injectApiBase(html, BACKEND);
    expect(out).toContain(`content="${BACKEND}"`);
    // No override → shell served unchanged.
    expect(injectApiBase(html, undefined)).toBe(html);
    // Injection never touches other metas.
    expect(out).toContain('<meta name="run-locale"');
  });

  test('Dockerfile.frontend copies every module serve-static imports (no crash-loop)', async () => {
    const src = await Bun.file(new URL('../scripts/serve-static.ts', import.meta.url)).text();
    const dockerfile = await Bun.file(new URL('../../Dockerfile.frontend', import.meta.url)).text();
    const imports = [...src.matchAll(/from '\.\/([^']+)'/g)].map((m) => m[1]!);
    expect(imports.length).toBeGreaterThan(0);
    for (const mod of imports) {
      expect(dockerfile).toContain(`COPY frontend/scripts/${mod} ./`);
    }
  });
});
