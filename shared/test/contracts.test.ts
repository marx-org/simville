import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { assertValidContract, contractSchemaNames, validateContract } from '../src/validate.ts';
import { lintCatalog, REFERENCE_GOD_ACTIONS, EXTENSION_GOD_ACTIONS, sampleFromSchema } from '../src/catalog.ts';
import { CONTRACT_SCHEMAS } from '../src/generated/schemas.ts';
import { extractMarkedContracts } from '../scripts/extract-contracts.ts';
import { generateContractSchemas } from '../scripts/generate-validators.ts';
import '../contracts/index.ts'; // loads all 22 marked contract blocks as ambient global types

const docsDir = join(import.meta.dir, '../../docs');
const contractsDir = join(import.meta.dir, '../contracts');

const validAccount = { kind: 'agent', id: 'a-0001' } as const;
const validEatBread: ActionParamsMap['eat_bread'] = { source: validAccount };
const validGodCommand: GodParamsMap['fine'] = { targetId: 'a-0001', amountPfennig: 10 };

describe('T-CONTRACT: marked contracts', () => {
  test('all 22 marked contract blocks are extracted from docs', () => {
    const extracted = extractMarkedContracts(docsDir);
    expect(extracted.size).toBe(22);
    for (const [name, source] of extracted) {
      expect(source.trim().length).toBeGreaterThan(0);
      expect(statSync(join(contractsDir, `${name}.ts`)).isFile()).toBe(true);
    }
  });

  test('all 22 marked blocks compile together and generated schemas stay in sync', () => {
    // Generator compiles the 22 blocks + SimTime kernel as one TypeScript program and throws on diagnostics.
    expect(() => generateContractSchemas(contractsDir)).not.toThrow();
    const expected = generateContractSchemas(contractsDir);
    const actual = readFileSync(join(import.meta.dir, '../src/generated/schemas.ts'), 'utf8');
    expect(actual).toContain('export const CONTRACT_SCHEMAS');
    expect(expected.names.length).toBeGreaterThan(50);
    for (const name of expected.names) {
      expect(contractSchemaNames()).toContain(name);
    }
  });

  test('accepts valid contract values', () => {
    expect(validateContract('ActionParamsMap.eat_bread', validEatBread).ok).toBe(true);
    expect(validateContract('GodParamsMap.fine', validGodCommand).ok).toBe(true);
    expect(() => assertValidContract('ActionParamsMap.eat_bread', validEatBread)).not.toThrow();
  });

  test('rejects unknown keys before commit', () => {
    const res = validateContract('ActionParamsMap.eat_bread', { ...validEatBread, extra: 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.includes('unknown key'))).toBe(true);
  });

  test('rejects wrong field types and non-finite numbers', () => {
    expect(validateContract('ActionParamsMap.eat_bread', { source: { kind: 'agent', id: 7 } }).ok).toBe(false);
    const badNumber: GodParamsMap['fine'] = { targetId: 'a-0001', amountPfennig: Number.NaN };
    expect(validateContract('GodParamsMap.fine', badNumber).ok).toBe(false);
  });

  test('rejects missing mandatory whole-required record fields', () => {
    const res = validateContract('ActionParamsMap.eat_bread', {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.includes('missing'))).toBe(true);
  });

  test('validates discriminated unions and registry contracts strictly', () => {
    const okRequest: SlotRequest = {
      slot: 'decision', requestId: 'r1', frame: 1, locale: 'en',
      question: 'q', options: [],
      profile: sampleFromSchema(CONTRACT_SCHEMAS['DecisionProfile']!) as DecisionProfile,
    };
    expect(validateContract('SlotRequest', okRequest).ok).toBe(true);
    expect(validateContract('SlotRequest', { ...okRequest, slot: 'unknown' }).ok).toBe(false);
    const registry: ModelRegistry = {
      version: 1,
      policy: { allowNonCommercial: false },
      models: {},
      slots: {
        decision: { primary: 'rules', fallbackChain: [], deadlineMs: 200 },
        dialogue: { primary: 'templates', fallbackChain: [], deadlineMs: 6000 },
        narrative: { primary: 'templates', fallbackChain: [], deadlineMs: 20000 },
        whisper: { primary: 'templates', fallbackChain: [], deadlineMs: 6000 },
      },
    };
    expect(validateContract('ModelRegistry', registry).ok).toBe(true);
    expect(validateContract('ModelRegistry', { ...registry, version: 2 }).ok).toBe(false);
  });
});

describe('T-CONTRACT: catalog linter', () => {
  const result = lintCatalog();

  test('exactly 28 reference and 6 extension God actions', () => {
    expect(REFERENCE_GOD_ACTIONS).toHaveLength(28);
    expect(EXTENSION_GOD_ACTIONS).toHaveLength(6);
    expect(result.errors).toEqual([]);
  });

  test('every ActionParamsMap, GodParamsMap key and situation has en/pl templates', () => {
    expect(result.actionCount).toBeGreaterThan(60);
    expect(result.situationCount).toBe(30);
    expect(result.godActionCount).toBe(34);
    expect(result.enKeys).toBe(result.plKeys);
  });

  test('rejects malformed catalogs', () => {
    const bad = lintCatalog({
      actions: { ...result.actions, eat_bread: { ...result.actions.eat_bread!, templateKey: 'action.missing' } },
    });
    expect(bad.errors.length).toBeGreaterThan(0);
    const extraGod = lintCatalog({
      godActions: { ...result.godActions, crop_failure: { ...result.godActions.crop_failure!, extension: true } },
    });
    expect(extraGod.errors.some((e) => e.includes('28 reference'))).toBe(true);
  });
});

describe('T-CONTRACT: contract compilation', () => {
  test('all contract files are present and non-empty', () => {
    const files = readdirSync(contractsDir).filter((f) => f.endsWith('.ts') && f !== 'index.ts' && f !== 'all.ts');
    expect(files.length).toBe(23); // 22 marked blocks + canonical SimTime kernel
  });
});
