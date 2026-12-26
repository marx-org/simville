import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Cache headers for the static server (#47): stale tabs caused "no changes"
 * reports — HTML must always revalidate, hashed assets may cache forever.
 */

let root: string;
let fetchStatic: (req: Request) => Promise<Response>;

describe('static server cache headers (#47)', () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'thecity-dist-'));
    await mkdir(join(root, 'assets'), { recursive: true });
    await writeFile(join(root, 'index.html'), '<meta name="api-base" content="http://127.0.0.1:3000" /><script src="/assets/index-abc123.js"></script>');
    await writeFile(join(root, 'assets', 'index-abc123.js'), 'console.log(1)');
    await writeFile(join(root, 'favicon.svg'), '<svg/>');
    const mod = await import('../scripts/serve-static.ts');
    fetchStatic = mod.createStaticHandler(root);
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  test('HTML is no-cache so every reload picks up the current build', async () => {
    const res = await fetchStatic(new Request('http://x/'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(res.headers.get('Content-Type')).toContain('text/html');
  });

  test('hashed assets are immutable (safe to cache forever)', async () => {
    const res = await fetchStatic(new Request('http://x/assets/index-abc123.js'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('Content-Type')).toContain('javascript');
  });

  test('non-hashed static files revalidate', async () => {
    const res = await fetchStatic(new Request('http://x/favicon.svg'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  test('SPA fallback shell is no-cache', async () => {
    const res = await fetchStatic(new Request('http://x/chronicle'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(await res.text()).toContain('api-base');
  });

  test('path traversal never leaks files outside dist (#43 guard intact)', async () => {
    // URL parsing normalizes dot segments, but the handler must still never
    // serve anything outside the dist root (403 or the SPA shell only).
    for (const path of ['/../../etc/passwd', '/..%2f..%2fetc%2fpasswd', '/assets/../../index.html']) {
      const res = await fetchStatic(new Request(`http://x${path}`));
      const body = await res.text();
      expect(body).not.toContain('root:');
      expect(res.status === 403 || body.includes('api-base')).toBe(true);
    }
  });
});
