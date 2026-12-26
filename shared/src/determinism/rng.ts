import { createHash } from 'node:crypto';
import { canonicalJson } from './hash.ts';

const MASK64 = (1n << 64n) - 1n;

const rotl = (x: bigint, k: number): bigint =>
  (((x << BigInt(k)) | (x >> BigInt(64 - k))) & MASK64);

/** 03 §3.14 xoshiro256** state; all-zero state is replaced by [1,0,0,0]. */
export class RngState {
  readonly words: [bigint, bigint, bigint, bigint];

  constructor(words: readonly bigint[]) {
    if (words.length !== 4) throw new Error('RngState requires 4 unsigned 64-bit words');
    const masked = words.map((w) => {
      if (w < 0n || w > MASK64) throw new Error('RngState words must be unsigned 64-bit');
      return w;
    }) as [bigint, bigint, bigint, bigint];
    this.words = masked.every((w) => w === 0n) ? [1n, 0n, 0n, 0n] : masked;
  }

  /** One xoshiro256** step: result = rotl(s1*5,7)*9 mod 2^64. */
  nextRaw(): bigint {
    const [s0, s1, s2, s3] = this.words;
    const result = (rotl((s1! * 5n) & MASK64, 7) * 9n) & MASK64;
    const t = (s1! << 17n) & MASK64;
    const n2 = s2! ^ s0!;
    const n3 = s3! ^ s1!;
    const n1 = s1! ^ n2;
    const n0 = s0! ^ n3;
    const nn2 = n2 ^ t;
    const nn3 = rotl(n3, 45);
    this.words[0] = n0;
    this.words[1] = n1;
    this.words[2] = nn2 & MASK64;
    this.words[3] = nn3;
    return result;
  }
}

/** SHA-256 of UTF-8 canonical JSON of the typed key array (no locale sort or wall time). */
export function rngKeyDigest(key: readonly unknown[]): string {
  return createHash('sha256').update(canonicalJson(key), 'utf8').digest('hex');
}

export function createRngSubstream(key: readonly unknown[]): RngState {
  const digest = rngKeyDigest(key);
  const words: bigint[] = [];
  for (let i = 0; i < 4; i++) {
    words.push(BigInt('0x' + digest.slice(i * 16, i * 16 + 16)));
  }
  return new RngState(words);
}

/** Uniform unit draw (result >> 11) / 2^53, strictly < 1. */
export function uniformUnit(rng: RngState): number {
  return Number(rng.nextRaw() >> 11n) / 9007199254740992;
}

/** Inclusive integer in [l, h] using descending Fisher-Yates-friendly interval. */
export function inclusiveInt(rng: RngState, l: number, h: number): number {
  if (!Number.isSafeInteger(l) || !Number.isSafeInteger(h) || l > h) {
    throw new Error(`Invalid inclusive integer range [${l}, ${h}]`);
  }
  return l + Math.floor(uniformUnit(rng) * (h - l + 1));
}

/** Descending Fisher-Yates shuffle; never mutates the input array. */
export function shuffleDescending<T>(items: readonly T[], rng: RngState): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = inclusiveInt(rng, 0, i);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}
