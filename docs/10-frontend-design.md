# 10 — Frontend Design

**UI framework decision: React + TypeScript for panels/forms/HUD; Three.js remains an isolated imperative renderer.** No React Three Fiber or per-frame React state is required. React subscribes to cached immutable panel snapshots via an external-store bridge; instance matrices/animation/camera buffers remain outside React.

Frontend is a static SPA served by a lightweight static server (Bun) over HTTP, using **Three.js with `WebGLRenderer` (WebGL2)** as the v1 baseline, matching the source stack. `WebGPURenderer` is an optional experimental path behind a flag ([17 §17.5](17-graphics-design.md#175-portability-webgl2-baseline-with-optional-webgpu)). Visual target: stylized top-down medieval village with warm dark-wood UI chrome, parchment panels, gold accents, and colored status diamonds — matching the attached main-view and character-portfolio images.

## 10.1 Screen anatomy (main village view)

```mermaid
flowchart TB
  subgraph Top["Top bar (~52 px, dark wood)"]
    T1["Logo + TheCity"] --- T2["Clock 12:37<br/>Frühling · Tag 86 · Jahr 9"]
    T2 --- T3["Pause · 1× (10× 60× 600×)"]
    T3 --- T4["139 · heiter · 9 721 X 15 · 4.563 · 28.373 · 60%"]
    T4 --- T5["hoch ▾ · Zeitung · Berichte · Übersicht · Gott-Modus"]
  end

  subgraph Scene["WebGL2 canvas (full remaining area)"]
    S1["Village: houses, fields, river, forest, rocks"]
    S2["Agents (instanced) + speech bubbles + landmark labels"]
    S3["Glow: altar, hearths, lighting by season/time"]
  end

  subgraph Overlays
    O1["Bottom-left: Chronik des Dorfes [164]"]
    O2["Bottom-right: Karte minimap + N compass"]
    O3["Bottom-center: camera key hints"]
    O4["Modal: character portfolio / Zeitung / Berichte / Übersicht / Gott-Modus"]
  end
```

### Top bar elements

| Element | Data source | Interaction |
| --- | --- | --- |
| Logo + `TheCity` | static | Returns to default camera |
| `12:37` and `Frühling · Tag 86 · Jahr 9` | `/api/v1/world/status` | Live clock from simulation time |
| Pause / Play buttons | `sim/pause` | Two adjacent buttons (pause + play); `Space` shortcut |
| Speed selector `1×` with options `10×`, `60×`, `600×` | `sim/speed` | Dropdown; shows effective speed when the backend cannot keep up (`600× (eff. 410×)`); higher speeds increase fallback rate visibly |
| `139` | population | Click → `Übersicht` |
| `heiter` + smiley | village mood aggregate | Hover tooltip with mood breakdown |
| `9 721  X 15` | knowledge / hypotheses or events counter | Click → knowledge view in `Berichte` |
| `4.563` | food stock | Click → market/production in `Übersicht` |
| `28.373` | treasury coin | Click → council/treasury |
| `60%` | faith / approval index | Click → faith & altar panel |
| `hoch ▾` | camera elevation preset (`hoch`, `schräg`, `nah`) | Changes camera pitch/zoom preset, including low-angle tilted close-up |
| `Zeitung` | latest newspaper | Opens newspaper modal |
| `Berichte` | reports bundle | Opens council/hazard/knowledge reports |
| `Übersicht` | overview bundle | Opens population/economy dashboard |
| `Gott-Modus` | God-mode actions | Opens the 28-action palette; red dot marks active/pending |

### Scene content
- **Terrain**: green ground with dirt roads, a winding blue river dividing west/east, crop fields with row textures, dense tree clusters and rocky outcrops.
- **Buildings**: distinct house models per `level`/`paint`, church, tavern, smelter (`Schmelzofen`), mine (`Erzgrube`), altar, market, fields. Visual modifiers from `House` state: extension, repaint, wedding decor, black death ribbon, decay, ash ring.
- **Landmarks**: floating dark-wood labels with icon + title + optional dynamic subtitle (e.g., `Rothiheiler · wird geschichtet`, `Schmelzofen`, `Erzgrube`, `Gasthaus Zum Krug`). Click to focus or inspect.
- **Household badges**: small round counter + emotion/chat icons above each house (e.g. `1 🙂`, `2 🙂💬`, `3 💬💬`), showing family size and who is in/out at a glance.
- **Market square**: cobbled plaza with three striped-awning stalls (green/white and yellow/white), central well, fountain/clock tower.
- **Festival visuals**: colored garlands on ~25 houses, square feast, parade, well races, and a burst of chronicle/gossip events.
- **Agents**: small stylized figures with hat/cloak colors derived from `portraitSeed` and profession; shown-emotion icon above head; smooth interpolation between delta frames along paths.
- **Speech bubbles**: cream parchment bubbles with truncated dialogue and mood icon, anchored above the speaker for ~6 s; cap per quality tier (default 10) for crowded festival scenes (e.g. *"Mein Gewissen sagt mir: Wer Krähen verscheucht, der pflügt leichter. Probieren tu ich es."*).
- **Altar glow**: warm radial emissive light whose intensity and radius track `AltarState.glow`, clearly visible at dusk/night.
- **Camera feel**: full orbit/pan/zoom plus low-angle tilted close-ups of facades (half-timber, purple/green plaster, dormers, balconies, chimneys, lanterns) with soft background depth-of-field blur; selected object gets a gold outline.

### Camera controls (on-screen hints in the recording were partly illegible and listed `R` twice; this table is the normative mapping)
| Input | Action |
| --- | --- |
| Left drag | Pan (`Ziehen verschieben`) |
| Right click drag | Rotate & tilt (`Rechts klicken drehen & neigen`) |
| `Q` / `E` | Rotate left/right |
| `R` / `F` | Tilt up/down |
| `Pos1` (Home) | Reset to default view |
| Mouse wheel | Zoom |
| `W A S D` | Move camera |
| `Space` | Pause / resume |
| `C` | Toggle collider debug wireframes (green static boxes/circles, cyan props) |
| `Esc` | Close modal / reset camera |
| Click agent or portrait | Open character portfolio |

Portfolio, newspaper and report panels fetch live read models with Bearer auth (`RestClient.getPortfolio`, `getNewspaper`, `getReports`); unknown live `ActionId`s render `activity.idle` rather than throwing `CHROME_KEY_MISSING`.

Modal focus trap uses `.focus()` on the `[role="dialog"]` element and restores the previously focused element; `document.activeElement` is read-only in browsers (10 §10.7).

Search/operator implementation: `frontend/src/panels/search.ts`, `frontend/src/panels/operator-controls.ts`, wired into `frontend/src/App.tsx` (`#entity-search`, `data-operator`, gated speed/pause/portfolio operator mode) and `frontend/src/style.css` with `nav.search` EN/PL chrome; trace tests: `frontend/test/ui-core.test.ts`. Compose frontend image carries the build/test toolchain so frontend tests and `frontend:build` run inside Compose.

## 10.2 Character portfolio (modal / side sheet)

Matches the attached portfolio image. Dark brown wood-grain background, gold section headers, horizontal bars with colored fills, and small rounded chips.

| Section | Fields | Visual |
| --- | --- | --- |
| Header | Portrait avatar + status dot, `Cäcilia Wolf`, `Nachtwächterin · 36 Jahre`, focus (eye) button, close (×) button | Left portrait, right two circular icon buttons |
| Tabs | `Jetzt` · `Wesen` · `Wissen` · `Leben` | Underline active tab in gold |
| Quote | `"hält Nachtwache und ruft die Stunden aus"` | Italic parchment quote bar |
| Activity & feeling | Chip `arbeitet`; mood icon + `fühlt Ruhe` | Small rounded chips |
| Intentionalität | Bar 0–100 | Single wide bar, green fill |
| Light / Shadow | `Licht` (gold/yellow) and `Schatten` (red) bars | Two stacked bars side-by-side labels |
| Achievement / followers | `★ Gekrönt: Wirtshaus…`, `Anhänger: 46 · Gegner: 11` | Gold badge + supporter/opponent counters (observed in video) |
| Affiliations & items | `Anhänger von Velt Haberkorn`, `Anhänger von Selma Wendsrich`, `Anhänger von Rafael`, `Anhänger von Bartmaus`, `trägt ein Amulett`, `trägt einen Glücksbringer` | Compact tags |
| Beliefs / flags | `glaubt, der Händler bringe Unglück`, `trägt einen Glücksbringer` | Compact tags |
| `BEDÜRFNISSE` | `Hunger` 4, `Energie` 35, `Einsamkeit` 44, `Wissensdurst` 16, `Langeweile` 14, `Gewissen` 32 | Colored diamond + label + bar + numeric value, one row per need |

**Tab contents:**
- **Jetzt**: quote, activity, felt vs shown mood (operator-only reveal toggle), Intentionalität, Licht/Schatten, chips, needs — exactly the reference layout.
- **Wesen**: numeric temperament bars (curiosity, anxiety, sociability, stubbornness, empathy, boldness, piety, temper), conscience curve visualization, emotional history, portrait variants.
- **Wissen**: held hypotheses with confidence bars, tests observed, who taught them, superstitions, known-by count; indicates whether a belief is true in the world only in operator mode (never to villagers).
- **Leben**: family tree, spouse/children, house link (focus camera), life timeline from chronicle, relationships with trust/affection.

Need bar colors (from portfolio image): Hunger = orange/gold, Energie = cyan, Einsamkeit = magenta/pink, Wissensdurst = teal, Langeweile = yellow, Gewissen = lavender. Intentionalität = green, Licht = gold, Schatten = red.

## 10.3 Chronicle panel (`Chronik des Dorfes`)

Bottom-left parchment panel, collapsible, badge with total entry count (`164`). Entries show kind + year/day + prose:
- `Ankunft - Jahr 9, Tag 86`: "Ein Fremder ist ins Dorf gekommen Cäcilia Lindner, Händler von Beruf."
- `Notiz - Jahr 9, Tag 86`: council/church/tavern notes and dialogue snippets.
- `Streit - Jahr 9, Tag 86`: gossip and conflicts.

Supports scroll, filter by kind, click to focus mentioned agents, live append from `chronicle` WS frames.

## 10.4 Other panels

| Panel | Contents |
| --- | --- |
| `Zeitung` | Weekly newspaper sections: headline, village matters, market, rumor mill, obituaries, oracle |
| `Berichte` | Council votes & dissent, hazard log, production chain & tool wear, knowledge catalog & false-belief prevalence |
| `Übersicht` | Population, need distributions, affiliations, altar glow/faith, resource stocks, inference health & fallback rate |
| `Gott-Modus` | Right-side two-column panel with the 28 reference actions grouped under `NATUR & DORF`, `SCHICKSAL`, `BESONDERE FIGUREN`, `ENGEL & DAMON`, `DAS WISSEN` (full catalog in [16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md)); confirmation for destructive actions; shows expected ripple summary |
| Place inspector | Right-side panel opened by clicking any building: `venue` (occupancy, indoor occupants, timed conversations, passers-by), `house` (tier, capacity, residents, house history & repaint log), `workshop` (stock, recipe, worker status); selected object outlined in gold |
| `Karte` minimap | Scaled village map with river, roads, houses, landmarks, camera viewport rectangle, click-to-jump; `N` compass |

## 10.5 State synchronization and rendering

```mermaid
flowchart LR
  WS["WebSocket delta stream"] --> Store["Client state store (normalized by id)"]
  Snap["GET /world snapshot on connect / resync"] --> Store
  Store --> Interp["Position & heading interpolator (lerp over tick interval)"]
  Interp --> Three["Three.js scene graph"]
  Store --> React["React panels, cached immutable snapshots, bounded subscriptions"]
```

- **Resync**: on `snapshot_required`, a `seq` gap, or an `epoch` change, call `GET /world` and apply buffered deltas with `seq > streamSeq` ([09 §9.4](09-api-contract.md#94-websocket-protocol)).
- **Render loop**: `requestAnimationFrame`, independent of tick rate. Positions interpolate smoothly even at 1× (agents walk 2.5 m per sim minute, i.e. 2.5 m/s of wall motion; [18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)); at 60× and above deltas aggregate many steps → snap positions and keep aggregate HUD live.
- **Instancing**: `InstancedMesh` for villager bodies and tree/rock clusters; houses as individual `Group` objects with swappable modifier meshes.
- **Lighting**: directional sun following sim time-of-day, seasonal color grading, point light at altar and hearths.
- **Speech bubble pooling**: fixed DOM/HTML overlay positioned by projecting 3D world coordinates to screen; cap by quality tier (6 / 10 / 12, default 10; [17 §17.6](17-graphics-design.md#176-adaptive-quality-governor)), FIFO by recency. Bubbles show conversation turns released by `conversation` frames.
- **Backpressure**: if WS lags, client requests snapshot instead of buffering stale deltas.

## 10.6 Styling tokens

```css
--wood-dark: #2b1d14;
--wood-mid: #3a271b;
--wood-border: #5a3d28;
--parchment: #f4e9d4;
--ink: #3a2b20;
--gold: #d9a84e;
--accent-green: #7dc96a;
--accent-red: #c44a3d;
--diamond-hunger: #e6a13c;
--diamond-energy: #4fb8d6;
--diamond-loneliness: #d16ba8;
--diamond-curiosity: #43b7a8;
--diamond-boredom: #e2c04a;
--diamond-conscience: #b493d6;
```

Typography: local serif headings/compact sans with Polish diacritics. **EN/PL is chosen at world creation and immutable afterward**; no top-bar/settings language switcher. Catalog follows snapshot runLocale ([15](15-internationalization.md)). Polish layouts flex without truncating numbers; reference German strings are not shipped chrome.

## 10.7 Accessibility and ergonomics

- Keyboard shortcuts listed on-screen; all God-mode actions have text equivalents (no color-only status).
- Color bars paired with numeric values (as in the portfolio).
- Reduced-motion option disables smooth panning and bubble pop animations.
- Minimum contrast ≥ 4.5:1 for parchment text on wood panels.

## 10.8 State ownership and UI failure states

Scene store accepts at most10Hz sampled deltas; renderer reads typed buffers at animation rate. React subscribes only to selected portfolio/HUD/receipt snapshots (cached until relevant data changes), never all matrices each frame. Modal form/local selection belongs to React; authoritative village state belongs to the backend/store. Use component lifecycle cleanup for renderer/subscriptions and expose disconnected/resyncing/storage-paused states.

Creation screen asks seed and run language before genesis; existing world bypasses it. God controls show queued vs **durably applied**, duplicate receipt, validation rejection and rollback/new-epoch reconciliation. Viewer mode disables mutation controls and omits operator-only mood/truth. Fetch inspector/portfolio with watermarks; stale request responses cannot replace a newer selection. All generated strings render as escaped text. Keyboard shortcuts ignore focused input; modals trap/restore focus, support Escape, and have labelled controls; canvas has a keyboard-accessible agent/place list.

Speed options come from backend/profile:600× disabled on60× Mac, not falsely advertised. Profile maximum/requested/effective speed are distinct. Browser never chooses another language after genesis.

HUD counter semantics are explicit: living population, mood histogram mode, sum of **living** held knowledge records, active hazard count, accessible edible rations (grain shown separately), treasury in Taler converted from pfennig, active-worshipper share. No ambiguous `faithOrApprovalPct` meaning or operator-selectable counters without a settings contract. Reduced motion disables camera ease/bob; graphics quality is a choice, not simulation behavior.
