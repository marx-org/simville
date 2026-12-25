# 16 — Video Walkthrough and UI Reference

## 16.1 Source asset

| Property | Value |
| --- | --- |
| File | `Aneselem uAneselem - Reddit.mp4` (in project root) |
| Duration | 137.07 s (2:17) |
| Video | H.264, 1920×1080, 30 fps, 4,112 frames, ~4.77 Mbps |
| Audio | AAC, effectively silent (mean −91 dB, max −90.3 dB) — muted screen recording |
| Content | Live walkthrough of the German-language TheCity UI on **Summer, Day 159, Year 9**, sim clock 14:31 → 16:16 |

Observed UI is separated from interpretation. Clock advances105 sim minutes/137 wall seconds≈.77 min/s; the design **chooses**1 min/s as a rounded base, not an exact source measurement. Spring day86 and summer day159 are compatible with, but do **not prove**,90-day seasons/360-day years; those are explicit design choices in [18](18-time-calendar-and-scheduling.md). German quotes are source references; EN/PL run language is fixed at creation ([15](15-internationalization.md)).

## 16.2 Timeline

| Time | Action shown |
| --- | --- |
| 00:00–00:08 | Zoomed-out village overview: river, roads, fields, church, altar glow at forest edge, square with striped market stalls, `Chronik des Dorfes 158`, top bar `14:31 · Sommer · Tag 159 · Jahr 9`, `138`, `heiter`, `9 731`, `X 15`, `25.905`, `30.244`, `59%` |
| 00:08–00:40 | Camera zooms into market square; ~10 simultaneous parchment speech bubbles with gossip, barter, superstition, and well-race chatter; a **Fest** (village festival) starts, garlands appear on 25 houses, Chronik grows 158 → 159 → 161 |
| 00:40–00:52 | Click on **Veit Haberkorn** → right-side character portfolio on `Jetzt` tab (`Gaukler · 39 Jahre`, quote `"rennt um den Brunnen"`) |
| 00:52–01:28 | **Gott-Modus** panel opens on right; interventions and their ripples observed while bubbles and chronicle keep updating |
| 01:28–01:44 | Click **Gasthaus Zum Krug** → venue inspector with occupants, timed indoor conversations, and passers-by |
| 01:44–01:52 | Click **Haus Kranz** → house inspector with residents, rank (`Stufe 4 - Stadthaus`, `2/4 Plätze`), house history and repaint log |
| 01:52–02:17 | Low-angle tilted close-ups of half-timbered houses with soft background blur, then zoom-out with **Schmelzofen der Schmiede** inspector showing stock, recipe, and smiths; ends on full village view |

## 16.3 Top bar (live values across the recording)

`TheCity` · clock `14:31…16:16` · `Sommer · Tag 159 · Jahr 9` · **Pause + Play** · speed pills **1× (active), 10×, 60×, 600×** · `138` (population) · `heiter` (mood + smiley) · `9 731` (knowledge/chronicle counter) · `X 15` (event/badge counter) · `25.905` (food stock) · `30.244` (coin) · `59%` (faith/approval) · camera preset `hoch ▾` · `Zeitung` (red dot) · `Berichte` · `Übersicht` · `Gott-Modus` (red dot).

> Interpretation note: exact semantics of `9 731` and `X 15` are not printed in the video; model them as operator-selectable counters over knowledge/chronicle events.

## 16.4 God Mode — exact action catalog observed (28 actions)

Right-side dark-wood panel with two columns per section. Count: Nature & Village 7 + Fate 10 + Special Figures 4 + Angel & Demon 4 + Knowledge 3 = **28** (earlier drafts said 24). Pause/speed are top-bar controls, not panel actions.

| Section | Left column | Right column |
| --- | --- | --- |
| **NATUR & DORF** | `Misserate` (crop failure), `Unwetter` (bad weather), `Seuche` (plague), `Geldbuße` (fine) | `Fremder` (stranger), `Fest` (festival), `Neuer Pfarrer` (new pastor) |
| **SCHICKSAL** | `Brand` (fire), `Wölfe` (wolves), `Händlerzug` (merchant caravan), `Wanderprediger` (itinerant preacher), `Diebstahl` (theft) | `Hochwasser` (flood), `Kind verloren` (lost child), `Steuererheber` (tax collector), `Erbschaft` (inheritance), `Dorfrat` (village council) |
| **BESONDERE FIGUREN** | `Gaukler` (juggler), `Rechenmeister` (reckoner/mathematician) | `Philosoph`, `Sterndeuterin` (astrologer) |
| **ENGEL & DAMON** | `Rafael senden`, `Rafael wirkt` | `Bartmäus senden`, `Bartmäus flüstert` |
| **DAS WISSEN** | `Wesen erwecken` (awaken the being), `Wesen schwächen` | `Wesen stärken` |

This confirms design details: angel = **Rafael**, demon = **Bartmäus**, each with *send* and *act/whisper* variants (mood push, not direct world mutation — matching OP's comment), and the higher being ("Wesen") can be awakened/strengthened/weakened directly by the operator.

## 16.5 Character portfolio (observed: Veit Haberkorn)

Right-side sheet, same layout as the Cäcilia Wolf reference image, with live values:

- `Veit Haberkorn` · `Gaukler · 39 Jahre` · portrait + status dot · focus (eye) + close (×)
- Tabs `Jetzt` / `Wesen` / `Wissen` / `Leben`
- Quote `"rennt um den Brunnen"`; chip `arbeitet`; mood icon `fühlt Ruhe`; `Stimmung` green bar
- Gold achievement chip `★ Gekrönt: Wirtshaus…` (crowned/recognized at tavern)
- `Anhänger: 46 · Gegner: 11` (followers vs opponents — explicit counts, not just name chips)
- `Licht` / `Schatten` bars
- Item chip `trägt einen Glücksbringer`
- `BEDÜRFNISSE`: Hunger 54, Energie 52, Einsamkeit 9, Wissensdurst 8, Langeweile 2, Gewissen 7

**Design delta:** portfolio needs both the affiliation *name chips* (Cäcilia screenshot) and aggregate `Anhänger / Gegner` counts (Veit video), plus achievement/crown badges. Values fluctuate live with events (e.g., Veit's `Gewissen 7` after years of pranks, `Langeweile 2` during the festival).

## 16.6 Building, venue, and workshop inspectors

Three distinct right-side inspector variants appear when clicking a world object:

### Venue — `Gasthaus Zum Krug` (`Gasthaus · 1 Bewohner · 1 innen`)
- Occupancy + `Stimmung: heiter` bar + patron count
- `GEBÄUDE DRINNEN`: `Emma Berger, Wirtin, 64` — `arbeitet · zapft Bier und kocht` + compact need bars
- `GESPRÄCHE DRINNEN`: reverse-chronological timed log (`Sebastian Riedl 20:25 „Grüß dich, Severin"`, `Hermann Schmidt 19:58`, `Veronika Moser 19:22`, `Bartmäus 18:06`, `Maria Haller 17:28` …)
- `BEWOHNER (UNTERWEGS)`: `Bartmäus, Wanderhändler, 63` — `redet · draußen · unterhält sich mit Anton` + need bars

### House — `Haus Kranz` (`Wohnhaus · 2 Bewohner · 0 drinnen`)
- `Gerade ist niemand drinnen.`
- `GESPRÄCHE DRINNEN` (timed), `BEWOHNER` with current activity/location/chat partner
- `Stufe 4 - Stadthaus`, `2/4 Plätze`
- `HAUSGESCHICHTE`: `Familie Kranz`, `Erbaut vor Beginn der Chronik`, `Art: wohlhabend, zweistöckig`, `Zeichen: Waage (Händler)`, `Schmuck: Festgirlanden`, `Zustand: sehr gut`, plus dated repaint history (`J9 T111 Fensterläden und Tür frisch gestrichen`, `J9 T73`, `J8 T222`, `J8 T137`, `J8 T11`)

### Workshop — `Schmelzofen der Schmiede` (`Schmelzofen der Schmiede · 1 bei der Arbeit`)
- `Gerade: Der Ofen ist kalt`
- `Vorrat: 30 Erz · 46 Holzkohle · 12 Eisen`
- `Rezept: 2 Erz + 2 Holzkohle ergaben 1 Eisen`
- `ARBEITER`: `Hermann Huber, Schmied · unterwegs`, `Benedikt Lang, Schmied · unterwegs · unterhält sich mit Emma`, `Michael Haller, Schmied · hier · eilt zum Fest auf den Dorfplatz`, `Lorenz Kranz, Schmied · unterwegs · feiert auf dem Dorfplatz`

**Design delta:** the backend must expose a unified `PlaceInspector` read model covering `venue`, `house`, and `workshop`, with occupancy, occupants, timed indoor conversations, passers-by, stock, recipe, worker status, and house history. Selected objects get a gold world-space outline; minimap shows the camera viewport rectangle.

## 16.7 World overlays and visual details

- **Household badges** float above houses: small round counters plus emotion/chat icons (e.g. `1 🙂`, `2 🙂💬`, `3 💬💬`), showing family size and being-in/out state at a glance.
- **Landmark labels**: dark-wood plaques with flame/sword icons and dynamic subtitles (`Rothiheiler wird geschichtet`, `Schmelzofen`, `Erzgrube`, `Gasthaus Zum Krug`).
- **Market square**: cobbled plaza with three striped-awning stalls (green/white, yellow/white), central well, fountain/clock tower.
- **Festival visuals**: colored garlands on ~25 houses, festival meal on the square; chronicle notes *"Zum Fest hängen an 25 Häusern bunte Girlanden"* and *"Festmahl auf dem Dorfplatz – wie vom Dorfrat beschlossen, zahlt die Kasse 159 Taler. Veit Haberkorn führt den Umzug an."*
- **Camera**: full orbit/pan/zoom plus **low-angle tilted close-up** with soft depth-of-field blur on distant scenery; detailed half-timbered facades, dormers, chimneys, balconies, lanterns, fences, and varied roof/wall colors per house.
- **Speech bubbles**: parchment, ~1–3 lines, small mood icon, anchored to individuals; up to ~10 visible simultaneously during crowded events.

## 16.8 Sample emergent dialogue observed (German, translated in EN/PL catalog)

- *"Ich glaube, was nützt und hält, das ist Zusammennähen hier im Dorf. Nicht Salz."* (folk remedy vs salt)
- *"Morgens saß Rähen auf dem Zaun, mittags brach der Pflug. Das ist kein Zufall."* (superstition about crows and plough)
- *"Mein Gewissen sagt mir: Wer Krähen verscheucht, der pflügt leichter. Probieren tu ich es."* (conscience + experiment)
- *"Quatsch. Wir teilen das Wasser, nicht den Platz. Ich warte, du holst auch."* (dispute over well)
- *"Dreimal bei uns reicht ein Pfennig für den Tag. Ich teile meinen Vorrat lieber."* (charity/economics)
- *"Hast du schon von Veits Rennen gehört? Franz Kern wurde auf Schultern getragen…"* (gossip spreading festival event)
- *"Aber die Girlanden! An jeden Haus hängen bunte Girlanden. Das muss schön sein…"* (festival reaction)
- *"Das Essen ist gut, aber Veit hat Veit. Er redet immer von Sternen und Wünschen, dabei soll der…"* (mystic vs rationalist tension)

Chronicle kinds observed: `Fest`, `Notiz`, `Streit` — matching [15-internationalization.md](15-internationalization.md) plus `Konrad Eichler hat Genugtuung: …` reputation notes.

## 16.9 Required design updates driven by the video

1. Add **28 God-mode actions** exactly as catalogued above (including `festival`, `crop_failure`, `fire`, `lost_child`, `tax_collector`, `inheritance`, `call_council`, `send_angel`/`angel_act`, `send_demon`/`demon_whisper`, `awaken_being`/`strengthen_being`/`weaken_being`).
2. Add unified **PlaceInspector** (`venue` / `house` / `workshop`) endpoint + UI panel.
3. Add **household badges** and **achievement/crown chips** + `Anhänger / Gegner` counts to the portfolio read model.
4. Add **festival system**: council-funded event, garlands on houses, square meal, parade, games/races with winners carried on shoulders, chronicle + gossip ripple.
5. Add **low-angle camera preset** and soft DOF to frontend rendering spec.
6. Use10 bubbles at medium tier,12 high,6 low; [17](17-graphics-design.md) is canonical. Low-tier performance exception is deliberate, not an inconsistent hard minimum.
