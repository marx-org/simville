interface DecisionProfile {
  id: AgentId; name: string; kind: AgentCore['kind']; ageYears: number | null; profession: string;
  traits: Temperament; needs: Needs; shownEmotion: Emotion; ownFeltEmotion: Emotion;
  beliefs: { id: HypothesisId; claim: string; confidence: number }[];
  perceivedOthers: { id: AgentId; name: string; mood: Emotion; trust: number }[];
}
type SlotRequest = { slot: 'decision'; requestId: string; frame: FrameNo; locale: 'en';
  profile: DecisionProfile; question: string; options: { id: OptionId; label: string; value: ActionChoice | Resolution }[] }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; requestId: string; frame: FrameNo; locale: Locale;
      purpose: 'conversation' | 'whisper' | 'weekly' | 'monthly' | 'oracle'; participantIds: AgentId[];
      topicKey: string; profiles: Omit<DecisionProfile, 'ownFeltEmotion'>[];
      facts: { templateKey: string; agentIds: AgentId[]; numbers: number[] }[];
      allowedNameAliases: Record<AgentId, string[]>; contextQuotes: string[] };
type SlotResult = { slot: 'decision'; probabilities: Record<OptionId, number> }
  | { slot: 'dialogue'; topic: string; turns: { speaker: AgentId; quote: string; intent: string }[] }
  | { slot: 'whisper'; quote: string }
  | { slot: 'narrative'; purpose: 'weekly' | 'monthly'; headline: string; sections: { key: string; body: string }[] }
  | { slot: 'narrative'; purpose: 'oracle'; quote: string }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; disabled: true };
interface ModelProbe { modelId: string | null; serverVersion: string | null; capabilities: Slot[];
  logprobs: boolean; jsonSchema: boolean; maxContextTokens: number | null }
