import { describe, expect, test } from 'bun:test';
import { RngState, createRngSubstream, rngKeyDigest, uniformUnit, inclusiveInt, shuffleDescending } from '../src/determinism/rng.ts';
import * as detmath from '../src/determinism/detmath.ts';
import { canonicalJson, stateHash } from '../src/determinism/hash.ts';
import { readFileSync } from 'node:fs';
import { coreStateHash } from '../src/determinism/hash.ts';
import { CONTRACT_SCHEMAS } from '../src/generated/schemas.ts';
import { sampleFromSchema } from '../src/sample.ts';

describe('deterministic RNG: xoshiro256**', () => {
  test('golden fixture state [1,2,3,4] first raw result 11520', () => {
    const rng = new RngState([1n, 2n, 3n, 4n]);
    expect(rng.nextRaw()).toBe(11520n);
  });

  test('seed key SHA-256 produces 4 big-endian words; all-zero state replaced', () => {
    const digest = rngKeyDigest(['thecity-001', 0, 'genesis:age', 'a-0001', 0]);
    expect(digest.length).toBe(64);
    const zero = new RngState([0n, 0n, 0n, 0n]);
    expect(zero.words).toEqual([1n, 0n, 0n, 0n]);
    const a = createRngSubstream(['thecity-001', 5, 'needs', 'a-0001', 0]);
    const b = createRngSubstream(['thecity-001', 5, 'needs', 'a-0001', 0]);
    expect([a.nextRaw(), a.nextRaw()]).toEqual([b.nextRaw(), b.nextRaw()]);
  });

  test('uniform draw in [0,1) and inclusive integer/shuffle deterministic', () => {
    const rng = createRngSubstream(['thecity-001', 1, 'market', null, 0]);
    for (let i = 0; i < 1000; i++) {
      const u = uniformUnit(rng);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
    const ints = [createRngSubstream(['s', 1, 'x', null, 0]), createRngSubstream(['s', 1, 'x', null, 0])];
    for (let i = 0; i < 50; i++) {
      const v = inclusiveInt(ints[0]!, 3, 7);
      expect(v).toBe(inclusiveInt(ints[1]!, 3, 7));
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
    const s1 = shuffleDescending([1, 2, 3, 4, 5, 6], createRngSubstream(['s', 1, 'shuffle', null, 0]));
    const s2 = shuffleDescending([1, 2, 3, 4, 5, 6], createRngSubstream(['s', 1, 'shuffle', null, 0]));
    expect(s1).toEqual(s2);
    expect([...s1].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test('substreams are independent of other actors', () => {
    const a1 = createRngSubstream(['s', 10, 'action', 'a-0001', 0]).nextRaw();
    const a2 = createRngSubstream(['s', 10, 'action', 'a-0002', 0]).nextRaw();
    const withOther = createRngSubstream(['s', 10, 'action', 'a-0001', 0]).nextRaw();
    expect(a1).toBe(withOther);
    expect(a1).not.toBe(a2);
  });
});

describe('detmath fixed module', () => {
  test('golden fixtures', () => {
    expect(detmath.exp(0)).toBe(1);
    expect(detmath.log(1)).toBe(0);
    expect(detmath.sqrt(4)).toBeCloseTo(2, 12);
    expect(detmath.sigmoid(0)).toBe(0.5);
    expect(detmath.pow(0.5, 2)).toBeCloseTo(0.25, 12);
    expect(detmath.sin(0)).toBe(0);
    expect(detmath.cos(0)).toBe(1);
    expect(Math.abs(detmath.atan2(1, 0) - Math.PI / 2)).toBeLessThanOrEqual(1e-12);
    expect(detmath.pow(0, 0)).toBe(1);
    expect(detmath.pow(0, 2)).toBe(0);
  });

  test('relative error <= 1e-12 within declared domains', () => {
    const close = (actual: number, expected: number) => {
      const err = Math.abs(actual - expected);
      expect(err <= 1e-12 || err <= Math.abs(expected) * 1e-12).toBe(true);
    };
    for (const x of [-80, -12.5, -1, -0.001, 0, 0.001, 1, 12.5, 80]) close(detmath.exp(x), Math.exp(x));
    for (const x of [1e-6, 0.5, 1, 2, 10, 1e6]) close(detmath.log(x), Math.log(x));
    for (const x of [0, 1e-6, 0.5, 2, 4, 9, 100, 1e6]) close(detmath.sqrt(x), Math.sqrt(x));
    for (const x of [-20, -2, 0, 2, 20]) close(detmath.sigmoid(x), 1 / (1 + Math.exp(-x)));
    for (const x of [-1.5, -0.7, 0, 0.7, 1.5]) { close(detmath.sin(x), Math.sin(x)); close(detmath.cos(x), Math.cos(x)); }
    for (const [y, x] of [[1, 1], [-1, 1], [1, -1], [0, 1], [1, 0], [3, 4], [-3, -4]] as const) {
      close(detmath.atan2(y, x), Math.atan2(y, x));
    }
  });

  test('detmath source contains no native transcendental Math calls', () => {
    const src = readFileSync(new URL('../src/determinism/detmath.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/Math\.(exp|log|sqrt|sin|cos|tan|atan|atan2|cbrt|expm1|log1p|pow)\s*\(/);
  });

  test('rejects invalid and non-finite inputs', () => {
    expect(() => detmath.exp(Number.NaN)).toThrow();
    expect(() => detmath.log(0)).toThrow();
    expect(() => detmath.log(-1)).toThrow();
    expect(() => detmath.sqrt(-1)).toThrow();
    expect(() => detmath.pow(-2, 0.5)).toThrow();
    expect(() => detmath.pow(Number.POSITIVE_INFINITY, 2)).toThrow();
  });
});

describe('canonical JSON and state_hash', () => {
  test('sorted keys, shortest round-trip doubles, -0 normalized, no whitespace', () => {
    expect(canonicalJson({ b: 1, a: -0, c: { z: 0.5, y: [1, 2] } }))
      .toBe('{"a":0,"b":1,"c":{"y":[1,2],"z":0.5}}');
  });

  test('rejects non-finite numbers and bigints', () => {
    expect(() => canonicalJson({ x: Number.NaN })).toThrow();
    expect(() => canonicalJson({ x: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => canonicalJson({ x: 1n })).toThrow();
  });

  test('state_hash stable across key order and sensitive to core content', () => {
    const core = { tick: 5, agents: { 'a-1': { health: 90 } }, village: { treasury: 28000 } };
    const reordered = { village: { treasury: 28000 }, tick: 5, agents: { 'a-1': { health: 90 } } };
    expect(canonicalJson(core)).toBe(canonicalJson(reordered));
    expect(stateHash(core)).toBe(stateHash(reordered));
    expect(stateHash(core)).toMatch(/^[0-9a-f]{64}$/);
    expect(stateHash(core)).not.toBe(stateHash({ ...core, village: { treasury: 27999 } }));
  });

  test('coreStateHash rejects prose fields before hashing', () => {
    const core = sampleFromSchema(CONTRACT_SCHEMAS['CoreState']!) as Record<string, unknown>;
    expect(coreStateHash(core)).toMatch(/^[0-9a-f]{64}$/);
    expect(() => coreStateHash({ ...core, chronicleText: {} })).toThrow();
  });
});
