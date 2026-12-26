import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * 21 §21.8 secrecy gate (13 §13.2): prompt builders must never reference the
 * hidden law table (`hidden_laws.json`), law ids (L001–L025) or the
 * `truth_value` / `truthValue` fields. Scanned sources: inference adapters,
 * prose, mind and decision pipeline. The law engine itself
 * (`backend/src/sim/hidden-laws.ts`) is exempt — it is the table's owner.
 */

const ROOT = resolve(import.meta.dir, '../..');

const SCAN_FILES = [
  'backend/src/sim/prose.ts',
  'backend/src/sim/mind.ts',
  'backend/src/sim/decision-pipeline.ts',
  'backend/src/inference/jeff.ts',
  'backend/src/inference/registry.ts',
  'backend/src/inference/openai-chat.ts',
  'backend/src/inference/gateway.ts',
  'backend/src/inference/logprobs.ts',
];

const FORBIDDEN = [
  { pattern: /hidden_laws/, label: 'hidden_laws reference' },
  { pattern: /truth_value|truthValue/, label: 'truth_value field' },
  { pattern: /\bL\d{3}\b/, label: 'hidden law id' },
];

let violations = 0;
for (const rel of SCAN_FILES) {
  const path = join(ROOT, rel);
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch {
    continue; // file not present yet
  }
  const lines = source.split('\n');
  lines.forEach((line, i) => {
    for (const { pattern, label } of FORBIDDEN) {
      if (pattern.test(line)) {
        violations++;
        console.error(`SECRETS VIOLATION ${rel}:${i + 1}: ${label} → ${line.trim()}`);
      }
    }
  });
}

if (violations > 0) {
  console.error(`secrets-scan: ${violations} violation(s)`);
  process.exit(1);
}
console.log('secrets-scan: clean — no hidden-law material in prompt builders');
