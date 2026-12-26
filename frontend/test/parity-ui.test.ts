import { describe, expect, test } from 'bun:test';

/**
 * Source guards for the #47 parity UI: crest/wordmark + perf HUD in the top
 * bar, hints bar in the shell, diorama camera default, label layer + styles.
 */

const read = (p: string) => Bun.file(new URL(p, import.meta.url)).text();

describe('parity UI guards (#47)', () => {
  test('top bar carries crest, wordmark and perf HUD field', async () => {
    const src = await read('../src/TopBar.tsx');
    expect(src).toContain('crest');
    expect(src).toContain('TheCity');
    expect(src).toContain('data-field="perf"');
  });

  test('shell renders the hints bar with the real key bindings', async () => {
    const src = await read('../src/App.tsx');
    expect(src).toContain('id="hints"');
    // 10 §10.1 bindings must match CAMERA_KEY_MAP semantics.
    expect(src).toContain('W A S D');
    expect(src).toContain('Space');
  });

  test('stylesheet styles crest, labels and hints', async () => {
    const css = await read('../src/style.css');
    expect(css).toContain('.crest');
    expect(css).toContain('.label');
    expect(css).toContain('#hints');
  });

  test('default camera is the prototype diorama angle, not top-down', async () => {
    const { DEFAULT_ORBIT } = await import('../src/scene/camera-controls.ts');
    // Top-down would be phi ≈ 0; the prototype sits at a tilted 3/4 view.
    expect(DEFAULT_ORBIT.phi).toBeGreaterThan(0.6);
    expect(DEFAULT_ORBIT.phi).toBeLessThan(1.2);
    expect(DEFAULT_ORBIT.radius).toBeGreaterThan(100);
    expect(DEFAULT_ORBIT.radius).toBeLessThanOrEqual(160);
  });

  test('SceneView owns a label layer and reports perf (fps/draws)', async () => {
    const src = await read('../src/SceneView.tsx');
    expect(src).toContain('label');
    expect(src).toContain('onPerf');
  });
});
