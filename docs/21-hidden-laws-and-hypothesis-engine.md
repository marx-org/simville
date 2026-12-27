# 21 — Hidden Laws and the Hypothesis Engine

[05](05-knowledge-and-culture.md) describes the *story* of knowledge: observe → hypothesize → tell → test → knowledge or superstition. This document specifies the *mechanism*: a closed fact vocabulary, the hidden-law DSL, how hypotheses are generated, how ground truth is computed for **any** hypothesis, and how tests produce verdicts. Without these, "discover invented laws" would be limited to hand-written scripts or to an LLM inventing claims.

## 21.1 Design constraints

1. **Truth is computed, never authored per hypothesis.** Villagers can form any claim expressible in the vocabulary; the world classifies it automatically.
2. **LLMs phrase, never decide.** Language models may paraphrase a claim's text for dialogue, but never create predicates, set truth values or see the law table.
3. False beliefs can arise naturally from coincidence/small samples/partial verdicts; authored traditions/introduced claims seed culture without forcing every outcome.
4. **Closed vocabulary, open combinations.** A small set of entities, conditions and outcomes yields thousands of candidate claims.

## 21.2 Fact vocabulary

An `Observation` is a set of typed fact tags attached to a work/exploration event.

<!-- contract:facts -->
```ts
type Fact =
  | { k: 'weather'; v: 'clear'|'rain'|'fog'|'storm'|'snow' }
   | { k: 'rainedWithinHours'; v: number }              // threshold predicate: elapsed hours <= v; missing rain never matches
  | { k: 'timeOfDay'; v: 'dawn'|'day'|'dusk'|'night' }
   | { k: 'moon'; v: 'new'|'waxing'|'full'|'waning' }
   | { k: 'skyEvent'; v: 'none'|'shootingStar' }
   | { k: 'pendulumSpin'; v: 'left'|'right' }
  | { k: 'sign'; v: 'ram'|'bull'|'twins'|'crab'|'lion'|'maid'|'scales'|'scorpion' }   // sowing sign
  | { k: 'place'; v: PlaceKind | PlaceId }
   | { k: 'item'; v: 'salt'|'ash'|'silverBell'|'ravenFeather'|'copperRing'|'luckyCoin'|'amulet'|'oakBark'|'tinCharm'|'pendulum'|'herb' }
  | { k: 'itemPlacement'; v: 'threshold'|'doorOfStable'|'hearth'|'field'|'body' }
  | { k: 'activity'; v: ActionId }
  | { k: 'season'; v: Season }
  | { k: 'companion'; v: 'alone'|'withPriest'|'withChild'|'withCrowd' };

type Outcome =
   | { k: 'recovered'; v?: 'fever'|'gout' } | { k: 'sickened'; v?: 'fever'|'gout' } | { k: 'seedRotted' } | { k: 'seedSprouted' }
  | { k: 'wolfAttack' } | { k: 'toolBroke' } | { k: 'quarrel' } | { k: 'goodHarvest' }
  | { k: 'ironQuality'; v: 'good'|'poor' } | { k: 'luckyDay' } | { k: 'badWell' } | { k: 'pregnant' };

interface FactPredicate { all: Fact[] }          // conjunction; max 3 facts in v1
interface Claim { when: FactPredicate; then: Outcome; direction: 'raises' | 'lowers' }
```

The vocabulary is versioned data (`data/vocabulary.json`). New enum values can be data-only **only if an existing interpreter understands their semantics**; new outcome/condition kinds need evaluator and event hooks. Equality predicates compare canonical values; `rainedWithinHours` uses ≤ with an explicit `neverRained` sentinel. Impossible/contradictory conjunctions are rejected. Moon cycles are 30 days (four equal phase buckets); sowing signs cycle through the eight listed signs in 45-day buckets of the 360-day year. These derive from sim time, not locale or wall clock.

Each outcome has an opportunity hook and baseline: recovery per sick-day .10; sickness per close infected contact .02; seed rot per plot/day .001 (×2 if moisture>.8); sprouting per newly-sown plot/day .25; wolf attack per isolated forest trip .01 (winter ×2); tool break per performing hour `max(0,.02*(.2-durability)/.2)`; quarrel per social encounter .05; good harvest at harvest .70; good iron per forge completion .70; lucky day per daily opportunity .10; bad well per daily water sample .05; pregnancy per eligible seasonal attempt .25. Rolls outside their opportunity/eligibility are forbidden. `goodHarvest`, `luckyDay` and `badWell` have explicit effects: harvest multiplier 1.1 vs .9, a +2 mood event with no minted goods, and a sickness exposure respectively. Complement pairs (rot/sprout, recovered/still sick, good/poor iron) use one roll, not independent contradictory outcomes. These are calibration defaults, not observed source facts.

## 21.3 Hidden-law DSL and ground truth

```jsonc
// data/hidden_laws.json
[
   { "id": "L001",
    "when": { "all": [ {"k":"item","v":"herb"}, {"k":"rainedWithinHours","v":6} ] },
     "effect": { "outcome": {"k":"recovered","v":"fever"}, "deltaP": 0.55 } },
   { "id": "L002",
     "when": { "all": [ {"k":"item","v":"ash"}, {"k":"itemPlacement","v":"threshold"} ] },
    "effect": { "outcome": {"k":"wolfAttack"}, "deltaP": -0.40, "relative": true } },
   { "id": "L003",
    "when": { "all": [ {"k":"item","v":"oakBark"}, {"k":"activity","v":"forge_item"} ] },
     "effect": { "outcome": {"k":"ironQuality","v":"good"}, "deltaP": 0.25 } }
]
```

**World outcome model:** apply all matching absolute deltas to baseline, then multiply by every matching relative factor `(1+deltaP)`, then clamp to [0,1]. Thus wolf risk .10 with relative −.40 becomes .06, not 0. Laws apply in stable ID order using `detmath`. Baseline associations (weather/moisture) can themselves make a claim true; absence of a hidden law does **not** make every expressible claim false. The named false traditions are curated so their controlled effect is zero.

**Ground truth for any claim** (used only for operator views, metrics and test evaluation, never given to agents or LLMs):

```
Δ = mean_j(P(then | intervention(when), context_j) − P(then | control(when), context_j))
truthValue(claim) = 'true'  if (claim.direction == 'raises' and Δ ≥ ε) or ('lowers' and Δ ≤ −ε)
                    'false' if |Δ| < ε
                    'inverse' if sign opposes the claim                    // rare, counts as false
ε = 0.08
```

**Rare-outcome correction:** the block above applies when control probability≥.10. Below.10 classify signed **relative** effect `Δ/max(P_control,.001)` against εRelative=.20; retain direction/inverse/unknown rules. Otherwise a real40% reduction of1% wolf risk would incorrectly be labelled false by an8-percentage-point absolute cutoff. Store absolute/control/relative estimates in operator cache. Unknown margin is.01 around the applicable threshold; test verdicts still use observable counts, never this classification.

`truthValue` measures a controlled effect, not correlation. Each kind has a feasible control; conjunctions change one named treatment variable with identical other context/opportunity. Enumerate finite eligible context grid (uniform eligible seasonal/calendar buckets, baseline context weights from vocabulary), else fixed10,000-case stratified sample seeded by `(seed,claimId,lawVersion)`. No suitable control/estimate within.01 of±ε→unknown. Store evaluator version/uncertainty in **operator presentation cache**, excluded from CoreState/hash. Run in bounded background batches≤100 cases between scheduler turns; queries show pending unknown. Never block600× ticks with10,000-case classification or consume agent RNG. Agent status cannot depend on cache readiness.

**Law pool and seeds.** Default fixed for a world: choose 6–10 rows from the versioned pool, including L001 and at least two winter-only rows. **Optional seasonal-change experiment** chooses a new set at season rollover, records a `LawSetChanged` command/event and increments `lawVersion`. Trials cannot mix versions; old verdicts/evidence retain their version. Recompute operator truth lazily; mark old confirmation as `historical` for planning until retested, without magically changing the villager's confidence. Default mode never changes laws silently.

### Complete starter law pool (25 rows)

Rows use the same DSL; “relative” means multiplicative. These are invented **design content**, not source claims. Every required ritual item has a physical acquisition/placement action (§21.9).

| ID | Conditions (all) | Outcome effect |
| --- | --- | --- |
| L001 | herb, harvested within 6h after rain | recovered(fever) +.55 |
| L002 | ash at house threshold | wolfAttack −.40 relative |
| L003 | oakBark during forge_item | good iron +.25 |
| L004 | winter, copperRing on body | sickened(fever) −.30 relative; **not gout** |
| L005 | winter, amulet on body, night | wolfAttack −.35 relative |
| L006 | salt in field, spring | seedRotted −.10 |
| L007 | ash in field, summer | goodHarvest +.15 |
| L008 | silverBell at field, dawn | seedSprouted +.20 |
| L009 | oakBark at threshold, fog | quarrel −.15 |
| L010 | pendulum at body, rain | recovered +.15 |
| L011 | copperRing at field, moon full | seedRotted +.15 |
| L012 | tinCharm at body, winter | recovered −.08 |
| L013 | salt at hearth, night | toolBroke +.10 |
| L014 | oakBark in field, sign bull | goodHarvest +.15 |
| L015 | amulet at threshold, storm | sickened +.10 |
| L016 | pendulum at field, dusk | seedSprouted −.15 |
| L017 | ash at body, summer | luckyDay +.15 |
| L018 | silverBell at hearth, snow | quarrel +.15 |
| L019 | salt at body, moon new | recovered +.12 |
| L020 | copperRing at hearth, dawn | good iron −.15 |
| L021 | oakBark at body, autumn | sickened −.25 relative |
| L022 | tinCharm in field, sign scales | seedRotted +.15 |
| L023 | amulet in field, fog | goodHarvest −.15 |
| L024 | ash at threshold, withCrowd | quarrel −.10 |
| L025 | pendulum at hearth, moon waxing | luckyDay +.15 |

Select winter-only rows from L004/L005/L012. Never activate a row whose opportunity hooks/items are disabled. Raven-feather, Ram, stable-ash-twig, salt-threshold, tin-fever cure, and full-moon river pregnancy traditions remain negative controls; do not conflate them with different active predicates.

Knowledge tree implementation: `backend/src/sim/knowledge-tree.ts` (discovery prerequisites + known mods); trace tests: `backend/test/economy-core.test.ts`.

## 21.4 Generating hypotheses

Hypotheses enter the world through exactly three paths:

| Path | Mechanism |
| --- | --- |
| **Noticing (emergent)** | Persist the last 40 **witnessed** observations per agent. Salience=`clamp(unusualness*arousal*recency,0,1)`, unusualness=`1/(1+sameFactCountInBuffer)`, arousal=1 for harm/astonishment else .5, recency=`2^(-ageHours/240)`. Enumerate feasible 1–3-fact subsets in canonical order; consider at most 3 candidates/agent/tick, registering at most 1 with probability `temperament.curiosity*salience*.35`. A negative outcome proposes `raises`, a favorable one `lowers` its adverse complement. Deduplicate by canonical predicate/outcome/direction, never by paraphrase |
| **Tradition (seeded)** | The folk-belief table in [05 §5.1](05-knowledge-and-culture.md) is injected at world creation as hypotheses with an `originator = 'tradition'` and 3–15 initial holders (elders, the miller, the priest) |
| **Introduced (events)** | Strangers and priests carry canonical claims in their goal packs. No `inject_hypothesis` God action exists in the approved 28+6 catalog; adding one is a future extension, not an undocumented v1.1 route |

**Claim text** is produced by `ClaimPhraser`: a template per predicate shape and locale (`"{item} at the {placement} keeps {outcome}"`), optionally paraphrased by the `dialogue`/`narrative` slot for variety in conversation. The paraphrase is display-only; the `Claim` object is canonical. Prose a villager *says* that contains a claim-like statement **does not create a hypothesis** (prose has no state effect; see [07 §7.11](07-inference-layer.md#711-prose-grounding-and-hallucination-guard)).

Originated claims start confidence .6, introduced .65, tradition .7; newly heard .3 before evidence. Inertia/pressure rules then apply normally. Initial holders/witness memories are explicit genesis facts; no hidden truth is used to set confidence. This gives originators legal access to testing without requiring unexplained prior gossip.

## 21.5 Testing protocol

A test is a **social event**, consistent with the village's own stories (8, 13, 19 witnesses; fair comparison; public verdict).

```ts
interface HypothesisTest {
  id: string; hypothesisId: string; testerId: string; tick: number;
  witnessIds: AgentId[];
  treatmentN: number; controlN: number;
  treatmentHits: number; controlHits: number;   // outcome counts sampled by the world outcome model
  verdict: 'supported' | 'refuted' | 'inconclusive';
  cost: Partial<Record<ResourceId, number>>;
}
```

1. **Preconditions**: confidence≥.55, feasible control/materials and≥2 consenting witnesses present at setup/verdict. Batch sizes2–20/arm; at most10 disjoint batches, total≤200/arm per trial, same lawVersion. Costs reserved per batch, not free rerolls. Witness count is not sample size. Independent tests need disjoint case IDs/different witness sets; a single case never counts twice.
2. **Execution**: for each case the world rolls the outcome with `P(outcome | facts)` using the **real facts** (treatment includes the claimed condition). Law deltas apply only if a real law matches.
3. **Verdict**: d=hitsT/nT−hitsC/nC; pooled p; se=`sqrt(p*(1-p)*(1/nT+1/nC))`; signedZ=(raises?1:−1)*d/se. If se=0 use signedZ=0, never NaN/Infinity. Supported if se>0/signedZ≥1.64; refuted if se>0/signedZ≤−1.64. Otherwise equivalence refutation requires nT,nC≥20 and the entire conservative90% interval `[WilsonLowerT−WilsonUpperC, WilsonUpperT−WilsonLowerC]` within[−.10,.10]; else inconclusive. Wilson intervals remain finite for all-zero/all-one data; small batches usually lack power, larger accumulated batches may refute. Sampling can mislead; this is bounded evidence, not certainty.
   Wilson interval for h/n uses z=1.645: center=(h/n+z²/(2n))/(1+z²/n), halfWidth=`z*sqrt((h/n)*(1-h/n)/n+z²/(4n²))/(1+z²/n)`, clamp bounds[0,1].
4. **Evidence**: supported positive/refuted negative/inconclusive0. Conclusive strength=`clamp(.15+.05*min(min(nT,nC),10)*abs(signedZ)/3,0,.6)`; equivalence with signedZ0 still has finite strength. Tester/witnesses use same immutable result; shock only refutation confidence≥.9/n≥10 each. Interim batches do not each count as independent confirmation; final aggregate gets one test ID.
5. **Chronicle**: verdict recorded as a structured `HypothesisTest` event with witnesses; the chronicle entry's `facts` hold the numbers; prose is generated per locale.

## 21.6 Status transitions

| Status | Condition | Effect |
| --- | --- | --- |
| `held` | confidence ≥ 0.2 | can be told; appears in portfolio **Knowledge** tab |
| `testing` | holder runs/attends a test | marks tester; costs materials |
| `confirmed` | confidence≥.85 and ≥2 independent supported tests personally observed in current lawVersion | Agent's evidence-based confirmation, **not guaranteed objective truth**; affects planning |
| `superstition` | confidence≥.7 despite ≥1 personally observed refutation | Agent status depends only on experience, never hidden truth; operator separately labels objectively false beliefs |
| `rejected` | confidence < 0.2 | fades; no longer told |
| extinct | zero living holders | `KnowledgeLost` event (true laws only matter practically) |

Thresholds 0.2 / 0.55 / 0.7 / 0.85 are named constants in `data/tuning.json`.

## 21.7 Transmission

Choose **one structured transmission opportunity per interaction**, before prose generation: `p=clamp(.35*sociability*clamp(.5+trust,0,1)*topicRelevance,0,1)`. If selected, listener receives supporting evidence `strength=.25*max(trust,0)*speakerConfidence`; distrust means no absorption, not a negative probability. Zero trust causes no pressure. Co-location/aliveness are rechecked at the fixed interaction boundary. Model-generated 3 vs 6 turns, choice of wording, and run language cannot multiply transmissions. Prose voices the outcome but never supplies decision prompts; prompts use canonical English facts only.

## 21.8 Secrecy and test hooks

- `hidden_laws.json` and `hypotheses.truth_value` are never joined into any prompt builder; builders accept only `AgentView` objects.
- CI inspects prompt structures for forbidden fields (`activeLaws`, `truthValue`, `deltaP`, law evaluator state), opaque law IDs and secret-file inclusion. Public hypothesis IDs/text may legitimately resemble a law; do **not** reject them, or ordinary numbers that happen to equal a delta. No hidden truth influences agent status/rule priors.
- Property test: evaluate all starter laws and negative controls analytically, then random feasible claims against an independent controlled evaluator; near-threshold cases must be `unknown`, not forced into a 99% classification target.
- Replay test: hypothesis formation and test outcomes consume only the RNG substreams `knowledge:<agentId>` and `outcome:<eventId>`.

## 21.9 Physical items, provenance, and hybrid trials

- Ritual consumables (`salt`, `ash`, `oakBark`, `ravenFeather`) and reusable props (`silverBell`, `copperRing`, `amulet`, `tinCharm`, `pendulum`) are actual stock/lots or item records, not free fact labels. Ash: burn 1 wood→1 ash in 1h; bark/feather: forage yields one chosen kind in 2h; other props are purchased from a caravan (salt 5 pfennig/unit, charms/ring 50, pendulum/bell 100). A reusable prop is reserved to one test and placement at a time. Their baseline effects are zero except explicitly authored temperament comfort; laws supply material effects.
- Herb lots retain **harvest tick and last-rain tick at harvest**, owner/place and spoilage carry. A cure evaluates harvest provenance, not current weather. Ritual placements persist at a target place/agent and are removed by consuming/moving their item; `House.ashRing` derives from an ash-threshold placement.
- **Hybrid tests selected by the operator:** immediate quality/well/ritual-luck tests use bounded abstract cases and take 2h setup+execution; harvest/sprouting/rot use real plot cohorts until the relevant event; sickness/recovery use eligible consenting patient cohorts for up to 30 days; wolf trials observe eligible real trips for up to 30 days; pregnancy trials follow eligible families for up to 360 days. No pregnancy/harvest verdict after a generic 2h action.
- `run_test` performs2h setup then releases tester. Recruitment/cases/costs/witnesses/lawVersion persist. On interruption villagers **judge remaining completed results** under §21.11; operator view marks attrition/partial sample. Never mix law versions, duplicate cases or invent outcomes. Missing both arms prevents a numeric verdict; unused reservations release once.
- Archive stories never restore actionable predicates/evidence to descendants. Extinction is zero living holders with confidence≥.2; emit once on transition. Rediscovery by new observations creates a new living holder and a `KnowledgeRediscovered` event; historical hypothesis identity can remain for operator analysis. Agent chronicle access exposes family dates/stories but no lost claim/evidence.

Iron-quality events attach good/poor to lots/items; good tool wear multiplier .8, poor1.2, standard1. Quality changes material consequences, not just dialogue. Mixing preserves provenance; the forge's single quality roll determines output category from quantity-weighted inputs.

Recovery success clears the infection and restores20 health for herb treatment (natural recovery restores5), clamped100; mere treatment without success may add2 care health but never emits a recovered outcome. Trials observe these actual transitions, not a second unrelated cure roll. Operator false-belief metrics report classification coverage/pending unknowns, not silently count unknown as false.

## 21.10 Source-story physical hooks and claim mappings

All listed stories are testable in v1. Illness outcomes default to **fever** when v omitted; gout is explicit, so a copper-ring fever law does not accidentally validate a gout claim.

| Source claim | Canonical condition → outcome/direction | Hook/control |
| --- | --- | --- |
| Copper rings prevent gout | item=copperRing, placement=body → sickened(gout), lowers | Real eligible age≥40 patient cohorts; no-ring controls,≤30-day trial |
| Left-spinning pendulum finds bad water | item=pendulum, pendulumSpin=left → badWell, raises | `test_well` records physical spin and actual sampled water result; right-spin controls |
| River bathing at full moon helps pregnancy | moon=full, activity=bathe_river, place=riverbank → pregnant, raises | Eligible consenting couples, non-bathing control at same moon/time; real conception opportunities,≤360days |
| Silence at shooting star brings business luck | skyEvent=shootingStar, activity=stay_silent → luckyDay, raises | Persist witnessed omen/silence, next-day actual market-fill opportunity; speaking control,≤30days |
| Merchant lucky coins | item=luckyCoin, place=market → luckyDay, raises | Reusable purchased coin; no-coin actual trade controls |
| Tin charms cure fever | item=tinCharm, placement=body → recovered(fever), raises | Actual fever patient/control cohorts |
| Ash twig over stable door deters wolves | item=ash, placement=doorOfStable → wolfAttack, lowers | Actual eligible trips near authored stable-door anchors; no placement control; no livestock entity required |
| Salt threshold keeps plague away | item=salt, placement=threshold → sickened(fever), lowers | Fever contact cohorts, not gout |
| Silver bell during fog spreads plague | item=silverBell, weather=fog → sickened(fever), raises | Real fog/contact cohorts, no-bell controls; not the snow/hearth quarrel law |

- **Gout:** separate noncontagious episode, daily onset p=.002 for age≥40, natural recovery .05/day, health−.05/hour, max30days. Fever is contagious and uses existing rates. Persist strain/contagious flag/episode start/end; care has no undocumented copper-ring effect. Existing recovery laws default fever; unknown strains rejected.
- **Pendulum/water:** reusable pendulum, `test_well`1h, consumes1 water sample from finite well reserve100/day. Spin p=.5 left/right independently of water condition unless an active DSL law says otherwise. Immediate abstract well cases sample actual world outcome model, never read truthValue. Per-case control fixes right spin; a test may aggregate batches over several days with actual costs. Water is a resource for testing, not a new thirst survival system.
- **Shooting stars/silence:** one seeded sky-event opportunity at23:00, p=.02/night, visible for1h; only outdoor witnesses receive fact. `stay_silent`1h suppresses optional speech, cancelled by emergencies. Omen+action memory stays until next eligible market opportunity; luckyDay affects **order-fill priority** within deterministic market matching (not minted coin/guaranteed profit). Record actual fill/no-fill as the observed business outcome.
- **Bathing:** `bathe_river`1h at an authored safe exterior riverbank anchor, health+1/warmth−5. No authoritative body enters river/solid geometry. Persist last bathing tick/moon in personal witnessed facts; conception reads that context but baseline p=.25 is unchanged by this false tradition. No explicit sexual prose.
- Ritual props luckyCoin/copperRing/tinCharm/pendulum cost50/50/50/100pfennig, one owner/reservation each. Real opportunities only. On seasonal law change stop old-version recruitment, judge remaining old-version completed cases as **partial**, then mark that evidence historical for current planning; never mix versions.

## 21.11 Trial state machine and partial verdicts

**Selected behavior:** villagers may judge incomplete surviving samples and reach misleading conclusions. Preserve this bias visibly; do not silently replace it with a scientifically stricter automatic-inconclusive policy.

States: `recruiting → setup → collecting → judging → completed`; interruption enters judging with partial=true. A terminal trial with no analyzable arms is `inconclusive`, not a fabricated success. At registration freeze claim/condition/control, lawVersion, maximum batches10, requested batch size2–20 per arm, outcome window and intended case count. Reserve only admitted cases' costs; no reserve for imaginary future patients. One active trial per tester, at most32 village-wide. Recruitment lasts≤7 days within the total outcome deadline; each candidate must consent/guardian-consent, meet physical eligibility and not be in another trial.

Candidate order is eligibility then stable ID; seeded shuffle assigns equal planned arm sizes, avoiding intentional ID treatment bias. New batches use disjoint case IDs; repeat participants only after a distinct eligible opportunity (e.g. different seasonal conception attempt), never the same recovery/trip/harvest twice. Record dependencies so “independent tests” cannot reuse a case or claim the same witness set under a new ID. Context/control change only the registered treatment variable; unavailable control prevents enrollment.

Setup2h fixes current witnesses (≥2 living consenting). Abstract quality/water cases consume physical samples at setup and finish then; other cases subscribe to actual world opportunities. Outcome windows: crops until harvest or year end; illness/wolves/business≤30 days; pregnancy≤360 days. Enrolled cases consume reserved treatment/sample cost when treatment is actually applied; unused future batches release on stop. Finished cases retain their physical consequences.

Case states `enrolled|running|observed|missing`: observed records exactly one terminal outcome true/false and its event/frame. Natural opportunity rolls still happen in the world, not a second trial RNG roll. Departing/dead/unobservable cases without a terminal observation become missing; already recorded outcomes are not erased. Deadline, cancelled setup, tester death, lost witnesses, material shortage or law change stops recruitment. A surviving setup witness can announce the result if tester died; if nobody can observe/announce, keep an operator-only partial result and do not update living beliefs.

**Judging partial samples:** drop missing/unobserved cases, compute n/hits from each remaining arm, and apply §21.5's same signed-z/Wilson rules if both arms have≥1 observation. If either arm has0, report inconclusive with zero evidence. Numeric verdict may be supported/refuted even with uneven/biased survivors; no hidden rebalancing or truth lookup. Mark `partial=true`, stopReason, plannedN/observedN/missingN per arm, coverage and lawVersion. Partial supported tests can count toward a villager's evidence-based confirmation when personal-observation/independence/current-version rules hold: confirmation is **not objective truth**. Operator metrics separate complete/partial verdicts.

Emit one final logical test ID/result; never a confirmation for each interim batch. Present living witnesses/tester receive one deduplicated evidence ID with §21.5 strength; no coverage discount unless later explicitly configured/versioned. Law-change judging uses only old-version results; those cannot confirm a current-version law. Snapshot resumes enrollment/subscriptions by case/event IDs, never rerolls completed cases. Release remaining escrow and participant locks only once.

**Fixtures:** planned10+10, observed8+3 → partial verdict from8+3, original counts remain visible; observed5+0→inconclusive/no pressure; tester dies after4+4 with surviving witness→partial announced verdict; law changes after6+6→old-version partial, no new-version evidence; same observation replayed→no additional hit/evidence/payment.

<!-- contract:trials -->
```ts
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
```

TrialInput batchSize2..20/requestedBatches1..10, no duplicate witnesses/items/lots, no self-as-both-arm subject/opportunity; resulting case count≤400. Tester may witness their own setup but at least2 other witnesses consent. Cost schedule: iron-quality case consumes1 iron eighth-unit+1 bark unit if treated; water case1water+reusable pendulum; herb-treatment patient1 herb (control usual care without herb); crop case one real plot's seed/work; wolf case one real trip+actual ritual material; pregnancy/market case actual consenting attempt/order, no extra manufactured outcome. Salt/ash/bark placement consumes1 whole unit per subject/site at first application, not every subsequent observation; props lock until case ends. Setup witnesses and case consents recorded as structured resolutions, not inferred from prose.

**Finite outcome windows:** whole illness trial≤30 days, but each recovery case measures **recovery within48h after intervention**, not eventual cure by day30. Gout uses7-day per-case window. Still sick at cutoff is observed false, not missing; death/withdrawal without an observable terminal outcome follows selected partial-sample rule. Later natural recovery does not overwrite that case. This prevents the7-day illness expiry making every control/treatment “recovered” and hiding a real timing effect. Episode expiry emits a recovery event even if no earlier daily recovery roll succeeds; only events inside the case window count.

**Plant outcomes:** newly sown stays sown until sprouting. One daily categorical roll: rot(.001 or weather/law-adjusted), then sprout(.25 adjusted), else neither; clamp probabilities to nonnegative and normalize only if sum>1. Sprout enters growing, no automatic next-day sprout. Rot decreases plot health.1 and records seedRotted; health0 marks rotted. Growing plots have daily rot opportunity without a second sprout roll. At day200 a growing plot becomes ripe; harvest yield includes current health and tending, never an undefined newly drawn rotLoss. Observed trial rot means at least one realized rot within that plot's registered window; actual harvest/stock remains unique.

Mapped source controls above take precedence; other claims choose the first feasible varying fact in order item/placement/spin/activity/weather/moon/sign/time/companion/season/place, keeping the registered outcome opportunity. Freeze treatment/control plan at registration; no feasible control→unstartable, not an invented fair test. Oracle-at-midnight is a **fixed faith observation rule** (05), tested by actual witnessed eligible/noneligible altar visits, not an extra stochastic DSL outcome/trial or authored hidden truth. It still changes faith only through structured observations. Silver-bell/fog is a seeded13th tradition; normalize default fever strain before signature/deduplication.
