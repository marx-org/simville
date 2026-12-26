type Motion =
  | { id: string; kind: 'hunt'; maxVolunteers: number; wagePfennig: number }
  | { id: string; kind: 'tax'; tax: TaxInput }
  | { id: string; kind: 'altar'; position: Point2 }
  | { id: string; kind: 'quarantine'; zone: ZoneRef; durationFrames: number }
  | { id: string; kind: 'banish'; targetId: AgentId; grievanceId: EventId }
  | { id: string; kind: 'grain_purchase'; quantitySubunits: number; limitPricePfennig: number }
  | { id: string; kind: 'festival'; budgetPfennig: number; attendeeLimit: number }
  | { id: string; kind: 'restrict_strangers'; durationFrames: number }
  | { id: string; kind: 'honor'; targetId: AgentId; titleKey: string };
interface CouncilState {
  pendingMotions: Motion[];
  session: { id: string; openedFrame: FrameNo; closeFrame: FrameNo; motions: Motion[];
    eligibleAdultIds: AgentId[]; ballots: { motionId: string; agentId: AgentId; vote: 'for' | 'against' | 'abstain'; submitted: boolean }[] } | null;
  tax: TaxInput | null; lastSessionFrame: FrameNo | null; strangerRestrictionUntilFrame: FrameNo | null;
}
interface HouseholdProposal {
  id: string; partners: [AgentId, AgentId]; createdFrame: FrameNo; expiresFrame: FrameNo;
  destination: HouseId | null; movingAdultIds: AgentId[]; movingChildIds: AgentId[];
  consents: Record<AgentId, 'pending' | 'consent' | 'refuse'>; guardianByChild: Record<AgentId, AgentId>;
  dowryLotIds: string[]; reservationIds: string[]; status: 'pending' | 'applied' | 'rejected';
}
