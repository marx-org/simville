# 06 — World Systems

## 6.1 Production chain

Source post chain: **charcoal → ore → smelting → tools/nails/spears**, with tool wear and nails needed for house renovation.

```mermaid
flowchart LR
  Wood[wood] -->|"charcoal kiln"| Charcoal[charcoal]
  Charcoal -->|"smelter (+ ore)"| Iron[iron]
  Ore[ore] -->|"smelter (+ charcoal)"| Iron
  Iron -->|"forge (+ charcoal)"| Tools[tools]
  Iron -->|"forge"| Nails[nails]
  Iron -->|"forge (+ wood)"| Spears[spears]
  Nails -->|"renovate (+ wood, coin)"| House[house upgrade]
  Spears -->|"wolf hunt"| Hunt[council defense]
  Grain[grain] -->|"bakery (+ wood)"| Bread[bread]
```

### Recipes (v1)

| Recipe | Inputs | Output | Tool wear | Worker skill |
| --- | --- | --- | --- | --- |
| `burn_charcoal` | 2 wood | 1 charcoal | kind-specific hourly wear ([20 §20.6](20-economy-and-labor.md#206-consumption-sinks)) | low |
| `mine_ore` | 1 ore from finite mine reserve | 1 ore transferred to worker/owner | hourly pick wear | medium |
| `smelt_iron` | 2 ore + 2 charcoal | 1 iron | hourly bellows wear | medium |
| `forge_tool` | 1 iron + 1 charcoal | 1 tool | — | high |
| `forge_nails` | 0.5 iron | 4 nails | hourly hammer wear | medium |
| `forge_spear` | 1 iron + 1 wood | 1 spear | hourly hammer wear | medium |
| `bake_bread` | 4 grain + 1 wood | 8 bread | — | low |
| `pick_herb` | 1 herb from meadow reserve | 1 feverHerb lot with harvest/rain provenance | — | low |

**Tool wear**: individual items lose durability by **performing-hour** rates per kind ([20](20-economy-and-labor.md)). Below .2, output is multiplied by .5 and failure risk rises; at 0 no work is legal. Every tool kind has a forge recipe and repair path. Breakage never gives free replacement materials.

**Prices, farming, labor, taxes and trade** are specified in [20-economy-and-labor.md](20-economy-and-labor.md): prices follow days-of-cover pressure with smoothing, so supply shocks (flood ruins grain, wolf hunt consumes spears) ripple into council tax debates and tavern gossip. Farming (48 plots, sowing/tending/harvest windows) supplies `grain`; ration size and annual food balance are defined there.

Transport/land/development implementation: `backend/src/sim/transport.ts`, `backend/src/sim/land.ts`, `backend/src/sim/development.ts`; trace tests: `backend/test/economy-core.test.ts`.

## 6.2 Houses and visual state

Each family occupies one house with persistent, visible modifications:

<!-- contract:house -->
```ts
interface House {
  id: HouseId;
  level: 1 | 2 | 3;             // extension count
  paint: 'timber' | 'ochre' | 'lime' | 'red';
  weddingDecorUntilTick: number | null;
  deathRibbonUntilTick: number | null;
  decay: number;                // 0..1, rises when uncared for
  nailsInstalled: number;
  heatedUntilFrame: number | null;
  festivalGarlandUntilTick: number | null;
  history: { frame: FrameNo; kind: 'repair' | 'repaint' | 'extend' | 'wedding' | 'death'; agentIds: AgentId[] }[];
}
```

Stored House omits owner/position/capacity/tier/ashRing: derive owner from Family.houseId, position from Place, capacity=4+2*(level−1), tier from household coin thresholds, ashRing from active ritual placement. HouseView in09 adds those fields; no independent mutable copies. History is last100 core facts, full older history remains in DB archives.

| Event | Visual change | Rule trigger |
| --- | --- | --- |
| Repaint | `paint` changes | Owner spends coin + 2 nails every few years |
| Extension | `level + 1` | Family size grows, nails + wood + coin available |
| Wedding | Bunting/flowers for `HOUSE_WEDDING_DECOR_DAYS` (7) | `Marriage` event |
| Death | Black ribbon for `HOUSE_DEATH_RIBBON_DAYS` (30) | `AgentDied` in household |
| Neglect | Roof sag, cracked plaster, overgrown yard | `decay` > 0.4 when no adult maintains it |
| Flood | Waterline stain, damaged roof | Flood hazard severity |

Frontend renders these as mesh/material swaps and prop attachments; no per-house procedural rebuild required.

Repair variants: basic repair consumes2 nails+2 wood, decay−.15; repaint consumes2 nails+1 wood and200 pfennig paid to a consenting contractor; extension consumes20 nails+40 wood and1000 pfennig paid to contractor, level+1 up to3/capacity+2. Reserve goods/payment/site first; insufficient capacity for a merge rejects marriage, not evicts residents. Wealth tier1..4 uses household wealth thresholds0/1000/5000/20000 pfennig and affects facade only. Historical reference tier4/capacity4 is therefore possible. An extension geometry change must pass path/site-busy validation.

## 6.3 Life cycle and inheritance

```mermaid
flowchart LR
  Birth["Birth (temperament = mean(parents) + mutation)"] --> Childhood["Childhood (high malleability)"]
  Childhood --> Adulthood["Adulthood (profession, house, goals)"]
  Adulthood --> Marriage["Marriage (household merge, decor)"]
  Marriage --> Parenthood["Children"]
  Adulthood --> Aging["Aging (effective inertia rises, malleability falls; traits stay stable)"]
  Aging --> Death["Death (chronicle, ribbon, knowledge loss)"]
  Death --> Newcomers["Newcomers arrive to replenish gene pool"]
```

- **Inheritance**: mean parental traits plus seeded bounded mutation ±.08. Clamp ordinary traits to [0,1], **authorityRespect to [−1,1]**. Inherit aptitude separately; no belief inheritance.
- **Marriage**: age≥18, both unmarried/alive, mutual affection≥.5, no parent/child/sibling or shared-grandparent pairing, house capacity. Both receive immediate consent resolutions; reserve occupancy, then merge household stores and reciprocal spouse links atomically. No forced marriage from prose.

Marriage relocation/consent/ownership is fully specified in §6.8. Partners cannot seize parental/flatmate stores. Adults consent independently; children follow consenting guardians. Monetary debts settle before inheritance under [20 §20.13](20-economy-and-labor.md#2013-estate-settlement).
- **Birth defaults**: one conception opportunity per consenting couple per season; mother age 18–45, both health≥60/hunger<80, capacity for child. Both consent; baseline p=.25; pregnancy 270 days, no concurrent pregnancy. Persist parents and due tick. Mother death aborts pregnancy; father death does not. Newborn starts age 0, hunger 0, energy/health 100, inherited traits/aptitudes, no profession/knowledge. Apprenticeship at 14, adulthood at 18.

Conception additionally reserves a future population slot: living+pending pregnancies must remain≤TARGET_POPULATION+10 (default150). Existing pregnancies are never deleted to enforce a target; new attempts wait until slots free. Trials obey the same consent/housing/population checks. This bounds growth for the10-year population target rather than assuming .25/season fertility magically balances mortality.
- **Aging/death**: age derives birth tick; birthday display. Birth lifespan uniform65–90, persisted. Genesis survivors draw from max(65,age+1)..90, never a lifespan already past. Initial workers18–64, elders65–80, children0–17. Illness/hunger drain health, no resampling. Death once cancels actions/reservations/trials, frees occupancy, marks grief, transfers wealth to spouse/children/treasury with integer remainder by ID. Pooled stores stay; parentage survives grief.

Trial interruption follows the selected partial-verdict rule in [21 §21.11](21-hidden-laws-and-hypothesis-engine.md#2111-trial-state-machine-and-partial-verdicts), not automatic failure. Estate settlement precedes residual inheritance; unresolved claims never impose negative balances on heirs.
- **Newcomers**: assess every **45 days**; p=.25 below target 140, p=.75 below MIN_ADULTS, otherwise 0. At most 2 ordinary arrivals, limited by housing. Scripted strangers may be unhoused but count toward food/population:
  - **New priest** (after a configured tick or when faith index crosses a threshold).
  - **Special strangers** (one-off arrivals that stir things up):

| Stranger | Behavior |
| --- | --- |
| Chaos-maker | Sponsors contradictory hypotheses, provokes council disputes, spreads rumors |
| Philosopher | Asks existential questions, challenges church doctrine, forms meta-hypotheses |
| Mathematician | Introduces counting/ledger methods, audits market prices, tests claims rigorously |
| Esoteric | Amplifies forest-edge sightings, accelerates altar cult |
| Angel | Charitable speech + deterministic mood push only; no direct Light/health/resource change |
| Demon | Tempting speech + deterministic mood push only; no direct Shadow/health/resource change |

Juggler/reckoner/philosopher/astrologer/preacher are ordinary villagers. **Angel/demon are supernatural visitors** as selected by the operator: move, speak and push moods only, no survival/economy/lifecycle/material actions. They are not ordinary hungry traders or healers.

## 6.4 Village council

- **Agenda**: generated from unresolved pressures (wolf sightings, grain shortage, tax shortfall, altar petition, stranger complaint).
- **Session**: every 7 sim days (or on `GodMode: call_council`).
- **Voting: all living adults age≥18, one equal vote each.** Priest one vote, no weighted seats. Civic resolutions share cohort budget. Quorum ceil(.5*eligibleAdults); pass for>against with quorum. Submitted abstentions count; missing/nonparticipating ballots do not, even if stored as abstain. Session2h/max3 motions; hall or announced proxy ballot still belongs to one adult. Participation p=`clamp(.5+.3*sociability−.3*urgentNeed,0,1)` once/session. Phase9 opens/announces; next frame phase4 collects; closing phase9 tallies. No extra unbounded model pass.
- **Outcomes**: wolf hunt authorization (allocates spears + volunteers), tax rate (coin from households, affects Light/Shadow and resentment), altar construction, renovation levy, quarantine, banishment votes, grain purchases, motion to bar strangers, honorary titles.
- **Recurring agenda from OP's stories**: banishment motion re-tabled roughly every 45 sim days for years (76 votes, never passing; margin widening from 11:24 to 10:51); grain purchase debates citing exact ration math (20,483 rations, 43 days remaining, short 3,151); motions to make the miller's donkey an honorary council member.
- **Village court**: witnessed grievance may produce a 5-Taler fine after an assembly motion; priest advises, not unilaterally confiscates. Fine caps at available coin; unpaid remainder is liability. Banishment marks departed, not dead, and moves personal property to an external account.
- **Currency**: Taler; merchant scales can be tampered with (one Lot heavy), causing gossip and reputation loss.
- **Dissent metric**: share of votes against the majority — a direct check that villagers form independent opinions.

Council/hazard/guild/money implementation: `backend/src/sim/civic.ts`, `backend/src/sim/hazards.ts`, `backend/src/sim/guilds.ts`, `backend/src/sim/money.ts`; trace tests: `backend/test/society-core.test.ts`.

## 6.5 God-mode interventions

All interventions are commands with `commandId`, `tick`, `operatorId`, and optional target; they are logged and replayable and applied at a tick boundary. The **28 reference actions** below (7 + 10 + 4 + 4 + 3) match the observed God-mode panel in the video (the earlier "24" count was wrong) ([16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md)).

| Panel section | Command (UI label) | Ripple |
| --- | --- | --- |
| Nature & Village | `crop_failure` (`Misserate`) | Reduced harvest, grain price spike, council debate |
| Nature & Village | `bad_weather` (`Unwetter`) | Travel risk, heating need, herb/rain flags |
| Nature & Village | `plague` (`Seuche`) | Sickness spread; fever-herb demand |
| Nature & Village | `fine` (`Geldbuße`) | Coin transfer, resentment |
| Nature & Village | `spawn_stranger` (`Fremder`) | Newcomer agent, gossip wave |
| Nature & Village | `festival` (`Fest`) | Treasury-funded feast, garlands on ~25 houses, parade, races, chronicle |
| Nature & Village | `new_pastor` (`Neuer Pfarrer`) | Replaces/adds priest, doctrinal conflict |
| Fate | `fire` (`Brand`) | House/workshop damage, repairs need nails/wood |
| Fate | `wolves` (`Wölfe`) | Travel injuries, council wolf-hunt vote |
| Fate | `merchant_caravan` (`Händlerzug`) | Traders, goods, scale-tampering risk |
| Fate | `itinerant_preacher` (`Wanderprediger`) | Competing faith advice |
| Fate | `theft` (`Diebstahl`) | Coin loss, suspicion, conscience test |
| Fate | `flood` (`Hochwasser`) | House damage, grain spoil, displacement |
| Fate | `lost_child` (`Kind verloren`) | Bereavement/anxiety wave, search action |
| Fate | `tax_collector` (`Steuererheber`) | Coin levy, resentment, dissent |
| Fate | `inheritance` (`Erbschaft`) | Wealth transfer, family dispute |
| Fate | `call_council` (`Dorfrat`) | Immediate council session |
| Special Figures | `spawn_juggler` (`Gaukler`) | Veit Haberkorn-class chaos-maker |
| Special Figures | `spawn_reckoner` (`Rechenmeister`) | Mathematician who tests superstitions |
| Special Figures | `spawn_philosopher` (`Philosoph`) | Anti-authority debate |
| Special Figures | `spawn_astrologer` (`Sterndeuterin`) | Mystic/seer rival to reckoner |
| Angel & Demon | `send_angel` / `angel_act` (`Rafael senden` / `Rafael wirkt`) | Arrival / mood push & charitable whisper |
| Angel & Demon | `send_demon` / `demon_whisper` (`Bartmäus senden` / `Bartmäus flüstert`) | Arrival / mood push & temptation whisper |
| Knowledge / Being | `awaken_being`, `strengthen_being`, `weaken_being` (`Wesen erwecken / stärken / schwächen`) | Directly sets higher-being phase and power |


**Scheduler controls are not God actions.** Pause/resume and speed (1×/10×/60×/600×) are `POST /sim/pause` and `POST /sim/speed` ([09](09-api-contract.md)); they are still logged in `command_log`.

### Operator extensions (v1.1, not seen in the reference video)

These cover operator tasks that other docs referenced (FR-D4, runbook) but the video catalog lacks. They use the same command pipeline and are counted separately from the 28 reference actions.

| Command | Effect |
| --- | --- |
| `set_season` | Forward calendar offset, never rewind; intervened but replayable. Stop seasonal crop recruitment/judge remaining results as partial; settle crop state once. Age/action/pregnancy use elapsed ticks |
| `grain_relief` | External grain delivery (ledger `external`) to relieve famine |
| `place_altar` | Builds the altar (treasury cost waived), starts the faith arc |
| `bless` / `curse` | Targeted mood/Light/Shadow nudge on one agent (no resource change) |
| `levy_tax` | Immediate tax decree without a council vote |

### Festivals (observed in video)

Assembly or operator authorizes a feast: reserve up to 159 Taler and one bread per attendee, purchasing missing bread from actual stock/imports. No funds/stock → reject, not free meals. Festival lasts 6h, garlands 1 day on up to 25 houses, parade 1h on a valid route. Up to 5 consenting runners race; seeded skill/energy score selects winner, ties by ID. Shoulder-carrying is cosmetic. Meal consumes reserved bread; cancellation releases unused reservations.

## 6.6 Emergence guards

Emergent behavior is desired, but the world must not die from bad luck. Soft guards (never forced outcomes):
- Minimum viable adult floor70; genesis has112 adults (94 workers+18 elders). Increase migration probability below floor, never create mandatory survivors.
- Famine valve: if accessible edible food=0 for5 days, winter forage reserve regenerates10 wildFood/day (logged production), still far below village demand. Normal forage reserve30/day spring–autumn,2/day winter; meadow herbs10/day spring–autumn,0 winter, capped100. These finite reserves are persisted, not free inventory flags.
- Conversation diversity: cap repeated identical topic pairs for the same agent to avoid small-talk loops.
- Fallback alarm: configured **model** primary with unexpected timeout/schema failures>60% for2 sim hours at≤10×. Intentional rules/templates and budget-admission skips/civic bursts are reported separately, not model-outage alarms. At≥60× only model health failures alert; quality fallback remains visible.

## 6.7 Civic completion rules

Typed motions: hunt (≤10 volunteers, one spear each, reserved wages), tax (head/income rate and exemptions), altar (site/materials/funds), quarantine (zone, 7 days), banishment (target/witnessed grievance), grain purchase (quantity/limit-price/contract), festival (budget/attendee cap), stranger restriction (7 days), honorary title (presentation badge only). Funding/material checks apply even after a yes vote. Rank agenda by survival pressure, creation tick, ID; failed banishment may reappear after 45 days. Courtship, job offers, votes and wish selection are immediate resolutions with stable IDs, not extra unbounded cognition loops.

## 6.8 Household transaction protocol

`propose_marriage` fixes partner IDs and a relocation proposal; each partner must consent and remain alive/unmarried. Every affected **other adult** consents to their own move and any transfer of their household's property; children follow an explicitly recorded living guardian, never an extra model marriage vote. Guardianship starts with living parents; if none, nearest living adult kin by lineage distance/ID, else an assembly-appointed adult with housing, else no move/conception is legal. An unguarded child is not silently deleted or given another's stores.

Proposal destination priority: existing partner-only household with sufficient capacity, else lowest-ID vacant habitable home, else extension of an owned home funded before marriage. Habitable means decay<.8 and no active fire/displacement closure. Check capacity for existing residents, consenting movers and reserved pregnancies. A refusing flatmate/parent stays with their family/store account. Couple may choose a separate home; absent housing/funds/guardian agreement, reject with no partial family/stock transfer. A pending proposal expires after24 frames or on partner death/withdrawal.

At phase10 apply one atomic transaction: reserve home slots; form/merge family membership; change partner spouse links both directions; move only consented dependents; update guardian/home/work destinations; transfer **personal carried property and explicitly agreed dowry lots**, never an implicit fraction of parental stores. Transfer an entire old household store only if all its adult owners/members move and authorize it; otherwise it stays. Empty families retain historical IDs and house history; unused homes become vacant. IDs/lineage do not change when surnames or membership change. Wedding decor starts only after success.

**Defaults:** no automatic divorce in v1; death/bereavement/remarriage are supported. A future divorce action is not an unregistered runtime branch. Newborn joins mother's current household, reserves the pregnancy's slot and inherits biological parents' traits—not the guardian's. Parent death cancels only mother's pregnancy; father traits/IDs remain in lineage. If housing becomes invalid before birth, keep the newborn and mark family displaced at the preselected safe shelter; a birth already scheduled is never discarded to fit a target.

**Fixtures:** a couple with two nonmoving parents transfers no parental store; a refused merge plus vacant home creates a2-person family, parents retain ownership; no vacant/funded home leaves both original families unchanged; two partners dying together inherit neither from the other, residual estates go to living children/treasury. All use exact lot/coin ledger transfers and are replayable.

<!-- contract:civic -->
```ts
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
```

One pending proposal/partner; strict motion payloads. Hunt≤10/wage100 default; quarantine/restriction168 default/max720 frames; grain whole units1..10000/positive price; titleKey from catalog. Freeze eligible adults at opening, dead before vote submits no ballot; births do not expand that session denominator. Conception uses female mother/male father tokens in v1; marriage permits any eligible consenting adults. No locale/sex-derived moral weights.

**Time precision:** bornTick/conceivedTick/dueTick/naturalDeathTick are **elapsed hours**, not destination frame IDs. During frameT, elapsed hour=T−1. A phase10 newborn has bornTick=T−1; conception records that same elapsed hour, dueTick=conceivedTick+6480. Due check compares elapsed hour; event envelope still stamps destination frameT. This avoids negative newborn ages during live movement. Initial negative bornTick and all age/deadlines ignore calendar offsets.

## 6.9 Supernatural visitor and newcomer packs

At most one live angel and one demon. Spawn at a safe gate, name Rafael/Bartmäus, kind explicit, profession angel/demon, age null/naturalDeathTick null, family/parents/guardians none, cash/hidden cash/inventory0. They do not eat, need warmth, get sick, die naturally, vote, trade, work, marry, conceive, run material tests or grant wishes. Core hunger0/energy100/health100/warmth100 are inert placeholders; UI marks body/age needs not applicable, not a literal immortal villager. Social/curiosity/boredom/conscience remain usable. Depart after168 frames (7 days), emit AgentDeparted—not death/estate—then normal archive policy. Physical paths still obey static clearance; “supernatural” does not authorize wall tunneling.

Departure sets presence=departed/alive=true, cancels jobs/reservations and exports carried value once, no estate/bereavement. Retain recent departed records30 days without processing them. Banishment same presence transition; abandoned stores go to village only when no resident family member remains, otherwise stay with family/guardian. No automatic re-entry/resurrection route in v1.

Allowed actions: wander/chat/gossip/tell_hypothesis/observe_closely/explore_edge/rest_idle/**persuade**. Persuade target must be living villager within20m or reachable; angel suggestions gift_food/comfort set joy/calm, demon steal/refuse_tax set anger/suspicion. At most1 persuasion per visitor/day. Suggestions/any secret hint are fixed structured context, not parsed generated prose. Human chooses whether to act; no direct Light/Shadow/resource/health change. Visitors can hold only witnessed/told/introduced claims, never hidden-law knowledge. Village population/adult count/food demand/quorum use kind=villager; separate visitor count is exposed. Knowledge holders can include a visitor while present, so extinction still means no living knower, not a permanent ghost archive.

Ordinary migrant: age18..64, seeded unused name/gender/traits, household with free slot or safe shelter, role initially dependent until board offer, cash100pfennig/2bread/generic tool logged **external**. At most2 per45-day assessment; special scripted figures bypass ordinary arrival probability, not housing/ID/stock rules. Juggler curiosity.95/sociability.96/anxiety.05/authority−.74; reckoner curiosity.98/sociability.15/fearlessness.95/stubbornness.8; philosopher curiosity.9/authority−.6; astrologer piety.9/stubbornness.8. Other traits.5, role skills.2. Initial goal investigate for first three, worship for astrologer; claim pack uses only mapped traditions, confidence.65, no authored truth. Angel empathy/piety.95/temper.05, demon empathy/piety.05/temper.8, other traits.5. Stories/fixture names can override defaults before checkpoint, never runtime missing fields.
