interface Clock { time: string; tick: FrameNo; step: number; hour: number; dayOfYear: number; year: number; season: Season; seasonLabel: string }
interface StreamMeta {
  epoch: string; schemaVersion: 1; tick: FrameNo; step: number; frameTick: FrameNo | null;
  durableTick: FrameNo; committed: boolean;
}
interface AgentRef { id: AgentId; name: string; alive: boolean; presence: 'resident' | 'departed'; kind: 'villager' | 'angel' | 'demon' }
interface ChipView { key: string; params: Record<string, string | number>; text: string }
interface KnowledgeView {
  id: HypothesisId; claim: string; confidence: number; status: KnowledgeRecord['status'];
  historical: boolean; lawVersion: number; sourceAgentId: AgentId | null; observedTestIds: string[];
  livingHolderCount: number; truthValue?: 'true' | 'false' | 'inverse' | 'unknown';
}
interface AgentView {
  id: AgentId; name: string; gender: 'm' | 'f'; professionKey: ProfessionKey; portraitSeed: string;
  kind: 'villager' | 'angel' | 'demon'; bodyApplicable: boolean;
  presence: 'resident' | 'departed';
  alive: boolean; statusDot: 'awake' | 'working' | 'resting' | 'talking' | 'dead' | 'departed';
  position: Point2; heading: number; path: AgentCore['path']; houseId: HouseId | null;
  activity: ActionId | null; needs: Needs; health: number | null; warmth: number | null; coinPfennig: number;
  light: number; shadow: number; intentionality: number; shownEmotion: Emotion;
  indoorPlaceId: PlaceId | null; knowledgeRevision: number; feltEmotion?: Emotion;
}
interface PlaceView {
  id: PlaceId; kind: PlaceKind; name: string; position: Point2; width: number; depth: number;
  rotation: number; anchor: Point2; capacity: number; occupantIds: AgentId[];
  closedUntilFrame: FrameNo | null; stockUnits: Record<ResourceId, number>;
}
interface HouseView extends House {
  ownerFamilyId: FamilyId | null; position: Point2; capacity: number; tier: 1 | 2 | 3 | 4;
  ashRing: boolean; residentIds: AgentId[]; indoorIds: AgentId[];
}
type PlotView = FieldPlot;
type HazardView = ActiveEvent;
interface CounterDelta {
  knowledge?: number; events?: number; edibleRations?: number; grainUnits?: number;
  treasuryPfennig?: number; worshipperPct?: number;
}
interface AgentDelta { id: AgentId; op: 'upsert'; changes: Partial<Omit<AgentView, 'id'>> }
interface HouseDelta { id: HouseId; op: 'upsert'; changes: Partial<Omit<HouseView, 'id'>> }
interface PlaceDelta { id: PlaceId; op: 'upsert'; changes: Partial<Omit<PlaceView, 'id'>> }
interface SpeechBubble { id: string; conversationId: string; agentId: AgentId; quote: string; shownEmotion: Emotion; untilSimMinute: number }
interface LandmarkLabelUpdate { placeId: PlaceId; title: string; subtitle: string | null }
interface ChronicleView {
  id: string; frameTick: FrameNo; year: number; dayOfYear: number;
  kind: 'arrival' | 'note' | 'birth' | 'death' | 'marriage' | 'vote' | 'oracle' | 'discovery' | 'disaster' | 'festival' | 'dispute';
  agentIds: AgentId[]; title: string; body: string; locale: Locale;
}
interface ChronicleText { title: string; body: string }
interface LocalizedQuote { locale: Locale; text: string; frameTick: FrameNo }
interface ConversationView {
  id: string; placeId: PlaceId | null; participantIds: AgentId[]; hypothesisId: HypothesisId | null;
  startFrame: FrameNo; startStep: number; source: 'model' | 'template'; locale: Locale;
  turns: { speakerId: AgentId; quote: string; intent: string; simMinuteOffset: number; shownEmotion: Emotion }[];
}
type ConversationCache = Record<string, ConversationView>;
interface NewspaperIssue {
  id: string; frameTick: FrameNo; type: 'weekly' | 'monthly'; locale: Locale;
  headline: string; sections: { key: string; title: string; body: string }[]; generated: boolean;
}
interface WorldSnapshot extends StreamMeta {
  streamSeq: number; runLocale: Locale; clock: Clock; speed: number; effectiveSpeed: number;
  paused: boolean; storagePaused: boolean; geometryRevision: number;
  agents: AgentView[]; places: PlaceView[]; houses: HouseView[]; plots: PlotView[];
  hazards: HazardView[]; counters: Required<CounterDelta>; conversations: ConversationView[];
  speech: SpeechBubble[]; recentChronicle: ChronicleView[];
}
interface PlaceInspector {
  durableTick: FrameNo; locale: Locale; variant: 'house' | 'venue' | 'workshop';
  place: PlaceView; occupants: AgentView[]; passersBy: AgentRef[]; conversations: ConversationView[];
  house: HouseView | null; workers: AgentRef[]; recipeKey: string | null;
}
interface CommandReceipt {
  commandId: string; status: 'queued' | 'applied' | 'rejected'; durable: boolean; duplicate: boolean;
  appliedFrame: FrameNo | null; appliedStep: number | null; code: string | null;
  resolvedParams: Record<string, unknown> | null; eventIds: EventId[];
}
type StateEnvelope = StreamMeta & { seq: number };
type ControlEnvelope = StreamMeta & { seq?: never };
type StateFrame = StateEnvelope & (
  | { type: 'delta'; clock: Clock; agents: AgentDelta[]; houses: HouseDelta[]; places: PlaceDelta[];
      removedAgentIds: AgentId[]; removedPlaceIds: PlaceId[]; plots?: PlotView[]; hazards?: HazardView[];
      counters: CounterDelta; speech?: SpeechBubble[]; landmarkLabels: LandmarkLabelUpdate[] }
  | { type: 'conversation'; conversation: ConversationView }
  | { type: 'chronicle'; entry: ChronicleView }
  | { type: 'watermark' }
);
type ControlFrame = ControlEnvelope & (
  | { type: 'hello'; runLocale: Locale; speed: number; effectiveSpeed: number; paused: boolean; streamSeq: number }
  | { type: 'god_ack'; receipt: CommandReceipt }
  | { type: 'pong'; t: number }
  | { type: 'alert'; level: 'info' | 'warn' | 'error'; code: string; message: string }
  | { type: 'snapshot_required'; reason: 'resync' | 'lag' | 'epoch_changed' }
);
type ServerFrame = StateFrame | ControlFrame;
type ClientFrame = { type: 'auth'; token: string } | { type: 'public' }
  | { type: 'subscribe'; agentId?: AgentId; view: 'public' | 'operator'; channels: ('world' | 'chronicle' | 'speech' | 'conversations')[] }
  | { type: 'focus'; agentId: AgentId } | { type: 'ping'; t: number };
interface ApiError { error: { code: string; message: string; tick: FrameNo | null; fields?: Record<string, string> } }
interface Page<T> { items: T[]; nextCursor: string | null; durableTick: FrameNo; locale: Locale }
