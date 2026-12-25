# 15 — Run Language (English / Polish at Launch)

Launch run languages: **English (`en`)** and **Polish (`pl`)**. Operator chooses one **before world creation**; it is immutable for that run. UI chrome, templates and generated prose use that language. **No in-run language switcher, per-viewer locale, retro-translation, or live `set_locale` command.** A new language requires a new run. German references define layout, not a shipped locale. This decision supersedes earlier live-switch requirements throughout the design.

## 15.1 Two layers of localization

| Layer | Source | Strategy |
| --- | --- | --- |
| **UI chrome** (top bar, tabs, panels, need labels, buttons, shortcuts, tooltips, error messages) | Static translation catalogs `frontend/src/i18n/{en,pl}.json` | Compile-time key lookup; zero fallback to raw keys in shipped locales |
| **Generated world content** (professions, activities, chips, chronicle, newspaper, oracle, dialogue) | Backend templates + LLM prompts | Fixed `world.runLocale`; stored with matching locale. Proper names remain canonical |

Enums, numeric state and predicates stay locale-neutral. `runLocale` is immutable run metadata included in genesis/core identity; prose is excluded from `state_hash`. Template rendering uses the run locale and never falls back silently to another language. Prose storage retains locale columns for validation/export, not switching. English and Polish runs with identical structured cognition inputs have the same material/social behavior; model prose never drives cognition.

## 15.2 Canonical keys and localized rendering

```ts
// Stored in DB (locale-neutral)
needs: { hunger: 4, energy: 35, loneliness: 44, curiosity: 16, boredom: 14, conscience: 32 }
currentActivity: 'keep_watch'      // ActionId from doc 19
feltEmotion: 'calm'
professionKey: 'night_watchman'
beliefs: [{ key: 'merchant_brings_misfortune', confidence: 0.74 }]
```

Catalog rendering:

| Key | English (`en`) | Polish (`pl`) | Reference screenshot (DE) |
| --- | --- | --- | --- |
| `app.title` | TheCity | TheCity | TheCity |
| `time.season.spring` | Spring | Wiosna | Frühling |
| `tab.now` | Now | Teraz | Jetzt |
| `tab.essence` | Essence | Istota | Wesen |
| `tab.knowledge` | Knowledge | Wiedza | Wissen |
| `tab.life` | Life | Życie | Leben |
| `need.hunger` | Hunger | Głód | Hunger |
| `need.energy` | Energy | Energia | Energie |
| `need.loneliness` | Loneliness | Samotność | Einsamkeit |
| `need.curiosity` | Thirst for knowledge | Pragnienie wiedzy | Wissensdurst |
| `need.boredom` | Boredom | Nuda | Langeweile |
| `need.conscience` | Conscience | Sumienie | Gewissen |
| `axis.intentionality` | Intentionality | Intencjonalność | Intentionalität |
| `axis.light` | Light | Światło | Licht |
| `axis.shadow` | Shadow | Cień | Schatten |
| `panel.chronicle` | Village Chronicle | Kronika wsi | Chronik des Dorfes |
| `panel.newspaper` | Newspaper | Gazeta | Zeitung |
| `panel.reports` | Reports | Raporty | Berichte |
| `panel.overview` | Overview | Przegląd | Übersicht |
| `panel.godMode` | God Mode | Tryb Boga | Gott-Modus |
| `panel.map` | Map | Mapa | Karte |
| `action.pause` | Pause / Resume | Pauza / Wznów | Pause |
| `camera.high` | High | Wysoka | hoch |
| `mood.cheerful` | Cheerful | Radośny | heiter |
| `activity.working` | works | pracuje | arbeitet |
| `feeling.calm` | feels calm | czuje spokój | fühlt Ruhe |
| `chip.follower` | Follower of {name} | Zwolennik {name} / Zwolenniczka {name} | Anhänger von {name} |
| `chip.amulet` | wears an amulet | nosi amulet | trägt ein Amulett |
| `chip.luckyCharm` | carries a lucky charm | nosi talizman | trägt einen Glücksbringer |
| `chip.belief` | believes that {claim} | wierzy, że {claim} | glaubt, {claim} |
| `profession.night_watchman` | Night watchman | Nocny strażnik | Nachtwächterin |
| `chronicle.arrival` | Arrival — Year {y}, Day {d} | Przybycie — Rok {y}, Dzień {d} | Ankunft - Jahr {y}, Tag {d} |
| `chronicle.note` | Note — Year {y}, Day {d} | Notatka — Rok {y}, Dzień {d} | Notiz - Jahr {y}, Tag {d} |
| `chronicle.dispute` | Dispute — Year {y}, Day {d} | Spór — Rok {y}, Dzień {d} | Streit - Jahr {y}, Tag {d} |
| `calendar.year` | Year {y}, Day {d} (of 360) | Rok {y}, Dzień {d} (z 360) | Jahr {y}, Tag {d} |
| `speed.effective` | {req}× (eff. {eff}×) | {req}× (rzecz. {eff}×) | {req}× (eff. {eff}×) |
| `god.section.nature` | Nature & Village | Natura i Wieś | NATUR & DORF |
| `god.section.fate` | Fate | Los | SCHICKSAL |
| `god.section.figures` | Special Figures | Postacie Specjalne | BESONDERE FIGUREN |
| `god.section.angelDemon` | Angel & Demon | Anioł i Demon | ENGEL & DAMON |
| `god.section.knowledge` | Knowledge / Being | Wiedza / Istota | DAS WISSEN |
| `god.festival` | Festival | Święto | Fest |
| `god.flood` | Flood | Powódź | Hochwasser |
| `god.newPastor` | New Pastor | Nowy Proboszcz | Neuer Pfarrer |
| `god.sendAngel` | Send Rafael | Poślij Rafaela | Rafael senden |
| `god.demonWhisper` | Bartmäus whispers | Bartmäus szepcze | Bartmäus flüstert |
| `god.awakenBeing` | Awaken the Being | Obudź Istotę | Wesen erwecken |
| `place.indoor` | Inside the building | W budynku | GEBÄUDE DRINNEN |
| `place.conversations` | Conversations inside | Rozmowy wewnątrz | GESPRÄCHE DRINNEN |
| `place.passersby` | Residents (outside) | Mieszkańcy (na zewnątrz) | BEWOHNER (UNTERWEGS) |
| `place.history` | House history | Historia domu | HAUSGESCHICHTE |
| `place.stock` | Stock | Zapasy | Vorrat |
| `place.recipe` | Recipe | Przepis | Rezept |
| `portfolio.supporters` | Followers: {n} · Opponents: {m} | Zwolennicy: {n} · Przeciwnicy: {m} | Anhänger: {n} · Gegner: {m} |

All 28 reference God-mode actions (plus the 6 operator extensions), all action/situation templates ([19](19-action-catalog-and-rule-policy.md)), and all place-inspector labels are keyed in both catalogs; see [16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md) for the full German source list.

### Gender agreement (important for Polish)

Polish professions/follower labels use authored gender variants (`Nocny strażnik` / `Nocna strażniczka`, `Zwolennik` / `Zwolenniczka`). Catalog entries carry `m`, `f`, and `other` variants; a small explicit selector uses agent grammatical gender. Do not introduce an unspecified message-format dependency. Names need case-specific forms or neutral sentence templates; the grounding guard uses supplied alias forms, not unrestricted name-stem matching. English professions may use neutral or authored gendered forms consistently.

### Numbers, dates, and sorting
- **Numbers**: `en` uses `.` decimal and `,` thousands (`28,373`); `pl` uses `,` decimal and space thousands (`28 373`). The reference screenshot uses German-style `28.373` and `4.563` — replace with locale-formatted numbers via `Intl.NumberFormat`.
- **Dates**: `en` `Spring · Day 86 · Year 9`; `pl` `Wiosna · Dzień 86 · Rok 9`.
- **Sorting**: `Intl.Collator(locale)` for agent names, chronicle filters, knowledge lists.

## 15.3 Run language propagation

```mermaid
flowchart LR
  U["Operator chooses EN / PL at world creation"] --> L["Immutable world.runLocale"]
  L --> H["Snapshot/hello carry runLocale"]
  H --> B["Backend run language context"]
  B --> P["Projection layer: localized profile, chips, chronicle headers"]
  B --> G["Prompt builder: locale-specific system preamble + register"]
  G --> M["LLM generates prose in requested locale"]
  M --> S["Store prose with locale tag + original canonical facts"]
  S --> F["Frontend renders"]
```

- Choose `RUN_LOCALE=en|pl` in the creation wizard/CLI. First boot without a world creates genesis using it; subsequent boots load the stored value. An environment mismatch fails clearly rather than changing history.
- All viewers use the stored run language. Browser preferences do not overwrite it. Each publication receives a same-language deterministic template immediately; a validated model result may replace its presentation body without changing facts.
- `Accept-Language` is not a mutation or projection selector. Optional `locale` assertions must match the run; mismatch returns `409 RUN_LOCALE_LOCKED`. Remove any URL/auth example that embeds a token.

## 15.4 Locale-aware prompt design

Only prose prompts use the run language. Decision prompts are always English and built **only from canonical structured context**. Historical dialogue, whisper text, generated “intent”, reflection prose and translated strings never enter decision inputs or mutate goals/beliefs. Structured memory/reflection can summarize observed events deterministically; an optional LLM reflection is an operator-facing narrative only. Polish name inflections must be explicitly supplied as allowed aliases.

Each locale has a prompt preset controlling register, idioms, and name style:

- **English**: restrained low-fantasy medieval register; short clauses; archaic-but-legible ("thou" sparingly or none); no modern idiom.
- **Polish**: staropolski-leaning but readable medieval register; correct grammatical gender and case agreement; diacritics preserved (`ż, ó, ł, ś, ć, ę, ą`); avoid calques from English.

Example system preamble fragment (Polish):
> „Jesteś mieszkańcem średniowiecznej wsi. Mów krótko, w archaicznej ale zrozumiałej polszczyźnie, bez zwrotów współczesnych. Nie wspominaj o symulacji ani modelach. Odpowiedz wyłącznie w formacie JSON: {"topic", "turns": [{"speaker", "quote", "intent"}]}.”

Hidden natural laws ([05-knowledge-and-culture.md](05-knowledge-and-culture.md)) remain secret in both locales — only their *hypothesis text* is localized when villagers talk about them.

### Names and places
- Agent names and village name are canonical proper nouns; no automatic translation.
- Professions, landmarks, resource names, and claim templates use catalog keys so `Schmelzofen` → `Smelter` / `Piec hutniczy`, `Erzgrube` → `Ore mine` / `Kopalnia rudy`, `Rothiheiler` (landmark label) stays or is localized via an explicit map.

## 15.5 API language contract

- World creation accepts `runLocale`; active-world commands cannot change it.
- WebSocket: `/api/v1/stream`; authentication uses subprotocol or first frame ([09](09-api-contract.md)), never URL tokens. There is no `set_locale` frame.
- God commands do not accept a locale override.
- Snapshot/hello contain `runLocale`; prose responses contain matching `locale`.
- Error messages localized via catalog; `error.code` remains stable machine-readable English.

## 15.6 Quality gates

| Gate | Requirement |
| --- | --- |
| Catalog lint (CI) | Every key and gender variant exists in both catalogs; placeholders match; proper-name aliases explicitly validated |
| Layout check | Polish strings are ~15–30% longer than English; top bar, chips, and portfolio rows must not overflow or truncate critical numbers |
| Generated content eval | Polish schema compliance ≥ 98%, diacritic correctness, gender agreement on sampled 500 quotes; no English leakage > 2% |
| Fallback telemetry | Missing key or wrong-language generation raises metrics; substitute a **same-run-language** template, never English in a Polish run |
| Fonts | Local fonts with full Latin Extended + Polish diacritics bundled; no external font CDN |
| E2E | Create separate EN and PL runs; verify all panels/prose/templates, no switcher, mismatched locale rejected, restart preserves language |

## 15.7 Extensibility

Adding a third creation-time language requires catalogs, aliases/gender forms, prompt presets, formatting and the same tests. Existing runs retain their language. No automatic translation migration is implied.
