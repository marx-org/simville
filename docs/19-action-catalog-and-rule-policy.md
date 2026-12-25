# 19 — Action Catalog, Situations, and Rule Policy

The decision model chooses *among legal options*; the world decides what is possible ([03](03-backend-simulation-core.md)). This document defines the options: what an action is, the catalog of v1 actions, the **situations** that turn world state into a 2–6-option question, and the **rule policy** (`RulePrior`) that serves as the `rules` adapter, as the fallback tier, and as a permanent blend into every model result.

## 19.1 Action definition

```ts
interface ActionDef {
  id: ActionId;
  category: 'survival' | 'work' | 'social' | 'moral' | 'culture' | 'civic' | 'life';
  tags: ActionTag[];                       // 'transgression' | 'prosocial' | 'risky' | 'faith' | 'gossip' | 'solitary' | ...
  location: LocationRule;                  // 'home' | 'workplace' | 'place:<kind>' | 'target' | 'anywhere' | 'altar'
  durationTicks: number | { min: number; max: number };   // sim hours, drawn from the action's RNG substream
  effectMode: 'onCompletion' | 'perPerformingTick' | 'setupTrial';
  interruptPolicy: 'cancelReleaseUnused' | 'pauseResume';
  paramsSchema: string;                    // typed target/recipe/quantity/claim schema
  preconditions: Predicate[];              // evaluated at option generation AND again at action start
  consumes?: Partial<Record<ResourceId, number>>;
  yields?: Partial<Record<ResourceId, number>> | 'recipe';
  needEffects: Partial<Record<NeedId, number>>;   // signed change applied over the action (hunger -16 per ration eaten, etc.)
  moral?: { severity: number; lightDelta?: number; shadowDelta?: number; remorseEligible?: boolean };
  social?: { target: 'agent' | 'group' | 'none'; producesConversation: boolean };
  questionKey: string;                     // i18n/prompt key for the option text (always rendered in English for the decision model)
}
```

### Lifecycle

`chosen → traveling → performing → completed/cancelled`. Reserve materials/coin/tool/site/target capacity at start. Arrival starts performing accounting at next boundary; persist start/end. Sleep/warmth/wear accrue once per performing hour; production consumes/yields once at completion. Interrupts (hunger≥80, energy≤15, health≤30, hazard, summons) cancel and release unused reservations, never refund consumed goods/hourly effects. Work may pause/resume with same reservation if safe. Validate completion prerequisites again; failure cancels without yield. Non-production completion phase 7; production phase 8. No parallel conflicting actions.

## 19.2 Catalog (v1)

Needs effects are per completed action. `R` = ration (hunger −16). All durations are sim hours.

### Survival

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `eat_bread` | home / anywhere | 1 | personal bread or accessible pooled household bread | consume 1 reserved bread; hunger −16 |
| `eat_at_tavern` | tavern | 1 | `coin ≥ price(meal)`; tavern stock ≥ 1 | pay coin to innkeeper; hunger −16; loneliness −3 |
| `forage` | forest/field edge | 2–3 | season ≠ winter or famine valve; finite reserve | 0–3 actual `wildFood` rations; no invented bread |
| `sleep` | home | 6–9 | hour in 20..8 or energy ≤ 15 | energy +8/h; health +1/h if fed |
| `warm_up` | home / tavern | 1–2 | winter/storm; has `wood` or `charcoal` or tavern fire | warmth +; consume wood |
| `seek_healing` | home / healer | 2 | sick | health +; may use `feverHerb` (invented law governs effect) |
| `rest_idle` | anywhere | 1 | — | boredom +, energy +2 |

### Work (see [20](20-economy-and-labor.md) for recipes and yields)

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `farm_field` | assigned plot | 4–8 | season appropriate, functional tool; below.2 reduced efficiency | plot progress/harvest grain |
| `chop_wood` | forest | 3–5 | axe/tool | +`wood` |
| `burn_charcoal` | kiln | 4 | 2 wood | → 1 charcoal ([06](06-world-systems.md)) |
| `mine_ore` | mine | 4–6 | pick tool | → 1 ore |
| `smelt_iron` | smelter | 4 | 2 ore + 2 charcoal | → 1 iron |
| `forge_item` | forge | 4 | iron + inputs per recipe | exact recipe output, no fractional tools |
| `bake_bread` | bakery | 2 | baker shift + 4 grain + 1 wood | →8 bread; ready-food shortfall imported, not assumed home production |
| `tend_stall` / `trade_market` | market | 3–6 | stock to sell or coin to buy | market orders ([20](20-economy-and-labor.md)) |
| `serve_tavern` | tavern | 4–6 | innkeeper role | meals sold; gossip hub |
| `keep_watch` | patrol route | 6–8 | watchman role | wolf-risk mitigation; night observations |
| `preach_service` | church | 2 | priest role | faith/Light of attendees; advice log |
| `repair_house` | own house | 3 | nails/wood | `decay` −; may repaint/extend per [06](06-world-systems.md) |
| `repair_tool` | workshop | 1 | .5 iron, 20 pfennig, smith available | durability +.5 capped at 1; payment to smith |
| `pick_herb` | meadow | 2 | — | +`feverHerb` tagged `rainedRecently` |
| `hunt_game` | forest | 4–6 | spear; winter risk | +food, wolf-attack risk |

### Social

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `chat` | with target | 1 | target within 20 m or reachable | conversation; loneliness −; relationship familiarity + |
| `gossip` | tavern/market | 1 | holds a hypothesis or rumor | conversation; may transmit hypothesis ([21](21-hidden-laws-and-hypothesis-engine.md)) |
| `visit_tavern` | tavern | 2–4 | — | loneliness −, boredom −, hypothesis exchange, coin − (drink) |
| `attend_church` | church | 1–2 | open/service | faith pressure+, loneliness−; stable piety trait unchanged |
| `seek_advice` | priest or tavern keeper | 1 | target available | advice from institution; may form belief |
| `comfort` | target | 1 | target grieving/afraid | target mood +; Light + |
| `argue` | target | 1 | grievance exists | relationship −; may escalate to `brawl`; Shadow + if cruel |
| `court` | target | 2 | both adult, unmarried | affection ±; step toward marriage |
| `propose_marriage` | target | 1 | affection ≥ threshold, housing available | marriage vote of both agents' decisions |
| `gift` | target | 1 | has item/coin | trust +, debt − |
| `help_neighbor` | target | 2–3 | target in need | resource transfer or labor; Light + |

### Moral

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `steal` | target stash/stall | 1 | target not present or distracted | transfer item/coin; `transgression` severity 0.5–0.7; witness chance |
| `lie` | with target | 1 | in conversation | deception; severity 0.2–0.4 |
| `confront` | target | 1 | grievance | public dispute, reputation effects |
| `report_to_council` | council clerk | 1 | accusation | adds agenda item |
| `forgive` / `apologize` | target | 1 | prior conflict | relationship +; `remorse` flag resets part of conscience |
| `harm` | target | 1 | `temper` high or desperation | health −; severity 0.8+; chronicle `dispute` |
| `confess` | priest | 1 | has transgression history | remorse; Light +, Shadow − |

### Culture and faith

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `observe_closely` | work site | 1 | curiosity ≥ 60 | raises observation encoding probability |
| `run_test` | witnessed site | 2 setup | confidence≥.55, control/materials/witnesses | immediate or pending outcome-specific trial ([21](21-hidden-laws-and-hypothesis-engine.md)) |
| `tell_hypothesis` | target/group | 1 | holds hypothesis | transmission roll |
| `worship_altar` | altar | 1–2 | altar built or forest edge | faith +, glow input |
| `wish_at_altar` | altar | 1 | being phase `present` | wish table lookup ([05](05-knowledge-and-culture.md)) |
| `explore_edge` | forest edge | 3 | — | sighting chance (rumors → being) |
| `consult_chronicle` | church/library | 1 | literate role | gets ancestor chronicle context |

### Civic and life

| Action | Where | Dur | Preconditions | Effects |
| --- | --- | --- | --- | --- |
| `attend_council` | council hall | 2 | adult/session/petition | attendance; one equal adult ballot |
| `vote` (resolution only) | hall/proxy | 0 | active motion | for/against/abstain; no ActionDef |
| `pay_tax` / `refuse_tax` | clerk | 1 | levy active | coin transfer or resentment + risk |
| `join_hunt` | forest | 6 | council-authorized hunt, spear | wolf risk −, danger + |
| `join_festival` | square | 3–6 | festival active | loneliness −, mood +, gossip |
| `raise_child` | home | 3 | has child < 12 | child malleability inputs |
| `do_chores` | home | 2 | — | house `decay` slows; need relief for family |
| `wander` | anywhere | 1–2 | — | boredom −, observation chance |

## 19.3 Situations (the "question" builder)

A **situation** is a recognizable decision context. `SituationBuilder` picks one per decision, selects 2–6 legal candidates (always including at least one `solitary/default` option so masking never empties the set), and fills `questionKey` + per-option keys. The decision model always receives **English** prompt text built from catalog keys, independent of UI locale; locale only affects prose generated afterwards. (This resolves the per-locale calibration question: decision prompts are locale-neutral.)

| Situation | Trigger | Question (EN template) | Candidate actions |
| --- | --- | --- | --- |
| `MORNING_ROUTINE` | hour 6–8 | "What does {name} do this morning?" | `farm_field`/role work, `eat_bread`, `do_chores`, `visit_tavern` |
| `WORKDAY` | hour 8–17, has role | "Does {name} work today or do something else?" | role work, `help_neighbor`, `visit_tavern`, `wander` |
| `EVENING_FREE` | hour 17–21 | "How does {name} spend the evening?" | `visit_tavern`, `attend_church`, `chat`, `do_chores`, `sleep` |
| `HUNGRY_FOOD_AT_HAND` | hunger ≥ 50, has bread | "{name} is hungry and has bread. What now?" | `eat_bread`, `eat_at_tavern`, `help_neighbor`(share), `steal`(no) — only legal subset |
| `HUNGRY_NO_FOOD` | hunger ≥ 50, no food | "{name} has no food. What does {name} do?" | `forage`, `eat_at_tavern`, `seek_advice`, `steal`, `help_neighbor`(ask) |
| `NEIGHBOR_STARVING` | neighbor hunger ≥ 80 visible | "{target} is starving. Does {name} help?" | `gift`, `help_neighbor`, `report_to_council`, `rest_idle` |
| `SICK` | health < 60 or sick flag | "{name} is ill." | `seek_healing`, `pick_herb`, `attend_church`, `rest_idle` |
| `LONELY` | loneliness ≥ 70 | "{name} feels alone." | `visit_tavern`, `attend_church`, `chat`, `court` |
| `BORED_RESTLESS` | boredom ≥ 65 | "{name} is bored." | `wander`, `explore_edge`, `argue`, `visit_tavern`, `observe_closely` |
| `CURIOUS_IDEA` | curiosity ≥ 60 and holds hypothesis | "{name} wonders whether '{claim}' is true." | `run_test`, `tell_hypothesis`, `seek_advice`, `rest_idle` |
| `RUMOR_HEARD` | received hypothesis | "{name} heard that '{claim}'. Does {name} believe it?" | `accept`, `question`, `spread`, `ignore` (maps to belief updates, not world actions) |
| `GRIEVANCE` | recent harm/insult | "{target} wronged {name}." | `confront`, `report_to_council`, `forgive`, `argue`, `harm` |
| `TEMPTATION` | stash visible, low witnesses | "{name} could take {item}." | `steal`, `ask_for_it` (`gift` request), `walk_away` |
| `FAITH_SIGHTING` | rumor/forest edge nearby | "{name} senses something at the forest edge." | `explore_edge`, `worship_altar`, `attend_church`, `ignore` |
| `COUNCIL_VOTE` | session motion | "The council debates: {motion}. How does {name} vote?" | `for`, `against`, `abstain` |
| `TAX_LEVIED` | tax decree | "A tax of {n} is due." | `pay_tax`, `refuse_tax`, `hide_coin`, `ask_exemption` |
| `COURTSHIP` | affection ≥ 0.5 | "{name} cares for {target}." | `court`, `propose_marriage`, `gift`, `walk_away` |
| `STRANGER_ARRIVES` | newcomer present | "A stranger, {stranger}, is in the village." | `chat`, `confront`, `report_to_council`, `avoid` |
| `WHISPER_RECEIVED` | angel/demon whisper | "A voice suggests: '{line}'." | follow-suggested action, ignore, `confess`, `argue` |
| `FESTIVAL` | festival active | "The village feast is on." | `join_festival`, `gossip`, `serve_tavern`, `work` |
| `WOLF_ALERT` | wolf hazard | "Wolves are near." | `join_hunt`, `hide_home`, `warn_neighbors`, `keep_watch` |
| `FLOOD_ALERT` / `FIRE_ALERT` | hazard | "{hazard} threatens the village." | `help_neighbor`, `protect_stock`, `flee_home` |
| `NIGHT_DUTY` | hour 20–5, watchman | "Night watch: something stirs." | `confront`, `warn_council`, `keep_watch`, `search` (see sample in [04](04-agent-model.md#48-decision-pipeline)) |

Immediate resolutions use typed `ResolutionDef`: rumor `accept/question/spread/ignore`; vote `for/against/abstain`; job `accept_job/decline_job`; marriage/conception `consent/refuse`; tax `hide_coin/ask_exemption`; wish `rain/healing/reunion/prosperity/malice`. Rumor evidence ID applies once, not again on acceptance. `ask_for_it` requests a gift, never transfers unwilling target goods; `walk_away/avoid/ignore` have no material effect.

Normalize aliases before prompting: `warn_council`→`report_to_council`, `confront_publicly`→`confront`, `work`→role action, duration-bearing `spread`→`tell_hypothesis`. Register missing actions: `eat_food` (1h wildFood ration, hunger−16), `brawl`→`harm`, `search` (2h reachable place/structured lost target, no guaranteed find), `hide_home/flee_home` (travel then 1h safe rest), `warn_neighbors` (1h hazard notice), `protect_stock` (2h move≤20 owned units to safe store), `place_ritual` (1h physical item/target placement), `acquire_ritual` (2h forage/purchase per [21](21-hidden-laws-and-hypothesis-engine.md)).

Priority: hazard, critical health, hunger≥80, energy≤15, civic summons, social resolution, ordinary hunger≥50, scheduled work, loneliness/curiosity/boredom, free time. Tie by situation ID. Duration-bearing sets append rest_idle/safe hide_home; immediate resolutions use typed defaults (abstain/decline/refuse/ignore), not a non-vote rest action. Trim to6. One legal option executes without inference. JOB_OFFER only from board. Max1 ordinary/3 immediate resolutions per agent/frame, same cohort budget.

Additional builders make maintenance/provisioning reachable: `HOUSE_UPKEEP` decay>.3 or capacity planning→repair_house(mode)/do_chores/trade_market/rest; `TOOLS_WORN` durability<.3→repair_tool/forge_item/trade_market/rest; `FOOD_PROVISIONING` household edible cover<2 days→trade_market(contract/buy)/eat_at_tavern/forage/rest; `PARENTING` child needs→raise_child/comfort/seek_healing/gift/rest; `FAMILY_PLANNING` seasonal eligible pair→typed consent/refuse. Priority after urgent needs and before ordinary work when a required stock/tool/site is missing. A registered action with no reachable situation is a linter failure.

## 19.4 Rule policy (`RulePrior`)

Deterministic utility model; also the `rules` adapter for the `decision` slot.

```
urgency(n)  = sigmoid((need_n − θ_n) / s_n)            // θ: hunger 60, energy(inverted) 25, loneliness 65, boredom 60, ...
U(a) = Σ_n urgency(n) · relief(a, n)                   // relief from ActionDef.needEffects, normalized to [-1,1]
     + Σ_tag Σ_trait affinity[trait][tag] · temperament[trait]
     + 0.6 · relationshipTerm(a)                       // trust/affection toward target, debts
     + 0.8 · beliefTerm(a)                             // belief confidence × belief→action map (e.g. "merchant brings misfortune" → avoid)
     + 0.7 · dutyTerm(a)                               // role shift, equal-adult assembly attendance, service
     − riskTerm(a) · (1 − 0.5*boldness − 0.5*fearlessness)
p_rules(a)  = softmax(U / τ),   τ = 0.35 + 0.5 · (1 − stubbornness)     // stubborn agents are more habitual
```

Complete v1 nonzero affinity table (`data/affinity.json`; omitted cells zero):

| Trait → tag | `prosocial` | `transgression` | `faith` | `gossip` | `solitary` | `risky` |
| --- | --- | --- | --- | --- | --- | --- |
| curiosity | 0 | +0.2 | 0 | +0.2 | +0.2 | +0.3 |
| anxiety | +0.1 | −0.3 | +0.4 | +0.1 | +0.2 | −0.5 |
| sociability | +0.5 | 0 | +0.2 | +0.6 | −0.6 | 0 |
| stubbornness | 0 | +0.1 | 0 | −0.2 | +0.2 | 0 |
| empathy | +0.7 | −0.5 | 0 | −0.1 | 0 | 0 |
| piety | +0.2 | −0.6 | +0.9 | −0.1 | 0 | 0 |
| temper | −0.3 | +0.4 | 0 | 0 | 0 | +0.3 |
| authorityRespect | +0.2 | −0.4 | +0.2 | 0 | 0 | −0.2 |

## 19.5 Combining model output with code (order of operations)

Model sees traits/needs/mood/beliefs. Temperament enters code **through the RulePrior mixture**; no additional independent trait multiplier/logit is added afterward. Safety/conscience modifiers are explicit and shared by model/rules paths:

1. `p_model` from the adapter, or `p_rules` if no model result.
2. **Blend**: `p = (1 − λ) · p_model + λ · p_rules` with `RULE_BLEND λ = 0.25` (λ = 1 when no model). Temperament and needs therefore always shape behavior even if a model ignores them.
3. **Categorical modifiers**: for p_i>0 use log(p_i)+m_i and normalize exponential weights; p_i=0 stays exactly0 (no log0/Infinity persisted). Zero modifiers preserve p within1e−12. Not binary log(p/(1−p)), which biases categorical probabilities:
   - conscience: `m = −3.0 · (conscience/100) · (1 − desperation) · severity(a)` for `transgression` actions (desperation from [04 §4.3](04-agent-model.md#43-conscience-gewissen--non-linear-curve));
   - urgent need override: `+2.0` to the action that directly relieves a need ≥ its urgent threshold (hunger ≥ 85 → `eat_*`);
   - affiliation: `+0.8` to actions endorsed by a followed leader/institution, `−0.8` for actions opposed;
   - hazard override: `+1.5` to `flee_home`/`join_hunt` per role during alerts.
4. **Mask** illegal options (preconditions re-checked now) → probability 0; **renormalize**; if everything is masked choose the situation's `default` option.
5. **Sample** with the agent's decision RNG substream.

Every step's inputs/outputs are recorded in the `DecisionResolved` event (`pModel`, `pRules`, `modifiers`, `final`, `chosen`, `source`) so behavior is debuggable.

Relief=`clamp(-signedNeedEffect/16,−1,1)` for high-is-bad needs, reversed for energy/conscience. Missing affinity cells default 0; the shown table is the complete v1 nonzero map. RelationshipTerm=target trust+.5*affection−.1*debt; dutyTerm=1 on shift/service else 0; riskTerm is authored [0,1]. BeliefTerm uses only canonical claim→action links (herb timing, ritual placement, avoidance, test/tell), unsupported links 0. Endorsements use structured advice, never quotes. Safety modifiers apply on model **and rules** paths. All-masked fallback must be legal; start conflicts cancel and rest, never force an illegal action.

### Effect defaults and capacity

Chat/gossip loneliness−12; tavern−18/boredom−12 with10-pfennig drink; church loneliness−6/faith pressure+.05; comfort target loneliness−6; rest energy+2; sleep energy+8/h without awake−1; chores decay−.01; repairs per [06](06-world-systems.md). Warm_up uses an existing fire or fuels one with1 wood/.5 charcoal for8h, then warmth+10 at completion; fuel is **shared per house**, not consumed per occupant/hour. Occupants gain warmth+5/h while heated, clamped100. Household fuel attempts at06/14/22 consume pooled stock only when no fire remains. Healing without herb+2 health; provenanced herb roll may add20. Work hunger+.5/h/energy−2/h; winter hunger+.5/h; children half hunger drift. Discovery curiosity−25/novelty boredom−12; no double phase/completion effects.

Warmth [0,100] falls2/h outdoors in winter, .5/h in heated maintained housing; warmth<20 health−1/h. Hunger≥80 health−1/h; infection drain .1/h for7 days (severe plague up to.5/h), natural daily recovery per [21](21-hidden-laws-and-hypothesis-engine.md). Health≤0 death once. Contact means same trigger/≤2m at boundary, not all relations. Wolf .01/trip (.02 winter), flood .001/day spring/autumn (.0002 otherwise), fire .0001/heated-place/day; severity[0,1], duration24–72h, damage once/event. Sites/venues reserve capacity by urgency/ID; unreachable destination is illegal.

Immediate resolution utilities: vote for=`expectedNeedRelief+.5*trustInProposer-costSharePfennig/1000+endorsement`, against=negative for, abstain=0. Food/defense relief[0,1], tax cost exact. Job accept=`newSkill-oldSkill+.3*needForCoin`, decline0. Consent=`mutualAffection-.5` when hard prerequisites hold, refuse0. Same temperament softmax; no hidden role weights. Unregistered effects are catalog errors, never model-created actions.

Work-age legality: apprentices14–17 may assist farming/baking/chores for≤6h/day; heavy mining/smelting/armed hunts require18. Under14 no occupational shift. Sleeping/night availability uses explicit hour>=20 or hour<=8, not an impossible chained interval20..8. All defaults, aliases, recipe variants, resolution options and preconditions are included in the catalog linter; implementation cannot invent missing actions ad hoc.

### Parameter and conflict defaults

Every option is `{actionId,params}`, not just an ActionId; multiple targets/recipes use unique option IDs mapped back to this pair. Target selection is from reachable/perceived agents/places, at most3 ranked by relevant trust/need then ID. Work params include site/plot/recipe and output owner; social params target/resource/quantity/coin; culture params claim/item/placement/cohort sizes; civic params session/motion/typed vote. Quantities are positive integer subunits, coin integer pfennig, unknown keys rejected.

Gift defaults1 bread or100 pfennig, transfers only reserved owned goods; help defaults1 bread or2h shared chores. Theft defaults≤100 pfennig or1 bread from accessible target stock, detection p=.5 with a co-located witness else.1; detected theft trust−.1. Harm defaults health−10/severity.8; brawl each health−5/severity.5. Lie defaults severity.3 and a structured false rumor, not arbitrary LLM-authored facts; detected by an already-known contradiction, trust−.1. Apology/confession requires prior conflict/transgression and restores remorse even with severity0, avoiding the trivial-act early-return bug. Forgiveness changes relationships, not another person's resources.

Decision context includes own state, perceived mood/visible needs within20m or same trigger, owned/shared stocks, announced prices/motions, and witnessed/told memory. It excludes other private thoughts/inventory unless revealed by a structured event. Angel/demon hints are fixed typed rumors/suggestions; wording does not become knowledge. Affiliation/item effects alter dynamic risk/need/mood, never mutate stable temperament. No action completion may create an unregistered claim/goal from text.

Source-story actions are also registered: `test_well`1h/well/pendulum+1water, typed spin/result observations; `bathe_river`1h/safe bank/health+1/warmth−5; `stay_silent`1h/available sky-event witness/no optional dialogue; ritual placement params include item ID/surface/left-right spin. `CURIOUS_IDEA`/`BORED_RESTLESS` may include these legal variants; all have EN/PL keys/templates and physical hooks in [21 §21.10](21-hidden-laws-and-hypothesis-engine.md#2110-source-story-physical-hooks-and-claim-mappings).

Need utility widths s=10; θ hunger60, inverted energy25, loneliness65, curiosity60, boredom60, inverted warmth25/health40; conscience is moral restraint, not a relief-seeking urgency. Trait drift defaults: loneliness1.5*(1−.4*sociability)*(1+.3*anxiety) when alone; curiosity1.2*(.5+traitCuriosity) while idle; boredom1.2*(1−.3*boldness) idle. Risk penalty scales `(1−.5*boldness−.5*fearlessness)`. Other trait signals enter the authored affinity/conscience/inertia formulas, not unspecified multipliers.

## 19.6 Validation hooks

- Every `ActionDef` ships with a unit test: preconditions reject illegal states; effects respect conservation ([13](13-testing-and-validation.md)).
- A catalog linter ensures every action has `questionKey` in `en` and a localized chronicle/bubble template in `en` and `pl`.
- The `rules`-only baseline must pass the P0 exit criteria (130 agents survive ≥ 3 sim years with plausible need distributions, no extinction without hazards).

## 19.7 Exact action and resolution payloads

Normative v1 inputs below use shared03 types. Unknown keys reject. Source/output accounts must be personally owned, actor's household, or contract-authorized. SituationBuilder fixes arguments **before** prompting. OptionId hashes canonical actionId+params; distinct targets/recipes never share an ID. Marked blocks are contracts, earlier snippets explanatory.

<!-- contract:actions -->
```ts
type WorkArgs = { placeId: PlaceId; source: AccountRef; output: AccountRef; toolId: ItemId | null; contractId: string | null };
type ForgeKind = 'tool' | 'axe' | 'pick' | 'hammer' | 'bellows' | 'spear' | 'nails';
type TransferValue = { kind: 'resource'; resource: ResourceId; quantitySubunits: number }
  | { kind: 'item'; itemId: ItemId } | { kind: 'coin'; amountPfennig: number };
interface ActionParamsMap {
  eat_bread: { source: AccountRef };
  eat_food: { source: AccountRef };
  eat_at_tavern: { placeId: PlaceId };
  forage: { placeId: PlaceId; output: AccountRef };
  sleep: { placeId: PlaceId };
  warm_up: { placeId: PlaceId; fuel: 'wood' | 'charcoal' | 'existing'; source: AccountRef };
  seek_healing: { healerId: AgentId | null; placeId: PlaceId; herbLotId: string | null };
  rest_idle: Record<string, never>;
  farm_field: WorkArgs & { plotId: PlotId; mode: 'sow' | 'tend' | 'harvest' };
  chop_wood: WorkArgs;
  burn_charcoal: WorkArgs;
  mine_ore: WorkArgs;
  smelt_iron: WorkArgs;
  forge_item: WorkArgs & { recipe: ForgeKind };
  bake_bread: WorkArgs;
  trade_market: { placeId: PlaceId; order: MarketOrderInput };
  tend_stall: { placeId: PlaceId; source: AccountRef };
  serve_tavern: { placeId: PlaceId; contractId: string | null };
  keep_watch: { routeId: string; contractId: string | null };
  preach_service: { placeId: PlaceId };
  repair_house: { houseId: HouseId; mode: 'repair' | 'repaint' | 'extend'; source: AccountRef;
    paint: 'timber' | 'ochre' | 'lime' | 'red' | null; contractorId: AgentId | null };
  repair_tool: { itemId: ItemId; placeId: PlaceId; source: AccountRef; smithId: AgentId };
  pick_herb: { placeId: PlaceId; output: AccountRef };
  hunt_game: WorkArgs;
  chat: { targetId: AgentId };
  gossip: { targetId: AgentId; hypothesisId: HypothesisId | null; eventId: EventId | null };
  visit_tavern: { placeId: PlaceId };
  attend_church: { placeId: PlaceId };
  seek_advice: { targetId: AgentId; hypothesisId: HypothesisId | null };
  comfort: { targetId: AgentId };
  argue: { targetId: AgentId; grievanceId: EventId };
  court: { targetId: AgentId };
  propose_marriage: { targetId: AgentId; proposedHouseId: HouseId | null };
  gift: { targetId: AgentId; source: AccountRef; value: TransferValue };
  help_neighbor: { targetId: AgentId; mode: 'food' | 'chores'; source: AccountRef; quantitySubunits: number };
  steal: { targetId: AgentId; source: AccountRef; value: TransferValue };
  lie: { targetId: AgentId; hypothesisId: HypothesisId | null; eventId: EventId | null };
  confront: { targetId: AgentId; grievanceId: EventId };
  report_to_council: { targetId: AgentId; grievanceId: EventId };
  forgive: { targetId: AgentId; grievanceId: EventId };
  apologize: { targetId: AgentId; grievanceId: EventId };
  harm: { targetId: AgentId; grievanceId: EventId | null };
  confess: { priestId: AgentId; transgressionId: EventId };
  observe_closely: { placeId: PlaceId };
  run_test: TrialInput;
  tell_hypothesis: { targetId: AgentId; hypothesisId: HypothesisId };
  worship_altar: { placeId: PlaceId };
  wish_at_altar: { placeId: PlaceId; kind: 'rain' | 'healing' | 'reunion' | 'prosperity' | 'malice'; targetId: AgentId | null };
  explore_edge: { placeId: PlaceId };
  consult_chronicle: { ancestorId: AgentId };
  attend_council: { sessionId: string; placeId: PlaceId };
  pay_tax: { liabilityId: string; amountPfennig: number };
  refuse_tax: { liabilityId: string };
  join_hunt: { huntId: string; spearId: ItemId };
  join_festival: { festivalId: string };
  raise_child: { childId: AgentId };
  do_chores: { houseId: HouseId };
  wander: { destination: Point2 };
  search: { placeId: PlaceId; targetId: AgentId | null; eventId: EventId };
  hide_home: { placeId: PlaceId };
  flee_home: { placeId: PlaceId };
  warn_neighbors: { targetId: AgentId; hazardId: string };
  protect_stock: { source: AccountRef; destination: AccountRef; resource: ResourceId; quantitySubunits: number };
  place_ritual: { placement: Omit<RitualPlacement, 'id' | 'placedFrame' | 'removedFrame'> };
  acquire_ritual: { kind: 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | ItemKind; placeId: PlaceId; quantity: number };
  test_well: { placeId: PlaceId; pendulumId: ItemId; trialId: string | null };
  bathe_river: { placeId: PlaceId };
  stay_silent: { skyEventFrame: FrameNo };
  persuade: { targetId: AgentId; suggestion: 'gift_food' | 'comfort' | 'steal' | 'refuse_tax' };
  care_patient: { requestId: string; patientId: AgentId; placeId: PlaceId };
  record_business: { placeId: PlaceId };
}
type ActionId = keyof ActionParamsMap;
type ActionParams = ActionParamsMap[ActionId];
type ActionChoice = { [K in ActionId]: { actionId: K; params: ActionParamsMap[K] } }[ActionId];
interface ActionState {
  jobId: string; choice: ActionChoice; phase: 'traveling' | 'performing' | 'paused';
  chosenFrame: FrameNo; performingFromFrame: FrameNo | null; endFrame: FrameNo | null;
  durationFrames: number; destination: Point2 | null; reservationIds: string[];
  performedFrames: number; completedEffectIds: string[];
}
type Resolution =
  | { kind: 'rumor'; evidenceId: EventId; response: 'accept' | 'question' | 'spread' | 'ignore' }
  | { kind: 'vote'; sessionId: string; motionId: string; vote: 'for' | 'against' | 'abstain' }
  | { kind: 'job'; contractId: string; response: 'accept' | 'decline' }
  | { kind: 'household'; proposalId: string; response: 'consent' | 'refuse' }
  | { kind: 'conception'; partnerId: AgentId; response: 'consent' | 'refuse' }
  | { kind: 'tax'; liabilityId: string; response: 'hide_coin' | 'ask_exemption'; amountPfennig: number }
  | { kind: 'gift_request'; targetId: AgentId; response: 'ask' | 'walk_away' }
  | { kind: 'notice'; evidenceId: EventId; response: 'ignore' | 'avoid' }
  | { kind: 'care'; requestId: string; response: 'accept' | 'decline' };
```

Vote/accept/question/spread/ignore/consent/work/brawl/walk_away/avoid/warn_council/ask_for_it are resolutions/aliases, **not extra ActionIds**. Brawl maps to harm with mutual health−5 instead of unilateral−10. Notice ignore/avoid may schedule a normal wander/flee choice. A lie selects an already known hypothesis/event and an authored misleading assertion; never a new LLM-created predicate. Wish kind is in the action payload, not an extra untyped resolution.

## 19.8 Catalog completion rules

JSON ActionDef entries contain actionId/category/tags/destination/duration/input-schema key/precondition-handler/effect-handler; handler names must be registered. Input/output resources use integer subunits; need effects are explicit numbers. Every canonical action must have en/pl option/event/template keys, handler and reachable situation, and the linter checks the reverse direction too. No serialized functions/implicit effects.

Default tags: rest/wander/sleep solitary; chat/tell/gossip gossip; gift/help/comfort/care prosocial; steal/lie/harm transgression; church/altar faith; forest/hunt/hazard response risky. Risk values: forest/mining .4, game/hunt .7, harm .5, active-hazard travel1, others0. Severity: steal .6, lie .3, harm .8, brawl .5, malice wish .8, others0. Other trait/need effects are only those explicitly specified in04/19; no hidden implementation bonuses.

Inclusive integer duration draw only for ranges. Required tool below.2 **at start** doubles duration, preserving exact outputs; later threshold crossing does not rewrite an already fixed endFrame. A break cancels with consumed hourly costs retained. Crop yield scales/rounds once; never half a durable tool. Basic service availability: church06/18 for2h; tavern12–24; market08–18. Safe rest/care remain legal during emergencies. Health<60 permits care without infection.

Fixed missing effects: observe_closely encoding×1.5 capped1 for next eligible observation; watch wolf risk×.5 within20m of route during that hour; completed funded hunt risk×.5 for30 days (combined floor.25), success p=.8, volunteer injury p=.1/health−10. Game yields0..3 wildFood from reserve20/day/cap200/initial100. Accepted court affection+.05 both directions; rejection−.02 actor→target. Argue trust−.05 both, brawl chance.1*mean temper; forgive trust+.03; comfort calm/loneliness−6; raise_child loneliness−6/familiarity+.02, no trait mutation. Generic item charms have no effect except their registered laws/placements. No automatic divorce/new profession/tool kind from prose.

Persuade duration1/social/conversation/mood-only, allowed only angel/demon with matching suggestion and once/day limit(06.9). Visitor whitelist masks every material action; villagers cannot select persuade. One PHRASE_SUGGESTION situation uses typed suggestion, never generated text. v1 action interrupts default cancelReleaseUnused; pauseResume is a future contract policy, **not enabled** in the v1 catalog. Scheduler-wide pause stops time without needing a second suspended-action store.

Care_patient duration2/prosocial/work: only a consenting healer and accepted CareRequest; requester and provider share one2h job after co-location. Only provider completion applies care/herb/fee, requester completion emits finish without a second heal. Record_business duration2/civic/work at hall, processes only recorded business and pays first completed clerk shift/day20pfennig from reserved treasury; no invented agenda/tax/debt. Preach first completed priest shift/day likewise20pfennig, subsequent sermons no salary. Both lack funds→no paid contract, not minting. CARE_REQUEST situation gives accept/decline immediate reply; otherwise healthy healer work is pick_herb/advice/chores, not illegal self-healing. Every role's exact primary action map is20.16.
