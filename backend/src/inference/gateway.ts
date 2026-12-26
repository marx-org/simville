import type { RegistryStore, Slot } from './registry.ts';
import type { AdapterCall, FetchLike, ModelAdapterLike } from './jeff.ts';
import { JeffAdapter } from './jeff.ts';
import { RulesAdapter, NoopAdapter } from './builtins.ts';
import { OpenaiLogprobsAdapter } from './logprobs.ts';
import { OpenaiChatAdapter } from './openai-chat.ts';

export type GatewayOptions = {
  fetchImpl?: FetchLike;
  env?: Record<string, string | undefined>;
};

export type GatewayResult = {
  result: unknown;
  model: string;
  fellBack: boolean;
};

/**
 * 07 §7.1–7.7 InferenceGateway: slots bind through the registry only, chain
 * walks primary → fallbacks → guaranteed builtin terminal under the effective
 * deadline. Never mutates simulation state.
 */
export class InferenceGateway {
  constructor(
    private readonly store: RegistryStore,
    private readonly opts: GatewayOptions = {},
  ) {}

  private buildAdapter(name: string, slot: Slot): ModelAdapterLike {
    if (name === 'rules') return new RulesAdapter('rules', 'rules');
    if (name === 'templates') return new RulesAdapter('templates', 'templates');
    if (name === 'structured-templates') return new RulesAdapter('structured-templates', 'structured-templates');
    if (name === 'noop') return new NoopAdapter();
    const model = this.store.config.models[name];
    if (!model) throw new Error(`UNRESOLVED_REFERENCE: ${name}`);
    const fetchImpl = this.opts.fetchImpl;
    if (model.adapter === 'jeff-http') return new JeffAdapter(model.endpoint, model.modelId, fetchImpl, name);
    if (model.adapter === 'openai-logprobs') return new OpenaiLogprobsAdapter(model.endpoint, model.modelId, fetchImpl, name);
    return new OpenaiChatAdapter(model.endpoint, model.modelId, model.promptProfile ?? 'default', fetchImpl, name);
  }

  /** 07 §7.3: environment overrides take precedence over slots.*.primary. */
  adapterForSlot(slot: Slot): ModelAdapterLike {
    const override = this.opts.env?.[`THECITY_SLOT_${slot.toUpperCase()}`];
    const name = override ?? this.store.config.slots[slot].primary;
    return this.buildAdapter(name, slot);
  }

  chainFor(slot: Slot): string[] {
    const binding = this.store.config.slots[slot];
    const override = this.opts.env?.[`THECITY_SLOT_${slot.toUpperCase()}`];
    const primary = override ?? binding.primary;
    return [primary, ...(binding.fallbackChain ?? [])];
  }

  async run(slot: Slot, request: unknown, signal?: AbortSignal): Promise<GatewayResult> {
    const binding = this.store.config.slots[slot];
    const chain = this.chainFor(slot);
    const lastErrors: string[] = [];
    for (const [index, name] of chain.entries()) {
      const adapter = this.buildAdapter(name, slot);
      const hopDeadline = Math.min(binding.deadlineMs, this.hopLimit(name, slot));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), hopDeadline);
      try {
        const result = await adapter.infer({ slot, request } satisfies AdapterCall, controller.signal);
        return { result, model: name, fellBack: index > 0 };
      } catch (err) {
        lastErrors.push(`${name}: ${String(err)}`);
      } finally {
        clearTimeout(timer);
      }
    }
    void signal;
    throw new Error(`GATEWAY_EXHAUSTED: ${slot} chain failed: ${lastErrors.join(' | ')}`);
  }

  private hopLimit(name: string, slot: Slot): number {
    const model = this.store.config.models[name];
    if (!model?.limits) return 60000;
    if (slot === 'dialogue') return model.limits.dialogueDeadlineMs ?? model.limits.deadlineMs ?? 60000;
    if (slot === 'narrative') return model.limits.narrativeDeadlineMs ?? model.limits.deadlineMs ?? 60000;
    return model.limits.deadlineMs ?? 60000;
  }

  /** Direct builtin invocation (tests, noop suppression, offline mode). */
  async runBuiltin(slot: Slot, builtin: 'rules' | 'templates' | 'structured-templates' | 'noop', request: unknown): Promise<unknown> {
    const adapter = this.buildAdapter(builtin, slot);
    return adapter.infer({ slot, request } satisfies AdapterCall);
  }
}
