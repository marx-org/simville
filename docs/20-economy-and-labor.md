# 20 — Economy, Food, and Labor

[06](06-world-systems.md) defines the production chain. This document defines everything around it that creates scarcity and consequence: **food balance, farming, labor assignment, markets and prices, money, taxes, spoilage, and trade with the outside**. All numbers are **initial calibration values**; P2 headless runs ([14](14-roadmap-and-open-questions.md)) must tune them against the targets in §20.9.

## 20.1 Units

| Item | Definition |
| --- | --- |
| Ration | One meal. `eat_*` reduces hunger by 16. Hunger drifts +2/tick, so an adult needs ≈ 3 rations/day. 140 villagers ⇒ ≈ 420 rations/day. (Source post: "20,483 rations for 43 days" ≈ 476/day.) |
| `bread` | 1 bread = 1 ration |
| `grain` | Raw staple. `bake_bread`: **4 grain + 1 wood → 8 bread** (communal oven batch; same recipe in [06](06-world-systems.md)) |
| Currency | Stored as **integer pfennig**; **1 Taler = 100 pfennig**. UI converts pfennig to Taler before formatting (2,837,300 pfennig → 28,373 Taler). Prices, taxes and wages use explicit integer rounding; never show raw pfennig labelled Taler |
| Stock | Village-level and place-level stock (`houses`/`places`), agent `inventory` counts, and `items` (individually tracked durable tools) |

Annual conservative food demand: 420 rations/day × 360 = 151,200 rations. Children have half adult hunger drift and eat one **whole** bread when hungry; the long-run average is half adult consumption, not fractional meals. Demand is recomputed from the actual age distribution and work/season modifiers. ≈67,000 grain-equivalents/year is illustrative, not the denominator of every run.

**Selected supply model:** villagers trade; the gap in local baking is met by **imported ready-to-eat bread**, not silently increased oven yields. Four bakers working 12 hours/day with the 2-hour/8-bread recipe can make at most **192 rations/day**, before skipped work or missing inputs. The other ≈228/day, plus spoilage and reserve replenishment, must be imported. Domestic grain alone does not satisfy edible-food demand.

## 20.2 Farming (new)

Farming is a first-class system; the invented-law hypotheses about sowing (e.g. "seeds sown under the sign of the Ram do not rot") need real sowing, growth and rot events to observe.

<!-- contract:plot -->
```ts
interface FieldPlot {
  id: PlotId; placeId: PlaceId; ownerFamilyId: FamilyId | null;  // null = village common
  crop: 'grain' | 'fallow';                 //flax future scope
  phase: 'fallow' | 'sown' | 'growing' | 'ripe' | 'harvested' | 'rotted';
  sownTick: number | null;
  sign: 'ram' | 'bull' | 'twins' | 'crab' | 'lion' | 'maid' | 'scales' | 'scorpion' | null;
  moisture: number;                          // 0..1 from weather history
  health: number;                            // 0..1, hit by pests/floods/rot rolls
  tended: number;                            // 0..1, farmer effort accumulated
}
```

| Season | Allowed work | Notes |
| --- | --- | --- |
| Spring (1–90) | `farm_field` sowing, ploughing | Sowing window days 20–70; seed cost = 10% of expected yield per plot |
| Summer (91–180) | tending (weeding, scaring crows) | Each tending action raises `tended`; neglected plots lose yield |
| Autumn (181–270) | harvest | Harvest window days 200–260; `ripe` plots left > 20 days lose 2%/day |
| Winter (271–360) | none | Food comes from storage; `forage` suppressed |

- **48 plots**, `PLOT_BASE_YIELD = 1,800`: 86,400 gross and 77,760 after reserving 8,640 seed. This is ≈103% of the all-adult **grain-equivalent** demand, but ≈116% of the illustrative child-adjusted demand, before spoilage/weather. It is not a claim of self-sufficiency in bread. Imported bread may be purchased or exchanged for exported grain/wood under §20.7.
- Yield multiplier=`(0.5+0.5*tended)*moistureFactor*health*(0.5+farmerSkill)*goodHarvestFactor*cropFailureFactor`. Tending+.05/action capped1, moistureFactor=clamp(1−abs(moisture−.6),.6,1.15). Sow180 grain/plot; sprouting/rot from21.11, growing→ripe day200. Harvest once, round output down to eighth-units, mark harvested. GoodHarvestFactor1.1/.9 from its single outcome roll, crop failure.35 else1; no second undefined lawEffects/rotLoss. Year rollover harvested/rotted resetfallow.
- Rot/sprout and good-harvest laws act through their registered outcome probabilities, not another yield multiplier. Ram has no controlled effect; its “don't rot” believers need real comparisons.
- Storage: village granary + household stores. Carry-over is essential: scarcity is created by **timing** (winter), not only total yield.

Implementation: `backend/src/sim/economy.ts` (production recipes + field sow/tend/harvest); trace tests: `backend/test/economy-core.test.ts`.

## 20.3 Labor

### Roles and slots

| Role | Slots (v1 start) | Place | Primary actions |
| --- | --- | --- | --- |
| Farmer | ≈ 55 | plots | `farm_field`, `pick_herb` |
| Woodcutter / charcoal burner | 8 | forest, kiln | `chop_wood`, `burn_charcoal` |
| Miner | 6 | mine | `mine_ore` |
| Smelter / smith | 7 | smelter, forge | `smelt_iron`, `forge_item` |
| Baker / miller | 4 | bakery | `bake_bread` |
| Innkeeper & staff | 3 | tavern | `serve_tavern` |
| Priest | 1 | church | `preach_service` |
| Merchant / stall keeper | 4 | market | `tend_stall`, `trade_market` |
| Watchman | 3 | patrol | `keep_watch` |
| Healer | 2 | home/healer | `seek_healing` (as provider), `pick_herb` |
| Clerk | 1 | council hall | tax, records |
| Dependents | ≈ 45 | — | children, elders (light chores, `help_neighbor`) |

Initial population is **140: 94 working-age role holders, 18 elders, 28 children**. The “≈45 dependents” row means 46 dependents, not an additional population. Adults are 112 by the age≥18 voting rule; elders are adults but need not work. Migration/fertility targets use this same partition.

### Assignment

- `profession` is persistent and drives `dutyTerm` in the rule policy ([19](19-action-catalog-and-rule-policy.md)); it is **not forced** — agents may skip work (low conscientiousness, bored, sick) and suffer the consequences (no output → no income).
- **Labor board** (weekly): post unfilled critical slots; rank willing working-age adults by `skill[role] + 0.3*clamp((1000-coin)/1000,0,1)`, tie-break by ID. `JOB_OFFER` is an immediate accept/decline resolution, one offer per candidate/session. Acceptance releases the former slot and atomically assigns the new one; no duplicate workers. Elders may opt in; retirement age defaults to 65. A profession motivates work but is not a prerequisite for ordinary market buying.
- **Apprenticeship**: at age 14 a child takes a parent's role with p = 0.5 else a board-matched role. Skill starts at `aptitude`.
- **Skill**: `skills[role] ∈ [0,1]`; inherited aptitude is `mean(parents) ± 0.1`; each completed role action adds `0.004 · (1 − skill)`; output multiplier `0.5 + skill`. Skills are part of `Agent` and the `agents` schema.
- **Shifts**: adult6:00–18:00 (autumn harvest +4h), night roles offset; apprentice14–17≤6h/day, no heavy/armed jobs. Apprentices assist an adult slot, not a duplicate filled adult post.

## 20.4 Markets and prices

- Market hours 8:00–18:00 at the market square (stalls) plus the tavern for meals. Households also trade directly (`gift`, `help_neighbor` with debt).
- **Orders**: buying/selling is a **sub-operation** of visiting the market or performing `trade_market`, not a mandatory 3–6-hour wait for every loaf. Post `buy/sell(resource,qty,limitPrice)` with household/agent owner, stable order ID and expiry. Reserve offered goods and buyer coin before admission. Resolve phase 8 at current integer price, in deterministic resource order then a seeded order shuffle. Partial fills are allowed; release remainder on cancellation/close. No borrowing or negative stock. A household food order is eligible when its adult representative is at market; an existing supply contract does not require a new decision for each delivery.

LuckyDay1 orders precede ordinary orders, with the same seeded shuffle inside each group; every priority fact comes from a recorded world opportunity, never prose. Price/payment/conservation unchanged. Business-luck tests observe actual finite-stock fills, not a second coin-generating roll.
- **Price update** each day at 06:00 (smoothed):

```
cover(r)    = stock(r) / dailyConsumption(r)             // days of cover
pressure(r) = ln( targetCoverDays(r) / max(cover(r), 0.5) )
price'(r)   = max(1, roundHalfUp(clamp(basePrice(r) * exp(clamp(EMA(pressure,0.2)*0.6,−0.9,1.4)), 0.4*base, 4*base)))
```

Computed with `detmath`; EMA is persisted per resource and initializes to 0. Cover uses accessible unreserved stocks/lots, not duplicate views; daily consumption is a persisted 30-day moving average with authored startup demand and a positive floor. Grain cover excludes next-season seed reserves. Durable tools have a separate item market by kind/durability; they are not `ResourceId` counts.

| Resource | Base price (pfennig) |
| --- | --- |
| grain | 5 |
| bread | 10 |
| wood | 3 |
| charcoal | 12 |
| ore | 20 |
| iron | 80 |
| nails (each) | 8 |
| tool | 400 |
| spear | 250 |
| feverHerb | 15 |
| wildFood | 6 |
| salt | 5 |
| ash | 2 |
| oakBark | 3 |
| ravenFeather | 5 |
| water | 1 |
| tavern meal | 20 |

- **Tampering**: a merchant with `shadow` high and `conscience` low may use a heavy-scales variant (`scale_bias` +1 Lot). Customers detect it with probability depending on `curiosity` and tests (`HypothesisTest`); detection → gossip → reputation and council item. This models the "re-weighed merchant scales" story without scripting.
- **Wages**: most work is self-employed. Contract workers receive `roundHalfUp(0.9*expectedOutputValue)` at completion, from **reserved** employer/treasury coin. If funds cannot be reserved, the job is not offered. Persist employer, worker, output owner, wage and due tick. Public watch defaults to 20 pfennig per completed shift; hunt pay to 100 per volunteer. No unbacked wages or model-created contracts.

Cover(days): grain60/bread3/wildFood2/wood30/charcoal20/ore20/iron40/nails60/herb10/salt30/ash10/bark10/feather30/water1. Startup daily-consumption floors: food planned rations, grain half, wood272, charcoal6/ore12/iron3/nails1/herb1/other ritual+water1. No undefined price/EMA for a zero-use resource. Durable base prices: tool/axe/pick/hammer400, bellows500, spear250, bell/pendulum100, ring/luckyCoin/amulet/tinCharm50. Item condition pricing20.12; no durable ResourceId stock alias.

## 20.5 Money, taxes, treasury

- **Coin is conserved.** Simulation never mints coin. Sources/sinks are *external*: merchant caravans, God actions (`fine` is an internal transfer; `inheritance` imports from outside; `theft` is internal transfer; `crop_failure` has no coin effect).
- **Tax**: assembly chooses a 10-pfennig head tax per adult every 30 days, or an income tax (default 5%) on **earned trade/wage proceeds**, not gifts/inheritance/internal pooling. Use `floor(taxablePfennig*basisPoints/10000)` with a persisted remainder per taxpayer. Persist liabilities and due dates; refusal does not erase debt. Poor households may receive a voted exemption. Treasury spending reserves funds and buys goods: a 159-Taler festival does not create meals. Altar construction costs 300 Taler + 40 wood + 20 nails.
- **Reference scale**: ≈ 140 agents; total coin ≈ 28,000 Taler (≈ 200 per capita) with a skewed distribution (Gini target 0.35–0.50). Wealthiest ≈ 10× median.
- **Inheritance**: on death, coin and items go to spouse, else children split, else treasury; `Erbschaft` God action injects external coin and triggers a family dispute event.

## 20.6 Consumption sinks

| Sink | Rate | Notes |
| --- | --- | --- |
| Food | ≈ 3 rations/adult/day | `eat_*` |
| Heating | winter ≈ 3 wood/house/day; autumn/spring ≈ 1; summer 0 | `warm_up`; lack raises warmth deficit, sickness risk |
| Baking | 1 wood per 8 bread | `bake_bread` |
| Tool wear | Per **performing work hour**, not calendar age or a universal replacement interval | Defaults/hour: tool .0001, axe .0002, pick .002, hammer .0004, bellows .0005, spear .002 during hunts; each kind has different active-use lifetime. Durability falls by wear, clamps at 0. Broken items cease working and can be repaired/recycled |
| House upkeep | `decay` +0.0008/day unmaintained; repaint needs 2 nails | [06 §6.2](06-world-systems.md#62-houses-and-visual-state) |
| Spoilage | grain 0.05%/day; bread 5%/day; feverHerb 3%/day; flood 40% of exposed stores | Apply once per day, and once per flood event. Whole-unit lots use persisted fractional spoilage carry; floor the accumulated loss. Never spoil the same lot through both household and village views |

## 20.7 Open boundary: caravans

Two distinct outside markets exist:

- **Provisioner (survival supply, daily at 08:00)**: brings up to 450 fresh bread/day, with a finite annual quota of 120,000 rations per default 140-person village; unused daily capacity does not accumulate. Households buy at 16 pfennig/bread, or use a **processing exchange**: export 0.5 grain + 0.125 wood + 1 pfennig fee per bread imported. Exchanges are batched in multiples of 8 so grain/wood remain whole units. This explicitly imports ready-to-eat food and exports its inputs; external cooking is not hidden domestic bakery production. Target orders cover today's deficit plus a 2-day reserve, not the entire annual quota. Failed payment/material supply means no delivery; storms can delay a day. No automatic free food.
- **Merchant caravan (periodic/general trade)**: arrives every 90 days ± a seeded 30-day jitter, trades 2–4 days, finite stock (10,000 grain, 2,000 wood, 200 iron-goods purchase slots) and a 3,000-Taler purse. Sells grain at 1.6× base, wood at 1.3×, buys iron goods at 0.9×, all integer-rounded. Departure removes remaining outside stock/purse from the core and records boundary exports. God `merchant_caravan` creates one such caravan, not infinite supply.

Each trader has a persisted ID, stocks/quota, purse, arrival/departure, contracts and delays. Coin-only bread imports can drain village wealth; the processing exchange and export income are therefore essential calibration paths, **not a guarantee of survival**. Tests include a closed-trade scenario that is expected to expose the domestic baking shortfall. Every boundary transfer is explicit; simulated outside trade is not an outbound network call.

## 20.8 Economy events and ledger

General caravans additionally carry200 salt and10 each silverBell/copperRing/luckyCoin/amulet/tinCharm/pendulum; item IDs/ownership are explicit, all imports ledgered. Ritual prices/physical test hooks in [21](21-hidden-laws-and-hypothesis-engine.md). Stock exhaustion waits for a later trader; no free ritual facts. God caravan overrides use separately validated resource quantities/item-kind counts within these configured caps.

All resource and coin movements emit `ResourceTransferred`/`CoinTransferred` events with `{from, to, resource, qty, reason, external}`. `reason` ∈ `production | consumption | trade | tax | wage | theft | gift | inheritance | spoilage | external`. Conservation tests aggregate by `reason`.

## 20.9 Calibration targets (headless run, 10 sim years, 140 agents)

| Metric | Target |
| --- | --- |
| Annual edible food available / demand, including imports and spoilage | 0.95–1.10; separately report grain yield, domestic bread, imported bread, seed reservations and external fee/net-coin balance |
| Winter-end granary cover (day 360) | ≥ 8 days in average years; < 3 days in bad years (not zero every year) |
| Bad-year starvation deaths | 0–6% of population; > 15% means too harsh |
| Unemployment (willing working-age18–64 villagers without role) |<5%; exclude retired elders/children/visitors, not an impossible16% genesis elder penalty |
| Coin Gini | 0.35–0.50 |
| Grain price band | 0.6–2.5 × base in 90% of days |
| Population change over 10 years | ±15% without God mode |
| Tool replacement | Per-hour wear matches configured rate; lifetime includes stochastic breaks/repairs. Forge/repair demand must be feasible; no false10% lifetime guarantee or universal2.5-year target |

## 20.10 Ownership, household feeding, and bootstrap

- Families own pooled **household stores** at their home place. Personal coin remains individual; the adult representative spends their own/reserved coin or an explicitly authorized family contribution. Personal inventory is for carried goods, not a second copy of the household store. Transfers preserve lot IDs/provenance. A member at home can consume household bread; children/elders receive meals through household feeding at hours 07/13/19 when hungry≥16. Adults can choose meals; urgent rules prioritize food. Unhoused agents use personal inventory/tavern/market and cannot consume arbitrary public stock.
- Harvest goes to the plot's household or the common granary. Common food is released only through a priced sale, voted relief, or logged guard action. Tools have one owner and one location; borrowing transfers location under a timed loan, not ownership. Marriage merges household stores and occupancy atomically; divorce/death rules never duplicate stores.
- Genesis explicitly supplies 140 agents, 60 homes of capacity 4, 48 plots, 94 role assignments, all required tools, 90 days of **grain** input cover plus seed, 2 days bread, 60 days wood, 20 days forge inputs, and 28,000 Taler total coin (20% treasury, 80% agents, seeded skew). Provisioner starts on day 1. These are recorded `initial`, not produced resources. Seasonal carry-over and per-kind starter tools are mandatory to avoid bootstrap deadlock.
- `chop_wood` yields 24 wood per completed action; forests regenerate a finite village-wide 300 wood/day into a persisted reserve capped at 30,000, initially 10,000. Mining consumes a finite ore reserve, initially 10,000; no ore regeneration in v1. Provisioners/caravans may import more only under documented contracts. Any resource exhaustion changes legal options.
- Preserve the 4-grain/8-bread recipe. `forge_item` has explicit variants: tool/axe/pick/hammer = 1 iron+1 charcoal, bellows = 2 wood+1 iron, spear = 1 iron+1 wood, nails = 0.5 iron→4 nails. All variants take 4 hours; durable outputs carry kind/durability, nails are stock. Repair consumes 0.5 iron and 20 pfennig paid to the smith, restores 0.5 durability capped at 1, and takes 1 hour; no undefined “iron scrap” resource. Expended inputs/output ownership are reserved before work.
- Resource quantities use integer eighth-units internally. Ordinary market orders/fills trade **whole resource units** (quantitySubunits divisible by8); recipes may consume fractional eighth-units. Thus integer price×whole filled quantity settles exactly, with **no market rounding accumulator**. Processing exchanges trade multiples of8 bread. Rations, nails, herb doses, feathers and durable items are indivisible. §20.12 owns rounding/reservation/partial-fill rules; implementations must not invent a different policy.

## 20.11 Ledger contract

A production transaction records each input consumed and each output produced **per resource/kind**; conservation is not “iron+tools” in one undimensioned sum. Every lot has exactly one account: agent, household/place, village, trader, reserved escrow, consumed, spoiled, or external boundary. Reservations move value into escrow, never copy it. Per-resource invariant is `initial + produced + imports = available + reserved + consumed + spoiled + exports`; coin has no production and uses the analogous account sum. Death zeros transferred personal balances; dead-agent wealth is never counted twice. Structured ledger entries and state changes commit together.

## 20.12 Exact settlement and reservation algorithm

**Units and rounding.** `Q=8*displayQuantity` is a nonnegative safe integer. Divisible resources are grain/wood/charcoal/ore/iron/salt/ash/oakBark/water; others require Q mod8=0. Market quantities always require Q mod8=0; a half iron can be used in recipes but must combine before sale. For finite nonnegative computed prices/wages, `roundHalfUp(x)=floor(x+.5)`. Exact integer ratios use `roundRatio(n,d)=floor((n+floor(d/2))/d)` for the even denominators8/10/100/10000. Harvest rounds **down to eighth-units** once. No negative balances; integer arithmetic≤2^53−1.

**Order admission.** A buy reserves `limitPricePfennig*(quantitySubunits/8)` from the explicit payer (agent cash, treasury or trader purse). A sell moves identified lots to escrow and locks durable item IDs. Select lots oldest harvest/creation first, then ID; splitting preserves provenance and splits spoilage carry deterministically, remainder to the retained part. No account may reserve the same value twice. A household order requires an adult representative's recorded authorization; household stores are shared, personal coin is not silently pooled. No funds/stock/path/authorization → reject before reservation. Escrow belongs to the original owner; death transfers its return destination to the estate.

**Clearing, phase8.** For each resource/kind in catalog order: apply current integer price; discard incompatible buy limits below price/sell limits above price; order each side by lucky-day priority then dedicated seeded shuffle. Match first buy/sell until either empties; fill the smaller whole-unit quantity, excluding self-trades. Transfer `pricePfennig*(filledQ/8)` from buy escrow to seller and corresponding lots/items from sell escrow to buyer. Both legs and one trade ID are atomic. Decrement remaining quantity; retain unfilled reservation until close/cancellation. Do not charge the limit price. On each fill refund excess buy reserve so held coin equals `limitPrice*remainingWholeQuantity`; releasing that excess is not income. Durable items trade one specific ID at a time; price=`max(1,roundHalfUp(basePrice*qualityFactor*max(durability,.2)))` with good/standard/poor factors1.1/1/.9, and must satisfy both limits.

**Expiry and interruption.** At18:00 cancel ordinary remaining orders **before** matching that hour; release unused escrow once. Trader departures, owner death, changed ownership or explicit cancellation invalidate outstanding orders. A completed trade is never reversed by later interruption. Active work reserves all inputs/tool/site before start; each performed hour charges wear/fuel once; completion consumes remaining inputs and produces once. Failed completion releases unused inputs, not already consumed hourly costs. Reserved perishable food still spoils in escrow; shrink the associated reservation/order and cancel if below its minimum executable quantity. Input shortages never create substitute goods.

**Taxes/wages/spoilage.** Income tax stores integer remainder r in [0,9999]: on taxable receipt x, `n=x*rateBasisPoints+r`, add `floor(n/10000)` to liability, keep n mod10000. Refunds, gifts, inheritance and escrow releases are not taxable receipts. Changing rate preserves r; death settles then discards the fractional remainder, never charges heirs. Wages round once at contract admission and reserve that exact amount; partial work pays only explicitly accrued hourly wages, otherwise unpaid cancellation releases the reserve. Daily spoilage uses integer basis points5/500/300 for grain/bread/herb. For indivisible goods calculate on whole-unit count and remove whole units; other lots calculate on Q. Store the numerator remainder mod10000 per lot. Flood loss uses4000 basis points once/event, without changing daily carry.

**Worked fixtures.** Buy3 bread, limit12, village price10: reserve36pfennig; first fill2 costs20, refund4, retain12; close releases12; total paid20 and one bread remains unbought. A1001pfennig taxable receipt at5% produces50 liability/remainder500; another19 produces1 liability/remainder0. A200-bread lot loses10/day at5%, never80 bread from confusing Q with whole units. Processing exchange8 bread exports4 grain+1 wood+8pfennig; coin-only8 bread costs128pfennig. Each fixture must match both dialects exactly.

## 20.13 Estate settlement

Social relationship `debt` means favors, **not monetary debt**. Only recorded monetary liabilities (tax, fine, signed work/trade obligation) are estate claims. Death first cancels outstanding jobs/orders, returns unused escrow, moves personal cash/hidden cash/items into an estate, and zeros the deceased balances. Household stores remain household property; no automatic sale of items to pay debt and no heir debt.

Prepare estates for **all deaths in the frame before paying any claims**. Verify creditor/amount; priority is tax, fine, contractual monetary debt, then creation frame and claim ID. Pay min(available estate cash, outstanding amount), credit treasury/living creditor or another prepared estate. Iterate that ordered claim list until no payment is possible; use a deterministic budget of64 payments/frame, persisting unfinished estates/cursor before resuming next frame. Every positive payment decreases outstanding principal, so cycles cannot mint money or run forever. Do not distribute an estate while payable claims remain; a full pass without payment writes off unpaid balances and finalizes.

After settlement distribute remaining coin/items to living spouse, else living children (equal integer shares, coin remainder and individual item allocation in child-ID order), else treasury. Exclude all agents dying in the same frame from living heirs. Example:1000pfennig cash, tax100, fine200, verified debt300 → heirs receive400;150pfennig cash/tax200 → treasury receives150, remaining50 written off, heirs receive0. Late verified receipts to an already closed estate use its recorded still-living beneficiaries, else treasury; they do not resurrect written-off debts or create negative inheritances. Estate records remain in core while referenced by open liabilities; archived history keeps every payment/distribution.

<!-- contract:market-input -->
```ts
interface MarketOrderInput {
  owner: AccountRef; payer: CashRef; side: 'buy' | 'sell';
  goods: { resource: ResourceId } | { itemId: ItemId; kind: ItemKind };
  quantitySubunits: number; limitPricePfennig: number;
}
```

Input quantity≥8, divisible by8; durable quantity exactly8 and specific item ID required on a sell. Buy durable item ID may name an offered item only, not create one. Place/account permissions are checked at admission and execution. No client-supplied reservation/order ID or current price. Pure data schema and ledger fixtures are P0 foundations, not deferred balance guesses.

## 20.14 Exact genesis pack (version1)

Default seed is `thecity-001`, creation language supplied once, elapsed tick0/day1/year1/spring, clear weather, no prior rain/sky event, no hazards/infections/pregnancies/actions/orders/reservations/trials/debts. Empty dictionaries/arrays are explicit, not missing fields. This deterministic pack is used by the headless baseline; scenario fixtures may patch it **before checkpoint0** and record their fixture digest. Do not use system time/random or an LLM for creation.

**People/families:**140 agents a001..a140,50 families f001..f050,60 homes h001..h060. Workers a001..a094; elders a095..a112; children a113..a140. Families f001..f044 contain worker pairs (a001/a002, etc.); f045..f050 contain singles a089..a094. Elders join f001..f018; children join f001..f028. Thus18 families of4,10 of3,16 of2,6 of1 =140, with10 vacant homes. Each pair is male/female, singles first3 male/last3 female, elders and children alternate gender:70m/70f. Child parents are that family's worker pair; an elder is parent of first worker (other parent unknown). Ages: parents of children36..50, other workers18..64, elders68..80, children0..17; uniform inclusive draws in actor-specific genesis streams. BornTick=−(age*8640+uniformInteger(0,8639)); parent/child gaps remain≥18. Adults' initial traits are roots, not a retrospective inheritance claim; children use both known parents' traits/aptitudes and bounded mutation.

Each family resides in same-numbered home; home ownership is residence, not a separate stock copy. Initial pair affection/trust/familiarity=.7/.7/1, spouse links reciprocal; children/elder have corresponding parent/child links. Other same-family links have trust/affection/familiarity=.7/.7/1 with kinship none unless specified. Each family regards members of its6 nearest other occupied homes as acquaintances (.2/.1/.2), distance squared then family ID; remaining absent relationships default0. Favors0. No initial monetary debt, followers, grief or achievements. Guardians are living parents; unrelated co-residents are not invented biological siblings.

**Jobs:** workers1–55 farmer;56–61 woodcutter;62–63 charcoal_burner;64–69 miner;70–76 smith;77–80 baker;81–83 innkeeper;84 priest;85–88 merchant;89–91 night_watchman;92–93 healer;94 clerk. Elders/children dependent;14–17 may assist≤6h/day without adult slot. Plots1–40 owner=f(1+(plot−1)mod28),41–48 common. Each farmer's primary plot is their household's lowest owned plot; second farmer takes its next owned plot if any. Spare second farmers in families13–20 steward common plots41–48. Common stewardship permits only designated plot's180 seed and output to village, not arbitrary village food; other nonowner work needs a signed contract. All48 fallow/grain/moisture.6/health1/tended0. Primary adult skill.5/other.2; aptitudes uniform[.2,.8], children parental mean±.1 clamped.

**Needs/body:** hunger20, energy80, loneliness20, curiosity30, boredom10, warmth100, health100; Light/Shadow50, calm felt/shown. NaturalDeathTick from conditional surviving lifespan in06, no immediate death. NextDecisionTick1. All actors start at their home exterior anchor, overlapping allowed; no hidden outdoor body inside a building. Memories/behavior/socialStats/goals empty. Genotype values: each adult ordinary trait uniform[.05,.95], authorityRespect uniform[−1,1]. Children mean parents±uniform[−.08,.08], clamp by trait range. Try≤50 candidates to meet cosine distance≥.03 from existing actors (include signed authority respect); if impossible, **creation fails GENESIS_INVALID**, not an infinite loop or silently identical personas. Fixture seeds are tested against this bound.

**Names:** immutable canonical proper names, no locale translation. Male pool: Hans, Konrad, Veit, Lorenz, Jakob, Wilhelm, Hermann, Michael, Benedikt, Anton, Franz, Sebastian, Severin, Rafael, Peter, Otto, Martin, Georg, Lukas, Thomas. Female pool: Cäcilia, Selma, Emma, Maria, Ida, Anna, Greta, Hedwig, Klara, Marta, Lena, Rosa, Elise, Helene, Johanna, Agnes, Eva, Luise, Sofie, Berta. Surnames: Wolf, Haberkorn, Eichler, Wendrich, Kranz, Berger, Huber, Haller, Pichler, Lindner, Moser, Riedl, Schmidt, Lang, Kern, Becker, Weber, Müller, Fischer, Braun. Families cycle surnames in seed-shuffled order; choose unused gender-appropriate given names within that surname in a separate seeded shuffle, guaranteeing unique full names. Canonical Veit/ Selma spellings are not separate agents because source OCR has Velt/Wendsrich variants. Special-character scenario names are explicit fixture overrides.

**Coin:**2,800,000pfennig total: treasury560,000, personal2,240,000. Give all140 agents weight `1+(actorIndex mod10)`; distribute floor(personalTotal*weight/sumWeights), then leftover pennies in ascending ID. HiddenCoin0. This is an exact reproducible initial distribution, **not a claim Gini calibration already passes**; price/wealth targets are later measured and weights may be versioned, never changed silently. Personal balances remain spendable only by that actor/authorized contract.

**Stock (whole display units; multiply8 in storage):** grain27,540 =90 days at210/day +8,640seed; bread840; wood16,320 (60 days at272/day worst-case planning); charcoal120; ore240 above the separate10,000 mine reserve; iron40; nails200; feverHerb/wildFood/salt/ash/bark/feather/water0 carried initially. Allocate80% of each stock equally among50 occupied household accounts, remainder by family ID; remaining20% village account. Reserve seed180/plot at its owner/common account before sowing, with a priced village seed contract when household reserve is insufficient. No hidden spring-seed minting. Stock totals below required whole-unit distribution sizes still conserve exactly.

**Tools:** each farmer one tool; each woodcutter one axe; burners one tool; miners one pick; smiths one hammer; smelter three shared bellows; baker/innkeeper/priest/merchant/healer/clerk one generic tool each; watchmen one spear each; village stores10 spare tools/4axes/4picks/4hammers/2bellows/10spears. IDs `i-<kind>-<ordinal>`, durability1/standard quality, no reservations/loans. Site owners are village except tavern owned by a081; using a shared facility is free but its stocks/tools are not free without authorization. These are **initial items**, not production. Provisioner arrives day1/08:00 with quota450/day/120000year; first caravan arrival is day90±30, with explicit stock/purse in20.7. Game100/forestwood10000/meadowherbs100/water100 reserves are initialized, normal daily regeneration respects caps.

**Initial culture:**6..10 laws including L001/two winter rows, fixed mode. All13 mapped traditions (oak/herb/Ram/raven/salt/ash/copper/pendulum/bathing/silence/luckyCoin/tin/silverBellFog); each3..15 distinct living adult holders, confidence.7/inertia normal/no test evidence, explicit genesis provenance. Faith0/no worship, altar unbuilt/latent power0, civic rates/agenda empty/no free festival. New priest05 schedule. Validate IDs/kinship/accounts/reachability/conservation before atomic checkpoint0.

## 20.15 Standing food contracts and allocation

Ready-food imports require an exact procurement pathway, not an assumption that low-hunger RulePrior invents a trade. Genesis includes one **explicitly authorized standing supply contract per occupied family**, with every adult's authorization recorded as initial provenance. It is not a generic work contract or a free delivery. Lowest living adult represents the family; members may later suspend/revoke through a normal provisioning decision. Without a willing adult/payer, no purchase; children/elders still consume only actual available food.

At08:00 compute family adult-equivalent demand `3*adultCount+1.5*childCount`, add current work/winter hunger increments/16, round meal demand up. Target stock2 days, daily limit50 rations/family; subtract accessible unreserved bread/wildFood, exclude raw grain. Post one ordinary village bread order if price≤contract ceiling16, then remaining need to provisioner. Provisioner processing exchange preferred only when source grain/wood and fee are available; otherwise coin purchase16. Round processing quantity up to a multiple8 within capacity; coin/local buys whole units. Never reserve more than payer/stock/capacity; shortage records an unfilled order, not debt/minted goods.

Family funding: authorized living adults rotate as primary payer by day index, reserve as much as needed from each in stable circular order; do not debit children's/unconsenting/private accounts. All payment legs reserve atomically or scale down delivery. Missing seed-earmarked grain is not available to processing. Existing contracts execute without a new inference call per ration; new contracts/revocation need explicit typed action. Each family has at most one active food contract. Public village quotes sell unreserved non-seed stock at current price; self-trades rejected. Traders and reserved pending deliveries share the finite450/day/120000year quota; allocate by hungry-family severity then seeded shuffle, not always first family ID. Storm at08:00 delays provisioner with p=.2 for that day, unused daily quota not carried; annual reset only at new year.

<!-- contract:supply -->
```ts
interface FoodContract {
  id: string; familyId: FamilyId; authorizedAdultIds: AgentId[]; source: AccountRef;
  targetDays: number; dailyLimitRations: number; ceilingPfennig: number;
  createdFrame: FrameNo; status: 'active' | 'suspended'; lastDeliveryDay: number;
}
```

Supply contracts are core/snapshot data; delivery/order/reservation IDs derive from contract+day. Original genesis “no contracts” means **no work contracts**; food authorizations above are explicit. Household merge cancels/merges its two supply contracts with renewed adult authorization; no double quota/order. Family dissolution/death releases pending deliveries once. Fixture:8 processing bread cannot deliver with3 grain even if fee8 is paid; unavailable grain may trigger a funded coin purchase, never partial ingredients conjured. Closed-trade scenario disables provisioner/contracts and honestly reveals domestic bakery capacity.

## 20.16 Role actions and joint care

Exact role map: farmer farm_field/pick_herb; woodcutter chop_wood; charcoal_burner burn_charcoal; miner mine_ore; smith smelt_iron/forge_item/repair_tool; baker bake_bread; innkeeper serve_tavern; priest preach_service; merchant tend_stall/trade_market; night_watchman keep_watch; healer care_patient/pick_herb; clerk record_business. A missing legal role action falls back to ordinary survival/free-time options, never an invented ActionId. Elders/apprentices do chores/help without a filled adult post. Public clerk/priest shifts20pfennig/day and watch wages in20.4 are exact reserved contracts; no promise that every self-employed role earns income every day.

Seek_healing without provider is2h self-care+2health, no fever cure without eligible herb/world outcome. With provider, create one CareRequest/episode, expire24 frames; doctor receives bounded accept/decline resolution, no unbounded synchronous model wait. On acceptance reserve clinic slot, optional herb and5pfennig care fee from patient; insufficient fee allows explicit free charity if healer empathy≥.5, otherwise decline. Both travel to clinic; start shared job only after both present/available, duration2. Provider completion applies care once and transfers fee to healer, releases slot, closes request. Death/withdrawal/expiry cancels unused reservations. A patient cannot receive multiple care/herb interventions for the same episode within24 hours; emergency protection overrides a control-trial consent and marks that case protocol-deviated/missing, rather than forbidding life-saving care. Trial supplies/fees may be paid from tester's explicitly reserved account.
