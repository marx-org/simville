import { describe, expect, test } from 'bun:test';

/**
 * Style/viewport guards (issue #43): the SPA must ship a stylesheet that
 * constrains the scene canvas (no unbounded growth / "very long page") and
 * stays local-only (12 §12.4 no CDN, no external fonts).
 */
describe('frontend stylesheet (10 §10.1, 12 §12.4, #43)', () => {
  test('style.css exists and is imported by the app entry', async () => {
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    expect(css.length).toBeGreaterThan(200);
    const entry = await Bun.file(new URL('../src/main.tsx', import.meta.url)).text();
    expect(entry).toMatch(/import ['"]\.\/style\.css['"]/);
  });

  test('no external origins: no url(http…), @import http, or remote font sources', async () => {
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    expect(css).not.toMatch(/url\(\s*['"]?https?:/);
    expect(css).not.toMatch(/@import\s+(url\()?['"]?https?:/);
    expect(css).not.toMatch(/src:\s*url\(\s*['"]?https?:/);
  });

  test('scene canvas is bounded: #app grid, #scene-area overflow-hidden, canvas fills area only', async () => {
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    // The canvas must never drive page height again (the 1169×2692 runaway).
    expect(css).toMatch(/#app\s*\{[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(/#scene-area\s*\{[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(/#village-view\s*\{[^}]*position:\s*absolute/s);
    const app = await Bun.file(new URL('../src/App.tsx', import.meta.url)).text();
    // SceneView lives inside a bounded #scene-area wrapper, not bare in #app.
    expect(app).toMatch(/<div id="scene-area">[\s\S]*<SceneView/);
  });

  test('layout covers every mounted surface (top bar, lists, panels, dialogs)', async () => {
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    for (const selector of ['#top-bar', '#scene-area', '#entity-list', '#chronicle', '#minimap', '#panel-launchers', '#portfolio', '#place-inspector', '#reports']) {
      expect(css).toContain(selector);
    }
  });

  test('SVG design tokens are defined (Minimap var(--wood-mid/--gold/--parchment))', async () => {
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    for (const token of ['--wood-mid', '--gold', '--parchment']) {
      expect(css).toContain(`${token}:`);
    }
    // Compass label must not float unstyled in the corner.
    expect(css).toMatch(/\[data-field="compass"\]/);
  });
});
