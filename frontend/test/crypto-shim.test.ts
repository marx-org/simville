import { describe, expect, test } from 'bun:test';
import { createHash as nodeCreateHash } from 'node:crypto';

const SHIM = '../../shared/src/determinism/sha256-browser.ts';

/** node:crypto is the oracle; the shim must match it exactly (issue #42). */
async function loadShim() {
  return await import(SHIM);
}

function hex(bytes: string): string {
  return nodeCreateHash('sha256').update(bytes, 'utf8').digest('hex');
}

describe('browser SHA-256 shim (issue #42, 12 §12.4 no-CDN)', () => {
  test('RFC 6234 test vectors', async () => {
    const { createHash } = await loadShim();
    const vectors: [string, string][] = [
      ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
      ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
    ];
    for (const [input, expected] of vectors) {
      const got = createHash('sha256').update(input, 'utf8').digest('hex');
      expect(got).toBe(expected);
      expect(got).toBe(hex(input));
    }
  });

  test('fuzz: matches node:crypto on unicode, binary-ish and long canonicalJson-style inputs', async () => {
    const { createHash } = await loadShim();
    const samples = [
      'Zażółćgęślą jaźń 日本語 🎉 émoji-and-symbols',
      '{"a":1,"b":[true,null,"x"]}',
      'line1\r\nline2\ttab\u0000nul',
      JSON.stringify({ seed: 'thecity-001', tick: 123456, digest: 'x'.repeat(64) }),
      'x'.repeat(100_000),
      'boundary-64-bytes-----------------------------------------------',
      'boundary-65-bytes------------------------------------------------',
    ];
    for (const s of samples) {
      expect(createHash('sha256').update(s, 'utf8').digest('hex')).toBe(hex(s));
    }
    // Pseudo-random unicode fuzz, deterministic seed.
    let state = 123456789;
    const rand = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 50; i++) {
      let s = '';
      const len = Math.floor(rand() * 300);
      for (let j = 0; j < len; j++) s += String.fromCharCode(0x20 + Math.floor(rand() * 0x2ff0));
      expect(createHash('sha256').update(s, 'utf8').digest('hex')).toBe(hex(s));
    }
  });

  test('API surface: chained update, hex digest, strict about encodings/algorithms', async () => {
    const { createHash } = await loadShim();
    // Chained updates behave like one update (node:crypto semantics).
    const chained = createHash('sha256').update('ab', 'utf8').update('cd', 'utf8').digest('hex');
    expect(chained).toBe(hex('abcd'));
    // Unknown encoding/algorithm must fail loudly, never silently.
    expect(() => createHash('sha256').update('x', 'base64' as never)).toThrow();
    expect(() => createHash('md5' as never)).toThrow();
    expect(() => createHash('sha256').update('x', 'utf8').digest('base64' as never)).toThrow();
  });

  test('vite aliases node:crypto to the shim (bundle cannot crash again)', async () => {
    const mod = await import('../vite.config.ts');
    const cfg = mod.default as { resolve?: { alias?: Record<string, string> } };
    const alias = cfg.resolve?.alias?.['node:crypto'];
    expect(alias).toBeDefined();
    expect(alias!.endsWith('shared/src/determinism/sha256-browser.ts')).toBe(true);
  });
});
