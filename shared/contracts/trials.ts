interface TrialInput {
  hypothesisId: HypothesisId; placeId: PlaceId; witnessIds: AgentId[];
  batchSizePerArm: number; requestedBatches: number;
  treatmentItemIds: ItemId[]; treatmentLotIds: string[];
}
type TrialStopReason = 'complete' | 'deadline' | 'cancelled' | 'tester_dead'
  | 'witness_loss' | 'case_loss' | 'material_shortage' | 'law_changed';
interface TrialCase {
  id: string; batch: number; arm: 'treatment' | 'control'; subjectId: string;
  opportunityKey: string; facts: Fact[]; reservationIds: string[];
  state: 'enrolled' | 'running' | 'observed' | 'missing';
  observedEventId: EventId | null; observedFrame: FrameNo | null; hit: boolean | null;
}
interface PendingTrial {
  id: string; hypothesisId: HypothesisId; testerId: AgentId; input: TrialInput;
  lawVersion: number; createdFrame: FrameNo; recruitmentEndFrame: FrameNo; deadlineFrame: FrameNo;
  state: 'recruiting' | 'setup' | 'collecting' | 'judging' | 'completed';
  cases: TrialCase[]; setupWitnessIds: AgentId[]; verdictWitnessIds: AgentId[];
  reservationIds: string[]; plannedPerArm: number; batchesStarted: number;
  stopReason: TrialStopReason | null; result: TrialResult | null;
}
interface TrialResult {
  id: string; trialId: string; hypothesisId: HypothesisId; testerId: AgentId; frame: FrameNo;
  lawVersion: number; plannedT: number; plannedC: number; observedT: number; observedC: number;
  hitsT: number; hitsC: number; missingT: number; missingC: number;
  verdict: 'supported' | 'refuted' | 'inconclusive'; partial: boolean; stopReason: TrialStopReason;
  witnessIds: AgentId[]; caseIds: string[]; consumedSubunits: Partial<Record<ResourceId, number>>;
}
