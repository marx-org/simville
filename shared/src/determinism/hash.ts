import { createHash } from 'node:crypto';
import { assertValidContract } from '../validate.ts';

/**
 * 18 §18.5 canonical JSON: sorted keys, finite IEEE-754 doubles in shortest round-trip
 * form, -0 normalized to 0, no whitespace. Non-finite numbers and bigints reject.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean' || t === 'string') return JSON.stringify(value);
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) throw new Error('canonicalJson: non-finite number');
    return JSON.stringify(n === 0 ? 0 : n);
  }
  if (t !== 'object') throw new Error(`canonicalJson: unsupported type ${t}`);
  if (Array.isArray(value)) {
    return '[' + value.map((item) => {
      if (item === undefined) throw new Error('canonicalJson: undefined in array');
      return canonicalJson(item);
    }).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',') + '}';
}

/** SHA-256 of canonical JSON of a value (core state only; prose and pacing excluded). */
export function stateHash(coreState: unknown): string {
  return createHash('sha256').update(canonicalJson(coreState), 'utf8').digest('hex');
}

/** Strict CoreState hash: rejects unknown/prose fields before hashing (18 §18.5). */
export function coreStateHash(coreState: unknown): string {
  assertValidContract('CoreState', coreState);
  return stateHash(coreState);
}
