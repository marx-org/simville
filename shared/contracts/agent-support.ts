interface Goal {
  id: string; kind: 'feed_family' | 'acquire_tool' | 'maintain_home' | 'investigate' | 'form_family' | 'worship';
  targetId: string | null; createdFrame: FrameNo; progress: number;
  status: 'active' | 'completed' | 'abandoned';
}
interface KnowledgeRecord {
  confidence: number; inertia: number; pressure: number; lastTick: FrameNo; contradictions: number;
  status: 'held' | 'testing' | 'confirmed' | 'superstition' | 'rejected';
  lawVersion: number; learnedTick: FrameNo; sourceAgentId: AgentId | null;
  observedTestIds: string[]; evidenceIds: EventId[]; historical: boolean;
}
interface Affiliation { kind: 'follower' | 'opponent' | 'church' | 'tavern'; targetId: string }
type RelationshipView = Relationship;
type Agent = AgentCore & {
  ageYears: number | null; houseId: HouseId | null; inventory: Record<ResourceId, number>;
  currentActivity: ActionId | null; statusDot: 'awake' | 'working' | 'resting' | 'talking' | 'dead' | 'departed';
  affiliations: Affiliation[]; itemIds: ItemId[]; relationships: Record<AgentId, RelationshipView>;
};
