import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  filterTrainingPairs, buildDataset, scanDatasetForSecrets, trainingManifest,
  PROMOTION_TARGETS, type InferenceLogEntry,
} from '../src/ops/distillation.ts';

/**
 * 07 §7.9 distillation dataset builder: reads inference_log exports (JSONL,
 * one entry per line), filters to ≥100k training pairs, splits with whole-
 * conversation + season holdout, scans for secret strings and records the
 * teacher-license manifest.
 *
 * Usage: bun backend/scripts/distill-dataset.ts <inference-log.jsonl> [--season winter] [--holdout 0.2]
 */

const args = process.argv.slice(2);
const inputPath = args.find((a) => !a.startsWith('--'));
if (!inputPath) {
  console.error('usage: bun backend/scripts/distill-dataset.ts <inference-log.jsonl> [--season winter] [--holdout 0.2]');
  process.exit(1);
}

const argValue = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};

const entries: InferenceLogEntry[] = [];
for (const line of readFileSync(resolve(inputPath), 'utf8').split('\n')) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  entries.push(JSON.parse(trimmed) as InferenceLogEntry);
}

const pairs = filterTrainingPairs(entries);
const dataset = buildDataset(pairs, {
  holdoutSeason: argValue('season', 'winter') as 'spring' | 'summer' | 'autumn' | 'winter',
  holdoutFraction: Number(argValue('holdout', '0.2')),
});

const violations = scanDatasetForSecrets(pairs);
if (violations.length > 0) {
  console.error(`SECRET VIOLATIONS: ${violations.length} — dataset rejected`);
  for (const v of violations.slice(0, 10)) console.error(`  ${v}`);
  process.exit(1);
}

const manifest = trainingManifest({
  teacherModel: 'nemotron-30b',
  teacherLicense: 'NVIDIA-Nemotron-Open-Model-License',
  baseModel: 'local-4b-base',
  loraRank: 16,
  locales: ['en', 'pl'],
});

const report = {
  generatedAt: new Date().toISOString(),
  entries: entries.length,
  filteredPairs: pairs.length,
  dataset: {
    total: dataset.total,
    train: dataset.train.length,
    holdout: dataset.holdout.length,
    holdoutSeason: dataset.holdoutSeason,
    separateCategoryHeads: dataset.separate.categoryHeads,
  },
  promotionTargets: PROMOTION_TARGETS,
  manifest,
  note: pairs.length < PROMOTION_TARGETS.minFilteredPairs
    ? `below ${PROMOTION_TARGETS.minFilteredPairs} pairs (~4 days at 1,000/h) — keep collecting`
    : 'collection target reached',
};

console.log(JSON.stringify(report, null, 2));
