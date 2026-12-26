type Slot = 'decision' | 'dialogue' | 'narrative' | 'whisper';
type BuiltinBinding = 'rules' | 'templates' | 'structured-templates' | 'noop';
interface ModelDefinition {
  adapter: 'jeff-http' | 'openai-chat' | 'openai-logprobs'; endpoint: string; modelId: string;
  license: { id: string; commercialUse: boolean | 'unknown'; url?: string; codeLicense?: string; notes?: string };
  capabilities: Slot[];
  limits: { maxConcurrency: number; maxQueue?: number; maxContextTokens?: number;
    deadlineMs?: number; dialogueDeadlineMs?: number; narrativeDeadlineMs?: number };
  promptProfile: string; promptProfiles?: Partial<Record<Locale, string>>; weights?: string; serve?: string; notes?: string;
}
interface SlotBinding {
  primary: string; fallbackChain: string[]; deadlineMs: number; tickFraction?: number; shadow?: string;
}
interface ModelRegistry {
  version: 1; policy: { allowNonCommercial: boolean }; models: Record<string, ModelDefinition>;
  slots: Record<Slot, SlotBinding>;
  routing?: { when: { slot: Slot; event: string }; prefer: string }[];
}
