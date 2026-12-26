import { createHash } from 'node:crypto';
import '../../../shared/contracts/index.ts';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { validateModelEndpoint } from './endpoint.ts';

export const SLOTS = ['decision', 'dialogue', 'narrative', 'whisper'] as const;
export type Slot = (typeof SLOTS)[number];

export const BUILTIN_BINDINGS = ['rules', 'templates', 'structured-templates', 'noop'] as const;
export type BuiltinBinding = (typeof BUILTIN_BINDINGS)[number];

const ADAPTERS = new Set(['jeff-http', 'openai-chat', 'openai-logprobs']);
const PROSE_SLOTS: Slot[] = ['dialogue', 'narrative', 'whisper'];
const PROSE_TERMINALS = new Set(['templates', 'structured-templates']);

type ModelConfig = {
  adapter: string; endpoint: string; modelId: string;
  license?: { id?: string; commercialUse?: boolean | 'unknown'; url?: string; codeLicense?: string; notes?: string };
  capabilities?: string[];
  limits?: Record<string, number | undefined>;
  promptProfile?: string;
  weights?: string; serve?: string; notes?: string;
  [key: string]: unknown;
};

type SlotBindingConfig = {
  primary: string; fallbackChain?: string[]; deadlineMs: number; tickFraction?: number; shadow?: string;
};

export type RegistryConfig = {
  version: number;
  policy: { allowNonCommercial: boolean };
  models: Record<string, ModelConfig>;
  slots: Record<Slot, SlotBindingConfig>;
  routing?: { when: { slot: Slot; event: string }; prefer: string }[];
};

const inRange = (v: number | undefined, lo: number, hi: number): boolean =>
  v !== undefined && Number.isFinite(v) && v >= lo && v <= hi;

/** 07 §7.3/7.15 semantic validation of the declarative registry. */
export function validateRegistry(config: unknown): { errors: string[] } {
  const errors: string[] = [];
  const cfg = config as Partial<RegistryConfig> | null;
  if (!cfg || typeof cfg !== 'object') return { errors: ['REGISTRY_INVALID: not an object'] };
  if (cfg.version !== 1) errors.push('REGISTRY_INVALID: version must be 1');
  if (!cfg.policy || typeof cfg.policy.allowNonCommercial !== 'boolean') {
    errors.push('REGISTRY_INVALID: policy.allowNonCommercial required');
  }
  const models = cfg.models ?? {};
  const slots = cfg.slots ?? ({} as Record<Slot, SlotBindingConfig>);

  for (const [key, model] of Object.entries(models)) {
    if ((BUILTIN_BINDINGS as readonly string[]).includes(key)) {
      errors.push(`MODEL_KEY_COLLIDES_WITH_BUILTIN: model key ${key} collides with builtin binding`);
    }
    if (!ADAPTERS.has(model.adapter)) errors.push(`MODEL_ADAPTER_INVALID: ${key} adapter ${String(model.adapter)}`);
    const endpoint = validateModelEndpoint(String(model.endpoint ?? ''));
    if (!endpoint.ok) errors.push(`MODEL_ENDPOINT_NOT_ALLOWLISTED: ${key} ${endpoint.reason}`);
    if (typeof model.modelId !== 'string' || !model.modelId) errors.push(`MODEL_ID_MISSING: ${key}`);
    const license = model.license;
    if (!license || typeof license.id !== 'string' || !license.id) {
      errors.push(`LICENSE_MISSING: ${key}`);
    } else if (cfg.policy && cfg.policy.allowNonCommercial === false) {
      if (license.commercialUse === false) errors.push(`NON_COMMERCIAL_FORBIDDEN: ${key} license ${license.id}`);
      if (license.commercialUse === 'unknown') errors.push(`LICENSE_UNKNOWN_FORBIDDEN: ${key} commercialUse unknown under commercial-safe policy`);
    }
    const caps = model.capabilities ?? [];
    if (caps.length === 0) errors.push(`CAPABILITIES_EMPTY: ${key}`);
    for (const cap of caps) {
      if (!(SLOTS as readonly string[]).includes(cap)) errors.push(`CAPABILITY_UNKNOWN: ${key} ${cap}`);
    }
    const limits = model.limits ?? {};
    if (!inRange(limits.maxConcurrency, 1, 64)) errors.push(`LIMIT_CONCURRENCY_RANGE: ${key}`);
    if (limits.maxQueue !== undefined && !inRange(limits.maxQueue, 0, 1024)) errors.push(`LIMIT_QUEUE_RANGE: ${key}`);
    if (limits.maxContextTokens !== undefined && !(limits.maxContextTokens > 0)) errors.push(`LIMIT_CONTEXT_RANGE: ${key}`);
    if (limits.deadlineMs !== undefined && !inRange(limits.deadlineMs, 1, 60000)) errors.push(`LIMIT_DEADLINE_RANGE: ${key}`);
    if (limits.dialogueDeadlineMs !== undefined && !inRange(limits.dialogueDeadlineMs, 1, 60000)) errors.push(`LIMIT_DIALOGUE_DEADLINE_RANGE: ${key}`);
    if (limits.narrativeDeadlineMs !== undefined && !inRange(limits.narrativeDeadlineMs, 1, 60000)) errors.push(`LIMIT_NARRATIVE_DEADLINE_RANGE: ${key}`);
  }

  const resolves = (name: string): { kind: 'model' | 'builtin'; model?: ModelConfig } | null => {
    if ((BUILTIN_BINDINGS as readonly string[]).includes(name)) return { kind: 'builtin' };
    const model = models[name];
    return model ? { kind: 'model', model } : null;
  };

  for (const slot of SLOTS) {
    const binding = slots[slot];
    if (!binding || typeof binding.primary !== 'string') {
      errors.push(`SLOT_MISSING: ${slot} has no binding`);
      continue;
    }
    const chain = [binding.primary, ...(binding.fallbackChain ?? [])];
    for (const name of chain) {
      const target = resolves(name);
      if (!target) { errors.push(`UNRESOLVED_REFERENCE: ${slot} chain references ${name}`); continue; }
      if (target.kind === 'model') {
        if (!(target.model!.capabilities ?? []).includes(slot)) {
          errors.push(`CAPABILITY_MISMATCH: ${slot} chain entry ${name} lacks capability`);
        }
      } else if (name === 'noop' && slot === 'decision') {
        errors.push(`NOOP_INVALID_FOR_DECISION: noop is never valid for decisions`);
      }
    }
    if (binding.shadow) {
      const shadow = resolves(binding.shadow);
      if (!shadow) errors.push(`UNRESOLVED_REFERENCE: ${slot} shadow references ${binding.shadow}`);
      else if (shadow.kind === 'model' && !(shadow.model!.capabilities ?? []).includes(slot)) {
        errors.push(`CAPABILITY_MISMATCH: ${slot} shadow ${binding.shadow} lacks capability`);
      }
    }
    if (!inRange(binding.deadlineMs, 1, 60000)) errors.push(`SLOT_DEADLINE_RANGE: ${slot}`);
    if (binding.tickFraction !== undefined && !(binding.tickFraction > 0 && binding.tickFraction <= 1)) {
      errors.push(`SLOT_TICKFRACTION_RANGE: ${slot}`);
    }
    // Guaranteed terminal (07 §7.3): decisions end in rules; prose ends in same-language templates.
    if (slot === 'decision' && !chain.includes('rules')) {
      errors.push(`TERMINAL_MISSING: decision chain for ${slot} has no rules terminal`);
    }
    if (PROSE_SLOTS.includes(slot) && !chain.some((n) => PROSE_TERMINALS.has(n))) {
      errors.push(`TERMINAL_MISSING: prose chain for ${slot} has no templates terminal`);
    }
  }

  for (const rule of cfg.routing ?? []) {
    if (!(SLOTS as readonly string[]).includes(rule.when?.slot)) errors.push('ROUTING_SLOT_UNKNOWN');
    if (typeof rule.when?.event !== 'string' || !rule.when.event) errors.push('ROUTING_EVENT_INVALID');
    const target = resolves(String(rule.prefer ?? ''));
    if (!target) errors.push(`UNRESOLVED_REFERENCE: routing prefer ${String(rule.prefer)}`);
    else if (target.kind === 'model' && !(target.model!.capabilities ?? []).includes(rule.when.slot)) {
      errors.push(`CAPABILITY_MISMATCH: routing prefer ${String(rule.prefer)} lacks capability`);
    }
  }

  return { errors };
}

/** 07 §7.15: SHA-256 of canonical normalized config excluding credentials/serve hints. */
export function revisionOf(config: unknown): string {
  const cfg = config as { models?: Record<string, ModelConfig> };
  const normalized = JSON.parse(JSON.stringify(cfg ?? {})) as { models?: Record<string, ModelConfig> };
  for (const model of Object.values(normalized.models ?? {})) {
    delete model.serve; // serve hints are setup metadata, never part of the revision
  }
  return createHash('sha256').update(canonicalJson(normalized), 'utf8').digest('hex');
}

type LoadedRegistry = { revision: string; config: RegistryConfig };

function loadValidated(config: unknown): LoadedRegistry {
  const { errors } = validateRegistry(config);
  if (errors.length > 0) throw new Error(`REGISTRY_INVALID: ${errors.join('; ')}`);
  const normalized = JSON.parse(JSON.stringify(config)) as RegistryConfig;
  return { revision: revisionOf(normalized), config: normalized };
}

/**
 * 07 §7.3 hot reload: atomically swap a validated revision at the next tick
 * boundary; invalid config leaves the old revision and in-flight jobs unchanged.
 */
export class RegistryStore {
  private history: LoadedRegistry[] = [];
  private current: LoadedRegistry;

  constructor(initial: unknown) {
    this.current = loadValidated(initial);
    this.history.push(this.current);
  }

  get revision(): string { return this.current.revision; }
  get config(): RegistryConfig { return this.current.config; }

  reload(candidate: unknown): { swapped: boolean; revision: string; errors: string[] } {
    try {
      const next = loadValidated(candidate);
      this.current = next;
      this.history.push(next);
      if (this.history.length > 16) this.history.shift();
      return { swapped: true, revision: next.revision, errors: [] };
    } catch (err) {
      return { swapped: false, revision: this.current.revision, errors: [String(err)] };
    }
  }

  /** Snapshot of a previous revision still retained for in-flight jobs. */
  configAt(revision: string): RegistryConfig | null {
    return this.history.find((r) => r.revision === revision)?.config ?? null;
  }
}
