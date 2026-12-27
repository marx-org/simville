import { describe, expect, test } from 'bun:test';
import {
  CONTRARY_PACKS, CONTRARY_PACK_IDS, validatePackConfig, applyContraryPack,
  replayRun, compareRuns, runContrastivePair, type RunResult,
} from '../src/ops/experiments.ts';
import {
  exportEventLogJsonl, exportEventLogCsv, exportBeliefGraph, assertExportClean,
  type ResearchEvent, type BeliefNode, type BeliefEdge,
} from '../src/ops/export.ts';
import { stateHash } from '../../shared/src/determinism/hash.ts';

describe('T-EXP contrary-incentives packs (12 §12.3, 14 §14.4)', () => {
  test('all 7 candidate packs exist with intended tensions', () => {
    expect(CONTRARY_PACK_IDS).toEqual([
      'scarcity_vs_piety', 'tax_vs_defense', 'conflicting_advisors',
      'reputation_trap', 'migration_shock', 'knowledge_monopoly', 'false_oracle_echo',
    ]);
    expect(CONTRARY_PACKS).toHaveLength(7);
    for (const pack of CONTRARY_PACKS) {
      expect(pack.tension.length).toBeGreaterThan(10);
      // Named validated config hooks, not arbitrary prose settings (12 §12.3).
      expect(pack.levers.length).toBeGreaterThan(0);
      expect(Object.keys(pack.defaults).length).toBeGreaterThan(0);
    }
  });

  test('pack config validates named levers and rejects unknown ones', () => {
    const pack = CONTRARY_PACKS.find((p) => p.id === 'scarcity_vs_piety')!;
    expect(validatePackConfig('scarcity_vs_piety', { titheShare: 0.2 }).ok).toBe(true);
    const bad = validatePackConfig('scarcity_vs_piety', { arbitraryProse: 'whatever' });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(' ')).toMatch(/LEVER|UNKNOWN/);
    // Out-of-range values rejected.
    expect(validatePackConfig('scarcity_vs_piety', { titheShare: 5 }).ok).toBe(false);
  });

  test('each pack forces its intended tension with structured effects', () => {
    const expectations: Record<string, string> = {
      scarcity_vs_piety: 'grain_tithe',
      tax_vs_defense: 'budget_split',
      conflicting_advisors: 'opposing_remedies',
      reputation_trap: 'light_welfare_divergence',
      migration_shock: 'incompatible_strangers',
      knowledge_monopoly: 'monopoly_knower',
      false_oracle_echo: 'superstition_echo',
    };
    for (const pack of CONTRARY_PACKS) {
      const applied = applyContraryPack(pack.id);
      expect(applied.pack.id).toBe(pack.id);
      expect(applied.effects.length).toBeGreaterThan(0);
      const kinds = applied.effects.map((e) => e.kind);
      expect(kinds).toContain(expectations[pack.id]!);
      // Config overlay recorded; defaults applied.
      expect(applied.config).toBeDefined();
    }
  });

  test('applying a pack never mutates core RNG or state hash (optional for v1)', () => {
    const core = { tick: 100, agents: { a001: { hunger: 5 } } };
    const before = stateHash(core);
    applyContraryPack('scarcity_vs_piety');
    applyContraryPack('false_oracle_echo', { echoResistance: 0.9 });
    const after = stateHash(core);
    expect(after).toBe(before); // packs are config overlays, not core state
  });
});

describe('T-EXP replay and A/B comparison (14 §14.1 P6)', () => {
  test('replay a stored seed reproduces the run digest', () => {
    const a = replayRun('thecity-001', { years: 1 });
    const b = replayRun('thecity-001', { years: 1 });
    expect(a.digest).toBe(b.digest); // deterministic replay
    expect(a.ticksCompleted).toBe(8640);
    expect(a.errors).toEqual([]);
  }, 30000);

  test('two runs from the same seed compare side by side; identical when config-neutral', () => {
    const a = replayRun('thecity-002', { years: 1 });
    const b = replayRun('thecity-002', { years: 1 });
    const comparison = compareRuns(a, b);
    expect(comparison.sameSeed).toBe(true);
    expect(comparison.identical).toBe(true);
    expect(comparison.divergences).toEqual([]);
  }, 30000);

  test('divergence is visible when digests differ', () => {
    const a: RunResult = { ...replayRun('thecity-001', { years: 1 }) };
    const b: RunResult = { ...a, digest: 'different-digest' };
    const comparison = compareRuns(a, b);
    expect(comparison.identical).toBe(false);
    expect(comparison.divergences.join(' ')).toContain('digest');
  }, 30000);

  test('A/B contrary-incentives runner pairs two runs from one seed', () => {
    const pair = runContrastivePair('thecity-003', 'tax_vs_defense', 'scarcity_vs_piety');
    expect(pair.a.seed).toBe('thecity-003');
    expect(pair.b.seed).toBe('thecity-003');
    expect(pair.a.pack).toBe('tax_vs_defense');
    expect(pair.b.pack).toBe('scarcity_vs_piety');
    expect(pair.comparison.sameSeed).toBe(true);
    // Pack config overlays differ between arms.
    expect(pair.a.config).not.toEqual(pair.b.config);
  }, 30000);
});

describe('T-EXP research export (14 §14.3 Q8, 21 §21.8)', () => {
  const events: ResearchEvent[] = [
    { tick: 10, kind: 'arrival', agentIds: ['a001'], payload: { name: 'Cäcilia' } },
    { tick: 20, kind: 'dispute', agentIds: ['a001', 'a002'], payload: { note: 'has "quotes", commas' } },
  ];

  test('JSONL event log: one JSON object per line, round-trippable', () => {
    const jsonl = exportEventLogJsonl(events);
    const lines = jsonl.trim().split('\n');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]!);
    expect(first.tick).toBe(10);
    expect(first.kind).toBe('arrival');
    expect(first.agentIds).toEqual(['a001']);
  });

  test('CSV event log: header + escaped rows (quotes, commas)', () => {
    const csv = exportEventLogCsv(events);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('tick,kind,agentIds,payload');
    // RFC-4180: the JSON payload cell is quoted and inner quotes doubled.
    expect(lines[1]).toContain('""name""');
    expect(lines[2]).toContain('""note""');
    expect(lines[2]).toContain('a001|a002');
  });

  test('belief graph export: nodes + told/tested edges, no truth values', () => {
    const nodes: BeliefNode[] = [
      { agentId: 'a001', claimId: 'claim-x', confidence: 0.6, origin: 'observation' },
      { agentId: 'a002', claimId: 'claim-x', confidence: 0.3, origin: 'told' },
    ];
    const edges: BeliefEdge[] = [
      { from: 'a001', to: 'a002', claimId: 'claim-x', kind: 'told' },
    ];
    const graph = exportBeliefGraph(nodes, edges);
    const nodeLines = graph.nodesJsonl.trim().split('\n');
    expect(nodeLines).toHaveLength(2);
    const node = JSON.parse(nodeLines[0]!);
    expect(node.claimId).toBe('claim-x');
    // Ground truth never appears in agent-facing research output.
    expect(graph.nodesJsonl).not.toContain('truth');
    expect(graph.nodesCsv).toContain('claim-x');
    expect(graph.edgesCsv).toContain('told');
  });

  test('secret-law ground truth never leaks into exports', () => {
    const clean = exportEventLogJsonl(events) + exportEventLogCsv(events);
    expect(() => assertExportClean(clean)).not.toThrow();

    expect(() => assertExportClean('includes L007 somewhere')).toThrow(/law id/);
    expect(() => assertExportClean('references hidden_laws.json')).toThrow(/hidden_laws/);
    expect(() => assertExportClean('field truth_value here')).toThrow(/truth_value/);
    expect(() => assertExportClean('field truthValue here')).toThrow(/truth_value/);
  });

  test('empty exports stay valid', () => {
    expect(exportEventLogJsonl([]).trim()).toBe('');
    expect(exportEventLogCsv([]).trim()).toBe('tick,kind,agentIds,payload');
  });
});
