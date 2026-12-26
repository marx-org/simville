interface HypothesisCore {
  id: HypothesisId;
  condition: FactPredicate;  // [{k:'sign', v:'ram'}]
  outcome: Outcome;          // {k:'seedRotted'} with direction 'lowers'
  direction: 'raises' | 'lowers';
  originatorId: AgentId;
  createdTick: number;
}
