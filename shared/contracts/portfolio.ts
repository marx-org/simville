interface AgentPortfolio {
  id: AgentId;
  durableTick: FrameNo; kind: 'villager' | 'angel' | 'demon'; presence: 'resident' | 'departed'; bodyApplicable: boolean;
  locale: Locale;
  name: string; gender: 'm' | 'f'; professionKey: string; profession: string;   // `profession` localized with gender agreement
  ageYears: number | null; portraitUrl: string; statusDot: string;
  currentQuote: { locale: Locale; text: string } | null;
  currentActivity: ActionId | null;
  shownEmotion: string;
  feltEmotion?: string;      // operator-only: present only on authenticated requests
  intentionality: number; light: number; shadow: number;
  health: number | null; warmth: number | null; coinPfennig: number;
  supporters: number; opponents: number;
  achievements: ChipView[]; affiliations: ChipView[]; items: ChipView[]; beliefs: ChipView[];   // {key, params, text}
  needs: { hunger: number; energy: number; loneliness: number; curiosity: number; boredom: number; conscience: number };
  tabs: {
    now:       { activityKey: string; feelingKey: string; nearby: AgentRef[] };
    essence:   { temperament: Record<string, number>; conscienceHistory?: number[] };
    knowledge: { held: KnowledgeView[]; testing: KnowledgeView[]; superstitions: KnowledgeView[]; confirmed: KnowledgeView[]; truth?: Record<HypothesisId, string> /* operator-only */ };
    life:      { family: AgentRef[]; houseId: PlaceId | null; chronicle: ChronicleView[]; relationships: RelationshipView[] };
  };
}
