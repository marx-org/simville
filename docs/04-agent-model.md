# 04 — Agent Model and Cognition

The character portfolio (see the attached portfolio image and [10-frontend-design.md](10-frontend-design.md)) is the direct UI projection of the structures defined here. German labels used in the portfolio are listed alongside their internal field names.

## 4.1 Agent record

<!-- contract:agent-core -->
```ts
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
```

Stored AgentCore omits derived age/activity/status/home/inventory/affiliations/item IDs/relationship views. Runtime `Agent` adds those read-only values from core ([03 §3.12](03-backend-simulation-core.md#312-canonical-shared-types-and-core-records)); no handler writes them separately. `coin` is available personal cash, `hiddenCoin` the hidden stash; both count in conservation but only authorized cash is spendable. Body needs/traits may use the named `Needs`/`Temperament` aliases without changing their field sets.

<!-- contract:agent-support -->
```ts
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
```

Villager ageYears=max(0,floor((elapsedTick−bornTick)/8640)); supernatural visitor age=null. Active behaviorHistory24 frames/socialStats720/observations40/memories200/goals20, pruned by frame/ID. Proof IDs remain while living confirmation depends on them. Goal progress: feed_family3 meals/day, acquire_tool/maintain_home/investigate/form_family/worship1 eligible completed action; clamp0..1. Daily structured reflection creates≤1 unmet goal from3 matching witnessed events, priority food/tool/home/family/investigate/worship. No LLM goal. Faith starts confidence0/inertia.22/pressure0/no worship; real sighting starts.3 then shock strength.3, gossip faith strength=.25*max(trust,0)*speakerFaith, worship pressure+.05 and records lastWorshipFrame. Same inertia update as knowledge, but no fake hidden-law predicate for faith.

**Reference temperament values from OP's stories** (useful as calibration fixtures):
- Konrad Eichler (mathematician): `curiosity 0.98, sociability 0.15, stubbornness high, fearlessness high`.
- Veit Haberkorn (juggler / fool): `curiosity 0.95, sociability 0.96, anxiety 0.05, authorityRespect −0.74`.
- Ida (Veit's daughter): anti-authority voice in council debates — verifies inherited temperament.

**Design note — temperament in code, not prompt.** The source post stresses that 130 agents sharing one model collapse into the same person if personality is only textual. Every temperament component feeds deterministic formulas for need drift, action priors, conversation willingness, belief inertia, and conscience curve. Language-model prompts receive a compact numeric summary so prose can stay consistent with behavior, but code is authoritative.

## 4.2 Need dynamics

```
hunger(t+1)     = clamp(hunger + HUNGER_RATE[season] - foodIntake, 0, 100)
energy(t+1)     = clamp(energy - wakeCost + sleepGain, 0, 100)
loneliness(t+1) = clamp(loneliness + 1.5 - 18 * socialContact + 6 * bereavement, 0, 100)
curiosity(t+1)  = clamp(curiosity + 1.2 - 25 * discoveryMade, 0, 100)
boredom(t+1)    = clamp(boredom + 1.2 - 12 * novelActivity, 0, 100)
```

Temperament modulates rates: high `anxiety` amplifies loneliness and winter despair; high `sociability` reduces loneliness gain; high `curiosity` raises `Wissensdurst` and exploration frequency.

## 4.3 Conscience (Gewissen) — non-linear curve

Post requirement: small things don't bother them, repeated transgressions dull it, desperate need can tip it over, remorse partly restores it.

`needs.conscience` (0–100) is the agent's current **moral restraint**: high = strong restraint against antisocial acts, low = dulled. It moves toward a temperament-set **baseline** when the agent behaves, so it neither locks at 0 nor at 100 for a whole population over years.

```ts
const baseline = (a: Agent) =>
  clamp(30 + 40 * a.temperament.empathy + 25 * a.temperament.piety - 20 * a.temperament.temper, 10, 90);

function updateConscience(c: number, act: Transgression, agent: Agent): number {
  // Trivial acts below an empathy-scaled threshold are ignored
  const threshold = 0.15 + 0.30 * (1 - agent.temperament.empathy);
  if (act.severity < threshold && !act.remorse) return c;

  // Repeated transgressions dull sensitivity (diminishing guilt)
  const repeatFactor = 1 / (1 + 0.6 * agent.recentTransgressions);

  // Desperation can flip the curve: near-starvation removes restraint
  const desperation = detmath.sigmoid((agent.needs.hunger - 72) / 8);
  const guilt = act.severity * 22 * repeatFactor * (1 - 0.9 * desperation);

  let next = c - guilt;
  if (desperation > 0.7 && act.severity > 0.5) next -= 15 * desperation;   // sudden moral tip-over
  if (act.remorse) next += 8 + 6 * agent.temperament.empathy;             // remorse only partly restores
  return clamp(next, 0, 100);
}

// Daily recovery (phase 3, once per sim day): good conduct slowly restores restraint.
function recoverConscience(c: number, agent: Agent): number {
  const rate = 0.4 / (1 + agent.recentTransgressions);   // dull consciences recover slowly
  return clamp(c + (baseline(agent) - c) * rate / 10, 0, 100);
}
```

`recentTransgressions` is an exponentially decayed count (+1 per transgression, ×0.97 per sim day; half-life ≈ 23 days). `conscience` feeds the logit modifier applied to `transgression` actions ([19 §19.5](19-action-catalog-and-rule-policy.md#195-combining-model-output-with-code-order-of-operations)). Reference fixtures: Veit Haberkorn `conscience 7`, Cäcilia Wolf `32`.

## 4.4 Light / Shadow / Intentionality

Portfolio axes derived from accumulated behavior:

- **Light (`Licht`) 0–100**: increases with charity, care, truthful testimony, temple attendance, helping neighbors, protecting children.
- **Shadow (`Schatten`) 0–100**: increases with theft, deception, cruelty, withholding aid, malicious gossip, dark pacts.
- Both decay very slowly toward 50 (social forgetting). They are *not* a single alignment scale: an agent can be high in both (zealous, paradoxical figures) or low in both (apathetic).
- **Intentionality (`Intentionalität`) 0–100**: agent's current sense of agency/purpose. High when acting on a self-formed goal or tested belief; low when driven purely by hunger or forced by hazard. Computed from goal progress, recent chosen-vs-forced actions, and faith/alien influence.

These axes affect decision priors (e.g., high Shadow raises appeal of the demon stranger; high Light raises resonance with the forest-edge being) and are displayed as horizontal bars under `Intentionalität` in the portfolio.

Daily Light/Shadow move .1% toward 50. Charity/care/comfort Light+2; theft/harm Shadow+3/+5; truthful testimony Light+1; cruel lie Shadow+2; confession Light+1/Shadow−1. Clamp [0,100]. Intentionality=`clamp(50+25*goalProgress+20*chosenFraction−25*forcedFraction−10*recentWhisperInfluence,0,100)` over last 24h, ratios [0,1], empty history 0. One authored moral effect per event, no prose sentiment scoring/per-turn duplicates.

## 4.5 Felt vs. shown emotion

```ts
type Emotion = 'calm'|'joy'|'fear'|'anger'|'grief'|'shame'|'wonder'|'suspicion'|'devotion';

function chooseShownEmotion(felt: Emotion, agent: Agent, rng: Rng): Emotion {
  const hideSkill = 0.25 + 0.45 * agent.temperament.stubbornness + 0.2 * (agent.needs.conscience / 100);
  if (rng.next() < hideSkill) {
    return pickDisguise(felt); // pretend calm when afraid, etc.
  }
  return felt;
}

function perceiveEmotion(shown: Emotion, observer: Agent, rng: Rng): Emotion {
  const readSkill = 0.15 + 0.5 * observer.temperament.empathy;
  return rng.next() < 0.18 * (1 - readSkill) ? pickMisread(shown, rng) : shown;
}
```

Choose one shown emotion per agent/tick. Observers run `perceiveEmotion` over that **shown**, not secretly felt, emotion in observer-specific RNG streams; persist perceptions used by pending interactions. Own felt mood may enter own context; others' felt mood may not. Public UI shows shown; operator may reveal felt. Felt event priority: bereavement→grief, harm/hazard→fear/anger, social aid→joy, discovery→wonder, worship→devotion; after 24h without new event→calm.

## 4.6 Belief inertia

Post requirement: small nudges bounce back, repeated experience or a shocking event shifts belief for good; young malleable, old stubborn.

Evidence accumulates as **signed pressure** that decays between nudges. A lone small nudge decays away ("bounces back"); several in a short window cross the inertia threshold and move the belief; a shock bypasses the threshold.

```ts
interface Belief { confidence: number; inertia: number; pressure: number; lastTick: number; contradictions: number; }

function updateBelief(b: Belief, e: Evidence, agent: Agent, nowTick: number): Belief {   // pure: returns a new Belief
  const malleability = clamp(1.1 - (agent.ageYears ?? 0) / 90, 0.15, 1.0) * (1 - 0.55 * agent.temperament.stubbornness);
  const contradictions = e.supports ? Math.max(0, b.contradictions - 1) : b.contradictions + 1;   // counted even when sub-threshold
  const repeated = 1 + 0.35 * Math.min(contradictions, 5);
  const shockBonus = e.shock ? 3.5 : 1.0;

  const delta = e.strength * malleability * shockBonus * repeated * (e.supports ? 1 : -1);
  const decayed = b.pressure * detmath.pow(0.5, (nowTick - b.lastTick) / (24 * 10));
  const pressure = decayed + delta;

  if (!e.shock && Math.abs(pressure) < b.inertia) {
    return { ...b, pressure, lastTick: nowTick, contradictions };           // nudge stored, not applied
  }
  return { ...b, confidence: clamp(b.confidence + pressure, 0, 1), pressure: 0, lastTick: nowTick, contradictions };
}
```

A belief with confidence≥.7 becomes a chip; below .2 it fades. New heard claims start confidence .3, pressure/contradictions 0, inertia=`clamp(.10+.20*stubbornness+.10*ageYears/90,.1,.4)`. `KnowledgeRecord` owns confidence/pressure/inertia/lastTick/contradictions, status/source, lawVersion and personally observed evidence IDs. No second independently mutable beliefs list. Evidence strength must be finite [0,1].

## 4.7 Affiliation and items (portfolio chips)

- **Affiliations** (`Anhänger von <name>`, `Mitglied des Rates`, `Kirchengänger`, `Stammgast im Wirtshaus`) arise from repeated advice-seeking, gift exchange, or faith spreading. They alter who an agent trusts and whose gossip they believe.
- Item chips derive from owned/carried items/ritual placements, not free flags or undocumented luck/anxiety bonuses. Only registered laws/actions have effects; dialogue hooks display-only.
- Belief chips derive from KnowledgeRecord confidence≥.7; no second mutable beliefs list.

## 4.8 Decision pipeline

```mermaid
flowchart TD
  A["Trigger: nextDecisionTick reached or need crosses threshold"] --> B["Assemble DecisionContext<br/>profile + temperament + needs + relationships + beliefs + local world"]
  B --> C["SituationBuilder: pick situation, 2-6 legal options with preconditions (doc 19)"]
  C --> D["Build decision prompt (English, locale-neutral): profile summary + question + option list"]
  D --> E["InferenceGateway: effective deadline (doc 18 section 18.4)"]
  E -->|"probabilities"| F["Blend with RulePrior (lambda 0.25) + categorical log-probability modifiers"]
  E -->|"timeout/error"| G["RulePrior fallback"]
  F --> H["Mask illegal options, renormalize, seeded dice roll"]
  G --> H
  H --> I["Emit DecisionResolved/DecisionFallback + ActionApplied"]
  I --> J["If action is social: enqueue dialogue generation"]
```

### Decision context (adapter-neutral view)

The `jeff-http` adapter sends this content as a JSON `state` plus a typed `choice` question ([07 §7.2.1](07-inference-layer.md#721-jeff-reference-verified-against-the-upstream-model-card-and-repository-dec-2026)); `openai-logprobs` renders it as text with letters:

```
PROFILE: Cäcilia Wolf, 36, night watchwoman
TRAITS: curiosity=0.62 anxiety=0.31 sociability=0.44 stubbornness=0.71
STATE: hunger=4 energy=35 loneliness=44 curiosity=16 boredom=14 conscience=32
LIGHT=61 SHADOW=24 INTENTIONALITY=58
MOOD: calm (shown: calm)
BELIEFS: [fever_herb_after_rain: 0.82, merchant_brings_misfortune: 0.74]
AFFILIATIONS: [Velt Haberkorn, Selma Wendsrich, Rafael, Bartmaus]
CONTEXT: night watch, rain stopped two hours ago, church bell rang, stranger at gate
QUESTION: Does she confront the merchant about the missing grain?
OPTIONS:
  A) confront him publicly
  B) warn the council quietly
  C) say nothing and keep watch
  D) search his cart at midnight
```

Response (Jeff: probabilities keyed by option id such as `report_to_council`; letter-based adapters: `{"A":0.21,"B":0.48,"C":0.27,"D":0.04}`) — **no prose** from the decision model. The simulator blends with `RulePrior`, applies modifiers, masks illegal options, rolls dice, and decides ([19 §19.5](19-action-catalog-and-rule-policy.md#195-combining-model-output-with-code-order-of-operations)). Traits are in the prompt for coherence, but code never re-applies them as multipliers.

### Dialogue prompt contract (proposed)

One `dialogue` request produces **one whole conversation of 3–6 turns** (the unit behind the source post's "~6 s per conversation"). Input: both participants' profile summaries, shown emotions, relationship, shared topic/hypothesis (already decided by the simulator, [21 §21.7](21-hidden-laws-and-hypothesis-engine.md#217-transmission)), scene, locale/register preset, the last 2–4 turns of any prior conversation between them, and tone rule (medieval village, ≤ 160 characters per turn). Output, strict JSON:

```json
{ "topic": "...", "turns": [ { "speaker": "<agentId>", "quote": "...", "intent": "..." } ] }
```

Turns are presentation-only. Topic/participants/social effects and **one** transmission opportunity are fixed before generation. Model `intent` is descriptive, never executable. Playback offsets 0/2/4/... minutes fit a reserved window; dead/departed participants never speak. Latest quotes live only in PresentationState.

## 4.9 Relationships

<!-- contract:relationship -->
```ts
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
```

Relationships are **directed** (`a → b`: how `a` regards `b`); trust and affection are not symmetric. Marginal relationship weights adjust decision priors (who to ask for help, whose hypothesis to believe, whether to defend someone during a council vote) and determine affiliation tags.

Strangers start trust/affection/familiarity/debt0; genesis family links .7/.7/1/0, nearby household acquaintances .2/.1/.2/0. Chat familiarity+.02; fair trade trust+.01; gift/help trust+.05/affection+.03; harm trust−.2/affection−.2; apology trust+.03; witnessed lie trust−.1. Clamp trust/affection[−1,1], familiarity[0,1]. Friend affection≥.5/familiarity≥.3; rival affection≤−.3; acquaintance familiarity≥.1. Kinship survives grief. Follower trust≥.6 plus3 advice/help events/30 days; opponent trust≤−.4 plus2 conflicts. Living directed links derive counts.

Lifecycle implementation: `backend/src/sim/lifecycle.ts`; trace tests: `backend/test/society-core.test.ts`.

## 4.11 Optional: Memory Stream and daily reflection

Borrowed pattern from Stanford's Generative Agents (Smallville, `joonspk-research/generative_agents`, `reverie/backend_server/persona/`), adapted for local operation:

- **Memory stream**: max 200 recent structured witnessed/told events plus 20 durable goals/kinship facts; operator history stays append-only. Generated prose is never memory input.
- **Retrieval score**: `recency × importance × relevance` to the current decision question; top-k (e.g. 6–12) compact memories enter the `decision` and `dialogue` context. Use local embeddings or keyword/tag scoring — no cloud embedding API.
- **Reflection**: deterministic summarization may create goals from ≥3 matching witnessed events. Optional LLM reflection is **operator-facing narrative only**, never goal/grudge/belief mutation. Decision retrieval renders canonical English facts, not generated quotes.
- **Critical boundary**: reflection runs *only* over observed structured events and must **never** introduce hidden-law knowledge or real-world facts (crop rotation, penicillin). Epistemic truth in TheCity comes from witnessed tests and gossip ([05-knowledge-and-culture.md](05-knowledge-and-culture.md)), not LLM introspection.
- **Cost control**: optional narrative reflection disabled by default; deterministic memory/goal summarization remains speed-independent.

## 4.12 Group differentiate checks

To verify agents do not collapse into one persona, monitor:
- Distribution of action-choice entropy across agents (target: > 0.6 bits mean).
- Pairwise cosine distance of temperament vectors (enforced minimum at world generation).
- Dialogue lexical diversity (type-token ratio per agent over 50 turns).
- Rate of disagreements on council votes and hypotheses (should be non-zero every season).
