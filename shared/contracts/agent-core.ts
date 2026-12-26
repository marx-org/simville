interface AgentCore {
  id: AgentId;
  kind: 'villager' | 'angel' | 'demon';
  visitorUntilFrame: FrameNo | null;
  familyId: FamilyId | null;
  alive: boolean;
  presence: 'resident' | 'departed';
  bornTick: number;
  naturalDeathTick: number | null;
  diedTick: number | null;
  infection: { strain: 'fever'|'gout'; contagious: boolean; sinceTick: number; untilTick: number } | null;
  pregnancy: { fatherId: AgentId; conceivedTick: number; dueTick: number; familyId: FamilyId;
    homePlaceId: PlaceId; slotReservationId: string } | null;
  name: string;                         // canonical proper noun, never auto-translated
  gender: 'm' | 'f';                    // drives marriage rules and Polish grammatical agreement ([15])
  professionKey: ProfessionKey;         // locale-neutral; rendered via catalog
  skills: Record<RoleId, number>;       // 0..1 per role ([20])
  workplaceId: PlaceId | null;
  portraitSeed: string;      // deterministic avatar/texture selector

  // Authoritative position (persisted every commit, [18 §18.6])
  position: { x: number; z: number };
  heading: number;
  action: ActionState | null;
  path: { geometryRevision: number; waypoints: Point2[]; progress: number; loop: boolean } | null;
  recentTransgressions: number;         // exponentially decayed count used by the conscience curve

  // Stable temperament (0..1), inherited with mutation
  temperament: {
    curiosity: number;
    anxiety: number;
    sociability: number;
    stubbornness: number;
    empathy: number;
    boldness: number;
    piety: number;
    temper: number;
    authorityRespect: number; // -1..1, negative = anti-authority (e.g. Veit -0.74)
    fearlessness: number;    // complements anxiety for special characters
  };

  // Dynamic state shown in the portfolio
  needs: {
    hunger: number;       // Hunger
    energy: number;       // Energie
    loneliness: number;   // Einsamkeit
    curiosity: number;    // Wissensdurst
    boredom: number;      // Langeweile
    conscience: number;   // Gewissen
  };
  health: number;
  warmth: number;             //0..100 winter physiology
  coin: number;
  hiddenCoin: number;

  // Moral / volitional axes shown in the portfolio
  light: number;          // Licht 0..100
  shadow: number;         // Schatten 0..100
  intentionality: number; // Intentionalität 0..100

  // Inner vs outer affect
  feltEmotion: Emotion;        // true mood, only visible to operator
  shownEmotion: Emotion;       // what others observe (noisy projection)
  // currentQuote is in PresentationState, not this hashed Agent record.

  // Social & cultural state (portfolio chips)
  // Belief chips are derived from knowledge, not independently mutable.

  // Memory & cognition
  goals: Goal[];
  knowledge: Record<HypothesisId, KnowledgeRecord>;
  recentEvents: EventId[];
  observations: Observation[]; // persisted ring buffer, max 40
  nextDecisionTick: number;
  aptitudes: RoleSkills;
  guardianIds: AgentId[];
  parentIds: AgentId[];
  missingSinceFrame: FrameNo | null;
  lastBathFrame: FrameNo | null;
  lastBathMoon: 'new' | 'waxing' | 'full' | 'waning' | null;
  lastConceptionSeason: number | null;
  faith: { confidence: number; inertia: number; pressure: number; lastTick: FrameNo;
    contradictions: number; lastWorshipFrame: FrameNo | null };
  socialStats: Record<AgentId, { adviceFrames: FrameNo[]; helpFrames: FrameNo[]; conflictFrames: FrameNo[] }>;
  behaviorHistory: { frame: FrameNo; chosen: boolean; forced: boolean; whisper: boolean; goalProgress: number }[];
  memories: { id: EventId; frame: FrameNo; kind: string; agentIds: AgentId[]; importance: number; tags: string[] }[];
}
