import { describe, expect, test } from 'bun:test';
import { searchTargets } from '../src/panels/search.ts';
import {
  canMutate,
  operatorHeaders,
  assertOperatorAction,
  websocketAuthFrame,
} from '../src/panels/operator-controls.ts';
import { createChrome } from '../src/i18n/chrome.ts';

describe('React UI search, i18n and operator controls (#57)', () => {
  const targets = [
    { kind: 'agent', id: 'a001', name: 'Cäcilia Wolf', sub: 'night watchwoman, 36' },
    { kind: 'agent', id: 'a002', name: 'Wolfgang Bauer', sub: 'farmer, 40' },
    { kind: 'building', id: 'h001', name: 'Haus Wolf', sub: 'building' },
    { kind: 'dead', id: 'a099', name: '† Helene Wolf', sub: 'died year 8' },
  ] as const;

  test('search folds diacritics, ranks names and caps hits', () => {
    expect(searchTargets('wolf', targets, 3).map((h) => h.id)).toEqual(['a002', 'a001', 'h001']);
    expect(searchTargets('cacilia', targets).map((h) => h.id)).toEqual(['a001']);
    expect(searchTargets('', targets)).toEqual([]);
    expect(searchTargets('strasse', [{ kind: 'building', id: 'b1', name: 'Straße', sub: 'road' }])
      .map((h) => h.id)).toEqual(['b1']);
  });

  test('operator controls require bearer token, never URL tokens', () => {
    expect(canMutate({ token: null, readOnly: false })).toBe(false);
    expect(canMutate({ token: 'secret', readOnly: true })).toBe(false);
    expect(canMutate({ token: 'secret', readOnly: false })).toBe(true);
    expect(() => assertOperatorAction({ token: null, readOnly: false })).toThrow(/OPERATOR_AUTH_REQUIRED/);
    expect(operatorHeaders('secret')).toEqual({ Authorization: 'Bearer secret' });
    expect(operatorHeaders(null)).toEqual({});
    expect(websocketAuthFrame('secret')).toEqual({ type: 'auth', token: 'secret' });
    expect(createChrome('pl').t('tab.now')).toBe('Teraz');
    expect(createChrome('en').t('activity.idle')).toBe('is idle');
    expect(createChrome('pl').t('activity.idle')).toBe('jest bezczynny');
  });

  test('App wires search input and operator mode into the live UI', async () => {
    const app = await Bun.file(new URL('../src/App.tsx', import.meta.url)).text();
    expect(app).toContain("from './panels/search.ts'");
    expect(app).toContain('id="entity-search"');
    expect(app).toContain('operatorMode');
    expect(app).toContain('data-operator={operatorMode}');
    expect(app).toContain('rest.getPortfolio(');
    expect(app).toContain('issue={liveReports?.newspaper ?? null}');
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    expect(css).toContain('#entity-search');
  });
});
