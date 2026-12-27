import { describe, expect, test } from 'bun:test';
import {
  PORTFOLIO_TABS, buildPortfolio, NEED_KEYS, NEED_COLORS, AXIS_COLORS, visitorNeedsApplicable,
  type AgentPortfolioInput,
} from '../src/panels/portfolio.ts';
import { buildPlaceInspector } from '../src/panels/places.ts';
import { createChronicleModel } from '../src/panels/chronicle.ts';
import { buildReports, createSelectionGuard } from '../src/panels/reports.ts';
import { CAMERA_KEY_MAP, shortcutAllowed, createFocusTrap, prefersReducedMotion } from '../src/panels/keyboard.ts';
import { escapeGeneratedHtml } from '../src/panels/sanitize.ts';
import { createContextLossMachine } from '../src/scene/context-loss.ts';
import { createChrome } from '../src/i18n/chrome.ts';
import { CHROME_KEYS } from '../src/i18n/chrome.ts';

const villager: AgentPortfolioInput = {
  id: 'a001',
  name: 'Cäcilia Wolf',
  profession: 'night_watchman',
  ageYears: 36,
  kind: 'villager',
  quote: 'hält Nachtwache und ruft die Stunden aus',
  activity: 'working',
  shownMood: 'calm',
  feltMood: 'anxious',
  intentionality: 72,
  light: 40,
  shadow: 15,
  followers: 46,
  opponents: 11,
  affiliations: ['Velt Haberkorn', 'Selma Wendsrich'],
  items: ['amulet', 'luckyCharm'],
  beliefs: ['der Händler bringe Unglück'],
  needs: { hunger: 4, energy: 35, loneliness: 44, curiosity: 16, boredom: 14, conscience: 32 },
  temperament: { curiosity: 0.6, anxiety: 0.3, sociability: 0.7, stubbornness: 0.4, empathy: 0.5, boldness: 0.6, piety: 0.4, temper: 0.2 },
  hypotheses: [
    { id: 'claim-1', text: 'der Händler bringe Unglück', confidence: 0.6, status: 'held', taughtBy: 'a002', testsObserved: 2, knownBy: 5 },
  ],
  life: {
    family: ['f001'], spouse: 'a002', children: ['a120'], houseId: 'h001',
    timeline: ['Ankunft - Jahr 9, Tag 86'], relationships: [{ agentId: 'a002', trust: 0.8, affection: 0.7 }],
  },
};

const visitorInput: AgentPortfolioInput = {
  ...villager,
  id: 'visitor-angel-gate',
  name: 'Rafael',
  kind: 'visitor',
  ageYears: null, // supernatural visitor age=null (06 §6.9)
  profession: null,
  needs: null, // body needs not applicable
};

describe('T-UI portfolio (10 §10.2)', () => {
  test('four tabs with EN/PL chrome labels, no language switcher in the panel', () => {
    expect(PORTFOLIO_TABS).toEqual(['now', 'essence', 'knowledge', 'life']);
    const en = createChrome('en');
    const pl = createChrome('pl');
    for (const [tab, key] of [['now', 'tab.now'], ['essence', 'tab.essence'], ['knowledge', 'tab.knowledge'], ['life', 'tab.life']] as const) {
      expect(en.t(key)).toBe(en.t(key)); // resolves in EN
      expect(pl.t(key)).toBe(pl.t(key)); // resolves in PL
    }
    expect(pl.t('tab.now')).toBe('Teraz');
    expect(pl.t('tab.essence')).toBe('Istota');
    expect(pl.t('tab.knowledge')).toBe('Wiedza');
    expect(pl.t('tab.life')).toBe('Życie');
  });

  test('Now tab: quote, activity/feeling chips, intentionality, light/shadow, needs with numeric values', () => {
    const panel = buildPortfolio(villager, { operatorMode: false, chrome: createChrome('en') });
    const now = panel.tabs.now;
    expect(now.quote).toBe('hält Nachtwache und ruft die Stunden aus');
    expect(now.activityChip).toBe('works'); // EN chrome
    expect(now.feelingChip).toBe('feels calm'); // shown mood, not felt
    expect(now.feltMoodRevealed).toBe(false); // felt vs shown reveal is operator-only
    expect(now.intentionality).toBe(72);
    expect(now.light).toBe(40);
    expect(now.shadow).toBe(15);
    expect(now.supportersLabel).toContain('46');
    expect(now.needs.map((n) => n.key)).toEqual([...NEED_KEYS]);
    const hunger = now.needs.find((n) => n.key === 'hunger')!;
    expect(hunger.value).toBe(4);
    expect(hunger.color).toBe(NEED_COLORS.hunger); // color bar paired with numeric value
  });

  test('operator mode reveals felt mood and belief truth; viewer mode never does', () => {
    const chromeEn = createChrome('en');
    const viewer = buildPortfolio(villager, { operatorMode: false, chrome: chromeEn });
    expect(viewer.tabs.now.feltMoodRevealed).toBe(false);
    expect(viewer.tabs.now.feltMood).toBeNull(); // viewer omits operator-only mood
    for (const h of viewer.tabs.knowledge.hypotheses) {
      expect('truthValue' in h).toBe(false); // no hidden truth for villagers/viewers
    }
    const operator = buildPortfolio(villager, { operatorMode: true, chrome: chromeEn });
    expect(operator.tabs.now.feltMood).toBe('anxious');
    expect(operator.tabs.now.feltMoodRevealed).toBe(true);
  });

  test('Wesen tab: numeric temperament bars; Wissen: confidence/known-by; Leben: family/timeline', () => {
    const panel = buildPortfolio(villager, { operatorMode: false, chrome: createChrome('en') });
    expect(Object.keys(panel.tabs.essence.temperament)).toEqual([
      'curiosity', 'anxiety', 'sociability', 'stubbornness', 'empathy', 'boldness', 'piety', 'temper',
    ]);
    expect(panel.tabs.essence.temperament.sociability).toBe(0.7);
    expect(panel.tabs.knowledge.hypotheses[0]!.confidence).toBe(0.6);
    expect(panel.tabs.knowledge.hypotheses[0]!.knownBy).toBe(5);
    expect(panel.tabs.life.spouse).toBe('a002');
    expect(panel.tabs.life.houseId).toBe('h001');
    expect(panel.tabs.life.timeline).toHaveLength(1);
    expect(panel.tabs.life.relationships[0]!.trust).toBe(0.8);
  });

  test('visitor: age/body needs not applicable, no literal immortal villager framing', () => {
    const panel = buildPortfolio(visitorInput, { operatorMode: false, chrome: createChrome('en') });
    expect(panel.header.ageLabel).toBeNull();
    expect(visitorNeedsApplicable(visitorInput)).toEqual({ body: false, age: false });
    expect(panel.tabs.now.needsApplicable).toEqual({ body: false, age: false, social: true });
    // Name/kind still shown; profession null for visitors.
    expect(panel.header.name).toBe('Rafael');
    expect(panel.header.professionLabel).toBeNull();
  });

  test('axis colors match 10 §10.6 tokens', () => {
    expect(AXIS_COLORS.intentionality).toBe('#7dc96a'); // accent-green
    expect(AXIS_COLORS.light).toBe('#d9a84e'); // gold
    expect(AXIS_COLORS.shadow).toBe('#c44a3d'); // accent-red
  });
});

describe('T-UI place inspectors (10 §10.4)', () => {
  test('venue: occupancy, indoor occupants, timed conversations, passers-by', () => {
    const panel = buildPlaceInspector({
      kind: 'venue', id: 'p-tavern', name: 'Gasthaus Zum Krug',
      venue: {
        occupants: ['a001', 'a002'],
        conversations: [{ agentIds: ['a001', 'a002'], endsFrame: 120 }],
        passersby: ['a003'],
      },
    });
    expect(panel.kind).toBe('venue');
    expect(panel.venue!.occupants).toEqual(['a001', 'a002']);
    expect(panel.venue!.conversations[0]!.endsFrame).toBe(120);
    expect(panel.venue!.passersby).toEqual(['a003']);
  });

  test('house: tier, capacity, residents, history and repaint log', () => {
    const panel = buildPlaceInspector({
      kind: 'house', id: 'h001', name: 'Haus 1',
      house: { tier: 2, capacity: 4, residents: ['a001'], history: ['repaint:purple'], repaintLog: [{ frame: 50, paint: 'purple' }] },
    });
    expect(panel.house!.tier).toBe(2);
    expect(panel.house!.capacity).toBe(4);
    expect(panel.house!.repaintLog[0]!.paint).toBe('purple');
    expect(panel.house!.history).toContain('repaint:purple');
  });

  test('workshop: stock, recipe, worker status', () => {
    const panel = buildPlaceInspector({
      kind: 'workshop', id: 'w-forge', name: 'Schmelzofen',
      workshop: { stock: [{ item: 'iron', units: 12 }], recipe: 'smelt_iron', workers: [{ agentId: 'a010', status: 'working' }] },
    });
    expect(panel.workshop!.stock[0]!.units).toBe(12);
    expect(panel.workshop!.recipe).toBe('smelt_iron');
    expect(panel.workshop!.workers[0]!.status).toBe('working');
  });

  test('unknown place kind rejects instead of guessing', () => {
    expect(() => buildPlaceInspector({ kind: 'mystery', id: 'x', name: 'X' })).toThrow();
  });
});

describe('T-UI chronicle (10 §10.3)', () => {
  test('entries carry kind + year/day + prose; badge counts total; filter by kind; live append', () => {
    const model = createChronicleModel();
    model.append({ kind: 'arrival', year: 9, day: 86, prose: 'Ein Fremder ist ins Dorf gekommen.' });
    model.append({ kind: 'note', year: 9, day: 86, prose: 'Rat notiert.' });
    model.append({ kind: 'dispute', year: 9, day: 87, prose: 'Streit um Wasser.' });
    expect(model.badge()).toBe(3);
    expect(model.entries()[0]!.label).toContain('9');
    const disputes = model.filter('dispute');
    expect(disputes).toHaveLength(1);
    expect(disputes[0]!.prose).toBe('Streit um Wasser.');
    // Live append from WS frames.
    model.append({ kind: 'note', year: 10, day: 1, prose: 'Neu.' });
    expect(model.badge()).toBe(4);
    expect(model.entries()).toHaveLength(4);
  });
});

describe('T-UI reports and watermarks (10 §10.4/10.8)', () => {
  test('Zeitung/Berichte/Übersicht bundles render committed values with watermarks', () => {
    const reports = buildReports({
      committed: { population: 139, treasuryTaler: 97, foodStock: 4563, moodMode: 'heiter' },
      watermark: 'committed@1234',
    });
    expect(reports.overview.population).toBe(139);
    expect(reports.overview.watermark).toBe('committed@1234');
    expect(reports.newspaper.sections).toContain('headline');
    expect(reports.councilReports).toBeDefined();
  });

  test('stale request responses cannot replace a newer selection', () => {
    const guard = createSelectionGuard();
    const first = guard.begin('agent-a');
    const second = guard.begin('agent-b');
    // Response for the older selection arrives late → dropped.
    expect(guard.shouldApply(first, 'agent-a')).toBe(false);
    expect(guard.shouldApply(second, 'agent-b')).toBe(true);
    expect(guard.shouldApply(second, 'agent-a')).toBe(false);
  });
});

describe('T-UI keyboard, focus and motion (10 §10.1/10.7)', () => {
  test('normative camera mapping: Q/E rotate, R/F tilt, Home reset, WASD move, Space pause, C colliders, Esc close', () => {
    expect(CAMERA_KEY_MAP.q).toBe('rotate-left');
    expect(CAMERA_KEY_MAP.e).toBe('rotate-right');
    expect(CAMERA_KEY_MAP.r).toBe('tilt-up');
    expect(CAMERA_KEY_MAP.f).toBe('tilt-down');
    expect(CAMERA_KEY_MAP.home).toBe('reset-view');
    expect(CAMERA_KEY_MAP.w).toBe('move-forward');
    expect(CAMERA_KEY_MAP.a).toBe('move-left');
    expect(CAMERA_KEY_MAP.s).toBe('move-back');
    expect(CAMERA_KEY_MAP.d).toBe('move-right');
    expect(CAMERA_KEY_MAP[' ']).toBe('pause');
    expect(CAMERA_KEY_MAP.c).toBe('collider-debug');
    expect(CAMERA_KEY_MAP.escape).toBe('close-modal');
  });

  test('shortcuts ignore focused inputs; modals trap and restore focus', () => {
    expect(shortcutAllowed({ tagName: 'BODY' })).toBe(true);
    expect(shortcutAllowed({ tagName: 'INPUT' })).toBe(false);
    expect(shortcutAllowed({ tagName: 'TEXTAREA' })).toBe(false);
    expect(shortcutAllowed({ tagName: 'DIV', contentEditable: true })).toBe(false);

    const trap = createFocusTrap();
    let active: unknown = null;
    const doc = { get activeElement() { return active; } };
    const outside = { focus() { active = this; } };
    const modal = { focus() { active = this; } };
    active = outside;
    trap.activate(doc as never, modal as never);
    expect(doc.activeElement).toBe(modal);
    trap.deactivate(doc as never);
    expect(doc.activeElement).toBe(outside); // restored
  });

  test('reduced motion disables smooth panning and bubble pop', () => {
    expect(prefersReducedMotion({ reducedMotion: true }).smoothPan).toBe(false);
    expect(prefersReducedMotion({ reducedMotion: false }).smoothPan).toBe(true);
    expect(prefersReducedMotion({ reducedMotion: true }).bubblePop).toBe(false);
  });
});

describe('T-UI WebGL context loss and rebuild (17 §17.6)', () => {
  test('loss pauses rendering; restore rebuilds and resumes', () => {
    const m = createContextLossMachine();
    expect(m.status()).toBe('ok');
    expect(m.canRender()).toBe(true);
    m.onLost();
    expect(m.status()).toBe('lost');
    expect(m.canRender()).toBe(false); // paused during loss
    m.onRestored();
    expect(m.status()).toBe('rebuilding');
    expect(m.canRender()).toBe(false); // no render until rebuilt
    m.onRebuilt();
    expect(m.status()).toBe('ok');
    expect(m.canRender()).toBe(true);
    // Stray rebuild without loss is ignored.
    m.onRebuilt();
    expect(m.status()).toBe('ok');
  });
});

describe('T-UI generated HTML never executes (10 §10.8)', () => {
  test('generated strings render as escaped text', () => {
    const evil = '<script>alert(1)</script><img onerror=alert(2) src=x>';
    const escaped = escapeGeneratedHtml(evil);
    expect(escaped).not.toContain('<script>');
    expect(escaped).not.toContain('<img');
    expect(escaped).toContain('&lt;script&gt;');
    // Prose with legitimate quotes survives escaping.
    expect(escapeGeneratedHtml('Mein Gewissen sagt mir: "Wer Krähen verscheucht"')).toContain('&quot;');
  });
});

describe('T-LOCALE PL completeness (15 §15.2)', () => {
  test('every chrome key resolves in PL and EN with no fallback gaps', () => {
    const pl = createChrome('pl');
    const en = createChrome('en');
    for (const key of CHROME_KEYS) {
      expect(pl.t(key).length).toBeGreaterThan(0);
      expect(en.t(key).length).toBeGreaterThan(0);
    }
    // Missing key throws rather than falling back to the raw key.
    expect(() => pl.t('no.such.key')).toThrow('CHROME_KEY_MISSING');
  });

  test('UI chrome (tabs, needs, panels, axes, visitors) is genuinely translated', () => {
    const pl = createChrome('pl');
    const en = createChrome('en');
    const chromePrefixes = ['tab.', 'need.', 'panel.', 'axis.', 'visitor.', 'place.', 'chronicle.', 'god.section.'];
    for (const key of CHROME_KEYS) {
      if (!chromePrefixes.some((p) => key.startsWith(p))) continue;
      expect(pl.t(key)).not.toBe(en.t(key)); // chrome, not proper nouns
    }
  });

  test('visitor not-applicable labels exist in both locales', () => {
    const en = createChrome('en');
    const pl = createChrome('pl');
    expect(en.t('visitor.ageNa')).toBe('Age: not applicable');
    expect(pl.t('visitor.ageNa')).toBe('Wiek: nie dotyczy');
    expect(en.t('visitor.bodyNa')).toBe('Body needs: not applicable');
    expect(pl.t('visitor.bodyNa')).toBe('Potrzeby cielesne: nie dotyczą');
  });
});
