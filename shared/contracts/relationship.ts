interface Relationship {
  a: AgentId; b: AgentId;
  trust: number;        // -1..1
  affection: number;    // -1..1
  familiarity: number;  // 0..1
  debt: number;         // favors owed
  status: 'stranger' | 'acquaintance' | 'friend' | 'rival';
  kinship: 'none' | 'spouse' | 'parent' | 'child' | 'sibling';
  bereaved: boolean;
}
