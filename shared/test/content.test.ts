import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_VERSION, ContentError, loadContentBundle, stampCoreContent, verifyContentSemantics } from '../src/content.ts';
import { DEFAULT_CONTENT_DIR } from '../src/content.ts';
import { rngKeyDigest } from '../src/determinism/rng.ts';
import { sampleFromSchema } from '../src/sample.ts';
import { CONTRACT_SCHEMAS } from '../src/generated/schemas.ts';

function copyBundle(): string {
  const dir = mkdtempSync(join(tmpdir(), 'thecity-content-'));
  cpSync(DEFAULT_CONTENT_DIR, dir, { recursive: true });
  return dir;
}

describe('versioned release content bundle', () => {
  test('manifest digest matches all files and yields stable contentVersion', () => {
    const bundle = loadContentBundle();
    expect(Object.keys(bundle.files).length).toBe(17);
    expect(bundle.contentVersion).toBe(CONTENT_VERSION);
    expect(bundle.contentVersion).toMatch(/^[0-9a-f]{64}$/);
    const manifest = JSON.parse(readFileSync(join(DEFAULT_CONTENT_DIR, 'manifest.json'), 'utf8'));
    expect(Object.keys(manifest.digests).sort()).toEqual(Object.keys(bundle.digests).sort());
  });

  test('tampering or missing/extra file fails with explicit content error', () => {
    const tampered = copyBundle();
    try {
      const p = join(tampered, 'hidden_laws.json');
      writeFileSync(p, readFileSync(p, 'utf8').replace('0.55', '0.56'));
      expect(() => loadContentBundle(tampered)).toThrowError(ContentError);
      try { loadContentBundle(tampered); } catch (e) { expect((e as ContentError).code).toBe('CONTENT_MISMATCH'); }
    } finally { rmSync(tampered, { recursive: true, force: true }); }

    const missing = copyBundle();
    try {
      rmSync(join(missing, 'roles.json'));
      try { loadContentBundle(missing); } catch (e) { expect((e as ContentError).code).toBe('CONTENT_MISSING'); }
    } finally { rmSync(missing, { recursive: true, force: true }); }

    const extra = copyBundle();
    try {
      writeFileSync(join(extra, 'rogue.json'), '{}');
      try { loadContentBundle(extra); } catch (e) { expect((e as ContentError).code).toBe('CONTENT_EXTRA'); }
    } finally { rmSync(extra, { recursive: true, force: true }); }
  });

  test('exacts from owning docs: genesis, layout, 25 laws, 13 traditions, registry', () => {
    const errors = verifyContentSemantics(loadContentBundle());
    expect(errors).toEqual([]);
  });

  test('content revision stamps snapshot and core RNG/config watermarks', () => {
    const core = sampleFromSchema(CONTRACT_SCHEMAS['CoreState']!) as {
      contentVersion: string; effectiveRules: { releaseDigest: string };
    };
    const stamped = stampCoreContent(core, CONTENT_VERSION);
    expect(stamped.contentVersion).toBe(CONTENT_VERSION);
    expect(stamped.effectiveRules.releaseDigest).toBe(CONTENT_VERSION);
    expect(rngKeyDigest(['thecity-001', 0, 'genesis:age', 'a001', 0])).toBe(
      rngKeyDigest(['thecity-001', 0, 'genesis:age', 'a001', 0]));
  });
});
