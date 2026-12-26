#!/usr/bin/env bun
/**
 * `thecity model-check <model-id> --slot <slot>` (07 §7.12).
 * Usage: bun backend/scripts/model-check.ts <model-id> --slot <slot> [--config config/models.json]
 */
import { modelCheck, type ModelCheckReport } from '../src/inference/model-check.ts';
import type { Slot } from '../src/inference/registry.ts';

const args = process.argv.slice(2);
const modelId = args.find((a) => !a.startsWith('--'));
const slotIdx = args.indexOf('--slot');
const slot = slotIdx >= 0 ? args[slotIdx + 1] : undefined;
const configIdx = args.indexOf('--config');
const configPath = (configIdx >= 0 ? args[configIdx + 1] : undefined) ?? 'config/models.json';

if (!modelId || !slot) {
  console.error('usage: thecity model-check <model-id> --slot <decision|dialogue|narrative|whisper> [--config path]');
  process.exit(2);
}
if (!['decision', 'dialogue', 'narrative', 'whisper'].includes(slot)) {
  console.error(`unknown slot ${slot}`);
  process.exit(2);
}

const file = Bun.file(configPath);
if (!(await file.exists())) {
  console.error(`config not found: ${configPath}`);
  process.exit(2);
}
const config = await file.json();

const report: ModelCheckReport = await modelCheck(config, modelId, slot as Slot);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
