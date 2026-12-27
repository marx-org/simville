# 05 — Knowledge, Culture, and Faith

## 5.1 Why invented natural laws

The source post identifies a fundamental problem: a pretrained LLM already knows crop rotation, penicillin, and real agronomy, so letting villagers "discover" Earth science would be meaningless. The solution is a **closed world with its own invented natural laws** that cannot be recalled from pretraining.

Example invented laws (design set; exact original laws not published):

| Law ID | Hidden rule | Observable surface cue |
| --- | --- | --- |
| `fever_herb_after_rain` | Fever herb increases recovery probability by .55 when harvested within 6h after rain; natural recovery remains possible | Herb lot provenance + recovery |
| `ram_seed_no_rot` | **False**: seeds sown under the sign of the Ram rot like any others | Sowing + sign + rot outcome |
| `ash_ring_wolves` | Ash at the house threshold reduces wolf attack probability by 40% **relative** | Ash placement + fewer attacks |
| `silver_bell_plague` | **False**: ringing the silver bell during fog increases sickness spread | Bell + fog + sickness |
| `midnight_altar_truth` | The being answers only at midnight before a new season and only if a worshipper is present | Oracle lines at tick boundary |

**Named folk beliefs from OP's chronicle stories** (used as seed hypotheses; some true, most false):

| Claim | Status | Source story |
| --- | --- | --- |
| "Oak bark hardens iron" | true | Veit Haberkorn story |
| "Fever herb only works if picked after rain" | true | Original post |
| "Seeds sown under the sign of the Ram don't rot" | false (98 believers at peak) | Original post |
| "A raven feather above the hearth keeps quarrels out of the house" | false (66 believers, 14 fared no better than 2 others) | The Reckoner |
| "Salt on the threshold keeps plagues away" | false (8 witnesses, fair comparison, no difference) | Veit Haberkorn |
| "A pendulum circling left detects bad well water" | false (13 then 19 witnesses, *"Kein Unterschied"*) | Veit Haberkorn |
| "An ash twig over the stable door keeps wolves away" | false (tested 4 times with fresh witnesses) | Veit Haberkorn |
| "Copper rings against gout", "lucky coins from travelling merchants", "bathing in the river at full moon to get pregnant", "staying silent at a shooting star for luck in business" | false | The Reckoner |
| "Tin charms against fever" | false (sold by mystic Selma Wendrich) | The Reckoner / Veit |

**Witnessed experiment requirement:** OP's stories show tests performed "before witnesses on the village square" with explicit sample sizes (8, 13, 19), a fair comparison, and a public verdict (`"Nothing – both sides equal. It's superstition."`). Model `HypothesisTest` as a social event with `witnessIds`, `controlGroupSize`, `treatmentGroupSize`, and `verdict`, not a private dice roll — this is what lets confident debunking shift community belief.

**Key invariant:** the hidden law table is never placed in agent or language-model prompts. Agents must infer it from world feedback.

> **Mechanism:** [21](21-hidden-laws-and-hypothesis-engine.md) owns predicates/outcomes/trials. All source-story beliefs below are **testable in v1** with explicit physical hooks. False claims generally lack a matching law, but classification also includes negligible/inverse effects; do not author truth labels per hypothesis.

Canonical traditions include oak-bark/iron, herb/rain, Ram/rot, raven-feather/hearth/quarrel, salt/threshold/fever, ash/stable-door/wolves, copper-ring/gout, lucky-coin/market, full-moon/bathing/pregnancy, shooting-star/silence/business luck, tin-charm/fever and left-spin/bad-well prediction. [21 §21.10](21-hidden-laws-and-hypothesis-engine.md#2110-source-story-physical-hooks-and-claim-mappings) specifies exact mappings, no silent feature removal. Merchant-misfortune maps place=market/luckyDay-lowers, not private merchant omniscience.

## 5.2 Knowledge as a four-stage process

```mermaid
flowchart LR
  O["1. Observation<br/>(work / exploration / hazard)"] --> H["2. Hypothesis<br/>(true or wrong)"]
  H --> T["3. Tell others<br/>(gossip, tavern, church, family)"]
  T --> X["4. Believers test<br/>(resource-costing experiment)"]
  X --> K["Confirmed knowledge<br/>stored on persons"]
  X --> S["Wrong idea survives<br/>as superstition"]
  K --> L["Knowledge dies with last holder"]
  S --> L
```

### Stage 1 — Observation
World opportunities emit facts plus realized outcome to **actual witnesses**; observe/encode probability uses curiosity/salience ([21](21-hidden-laws-and-hypothesis-engine.md)). No omniscient village memory. Herb/rain facts refer to harvest provenance, not arbitrary current weather; sowing signs refer to the plot's recorded sowing event.

### Stage 2 — Hypothesis formation
A hypothesis is a proposed conditional rule over the fact vocabulary ([21](21-hidden-laws-and-hypothesis-engine.md)). The claim text is rendered by a template phraser; the `condition`/`outcome` predicates are canonical:

<!-- contract:hypothesis -->
```ts
interface HypothesisCore {
  id: HypothesisId;
  condition: FactPredicate;  // [{k:'sign', v:'ram'}]
  outcome: Outcome;          // {k:'seedRotted'} with direction 'lowers'
  direction: 'raises' | 'lowers';
  originatorId: AgentId;
  createdTick: number;
}
```

Operator HypothesisView adds localized claim, cached truth/uncertainty/lawVersion and derived living-holder/test counts. These are not duplicate core authority. Agents form true/false claims without omniscient correction; operator truth evaluation is asynchronous and never blocks a tick.

### Stage 3 — Transmission
Tellings happen in dialogue (tavern, church, road, family) with probability governed by `sociability`, `shownEmotion`, trust, and affiliation. A told hypothesis is absorbed using the [belief inertia](04-agent-model.md#46-belief-inertia) formula — small nudges bounce back, shocking events shift belief permanently. This is how the post reached **98 villagers believing seeds sown under the sign of the Ram don't rot** without any script forcing that outcome.

### Stage 4 — Testing and persistence
- A believer who holds `confidence >= 0.55` and has access to the required materials may spend resources to run a **witnessed test** ([21 §21.5](21-hidden-laws-and-hypothesis-engine.md#215-testing-protocol)).
- Test outcomes are sampled from the world outcome model (baseline + matching hidden laws); small samples can mislead, which is how superstition persists.
- A holder becomes `confirmed` at confidence≥.85 after personally observing ≥2 independent supported tests in the current lawVersion. Confirmation is evidence-based, not an omniscient guarantee of truth.
- Disconfirmed claims don't vanish: with high `belief.inertia` or low `curiosity`, they persist as **superstition**, often rationalized ("the gods punished that attempt").
- **Knowledge mortality**: death can erase actionable knowledge. When no living holder remains (confidence≥.2), emit `KnowledgeLost` once. Operator archives retain claims/evidence, but descendant chronicle access exposes only family stories, never lost predicates/test evidence. Rediscovery requires new observations/testing; no archive resurrection.

## 5.3 Church and tavern

Two institutions giving *very different* advice, both modeled as deterministic sinks plus language-model prose:

| Institution | Advice bias | Social effects | Notable dynamic |
| --- | --- | --- | --- |
| Church | piety, restraint, obedience, confession, interpretation of omens | Raises Light, lowers Shadow; spreads faith; confirmations of parish beliefs | A **new priest arrives** later as a scripted newcomer, introducing orthodox doctrine that conflicts with emergent forest-edge faith |
| Tavern | gossip, material pragmatism, suspicion, rumors, hypothesis exchange | Raises social contact, reduces loneliness/boredom, increases rumor spread and alcohol-related risk | Hotbed for false hypotheses and affiliation formation |

Agents choose between them via decision probabilities driven by `loneliness`, `anxiety`, `piety`, `affiliations`, and advice history. The church and tavern each maintain a rolling log of advice given, which feeds the weekly newspaper.

## 5.4 Faith and the "higher being"

Emergent arc from the source post, modeled as a state machine:

```mermaid
stateDiagram-v2
  [*] --> Rumors: "a few villagers sense something at forest edge"
  Rumors --> Gossip: sightings spread via tavern/church/family
  Gossip --> Cult: worshippers hold rituals at forest edge
  Cult --> Altar: council votes to build altar (against priest's vote)
  Altar --> Wishes: being grants wishes, good and double-edged
  Wishes --> Fading: worshippers decline
  Fading --> Vanished: no worshippers for ~1 year
  Fading --> Wishes: renewed worship
  Vanished --> [*]
```

### Altar and being state

<!-- contract:faith -->
```ts
interface AltarState {
  built: boolean;
  glow: number;             // 0..1, tracks collective belief
  wishCount: number;
  lastOracleTick: number | null;
  placeId: PlaceId | null;
}

interface HigherBeingState {
  phase: 'latent' | 'rumored' | 'present' | 'fading' | 'vanished';
  power: number;            // 0..1 derived from active worshipper count + mean faith confidence
  wishPowerCost: number;
  noWorshipperTicks: number;
  operatorPowerOffset: number;
  operatorOffsetUntilFrame: FrameNo | null;
  outstandingWishCosts: number;
  lastWishFrame: FrameNo | null;
}
```

Rules:
- `glow=clamp(sum(active worshipper faith)/(.6*max(population,1)),0,1)`; safe at zero population.
- **Oracle window**: midnight before each new season, i.e. the hour 23 → 0 transition after days 90, 180, 270, 360 ([18 §18.1](18-time-calendar-and-scheduling.md#181-time-units)). If at least one worshipper is present at the altar, a single oracle utterance in archaic register is spoken. The `narrative` request is issued at hour 22 of the last day so it is ready by midnight; if it is not, a template oracle line is used. Otherwise the being stays silent that season.
- **Wishes**: typed petition, never prose interpretation. Present/power≥.2, spend.2, max1/day. Rain→24h rain/flood-risk×2; healing→health+20/caster energy−20; reunion→existing lost child relocated home/sickness exposure; prosperity→transfer≤20 existing abandoned-store grain, no minting; malice→target fear/health−20, seeded5% lightning adds−80 (can kill), petitioner Shadow+5/conscience severity.8 **once**. Reject absent targets/prerequisites. Higher being can cause rule-defined miracles/harm; angel/demon cannot. No arbitrary model-chosen deaths.
- **Decay**: with no worshippers, `noWorshipperTicks` increments; after `BEING_FADE_TICKS` = 8,640 ticks (exactly 1 sim year of 360 days) the being fades and may vanish. The altar remains as a physical ruin and chronicle entry.

Higher-being implementation: `backend/src/sim/faith.ts`; trace tests: `backend/test/society-core.test.ts`.

## 5.5 Chronicle and weekly newspaper

- **Chronicle**: structured facts plus display prose. Descendants may learn family relationships/dates and social history from a **filtered structured memory**, not generated lines or extinct knowledge. Operator sees complete historical claims/evidence; villager views do not.
- **Weekly newspaper**: every 7 days, immediately create a structured digest and a run-language template. Required headline; include only populated sections among Village Matters/Market/Rumor Mill/Obituaries/Oracle-Weather. Narrative may improve display prose asynchronously; facts never change. Monthly report every 30 days uses the same mechanism. Always retain each issue even if older prose jobs are coalesced/dropped.

### Faith state thresholds

Default full-v1 RuleConfig.oracleEnabled=true; disabled faith-system fixtures do not create oracle effects. Noop/model failures affect prose only(07.16); actual world silence requires the explicit rule flag. Core faith/worship records in04, not a scan of historical prose.

Count worshippers as living agents with faith confidence≥.7 and worship in last 30 days. `power=clamp(sum(active faith)/(.6*max(population,1)) - outstandingWishCosts,0,1)`; costs recover .01/day with worshippers. First witnessed sighting: latent→rumored; ≥5 worshippers: present; zero worshippers: fading; 8,640 ticks continuously at zero: vanished. Renewed worship before vanishing restores present; after vanishing requires a new sighting or `awaken_being`. One seeded forest-edge sighting opportunity per exploring agent/day, p=.02. Altar glow uses the same denominator safely at population 0. Ordinary altar construction requires funded assembly motion and valid reachable site; it never forces priest opposition or passage. Scenario packs can demonstrate that arc.

God strength/weakness modifies a persisted `operatorPowerOffset` (±.2 per command, clamped[−1,1]), included in the derived power formula; it is not overwritten by the next faith update. Awaken enters rumored and offsets power to at least.2 for24h; absent new worship then fading. Natural latent/rumored phases do not instantly vanish just because worship has not yet formed. New priest arrives once at year2/day1 or faith share≥.2, whichever first; retires old priest's role without killing them.

Yearly report implementation: `backend/src/ops/reports.ts`; Discord digest: `backend/src/ops/discord.ts`; trace tests: `backend/test/operations-core.test.ts`.

## 5.6 Cultural metrics for operators

| Metric | Definition | Use |
| --- | --- | --- |
| Active hypotheses | Count with ≥ 1 living holder | Detect epistemic vitality |
| False-belief prevalence | Share of population holding a `false` hypothesis with confidence ≥ 0.7 | Observe superstition waves (e.g., 98/130) |
| Knowledge extinction rate | `KnowledgeLost` events per season | Track cultural fragility |
| Faith index | Mean confidence in higher-being beliefs + worshipper count | Drives altar glow and wishes |
| Council dissent | Fraction of opposing votes | Validate genuine opinion formation |
| Gossip reproduction number | Average agents told per hypothesis | Tune transmission rate |
