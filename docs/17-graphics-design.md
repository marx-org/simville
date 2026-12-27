# 17 — Graphics, Animation, and Rendering Architecture

> **Why a separate document.** [10-frontend-design.md](10-frontend-design.md) specifies *information architecture and UI* (top bar, portfolio, chronicle, God mode, camera shortcuts). [16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md) is the *observed reference*. This document covers the *rendering engineering*: asset pipeline, instancing, LOD, animation, WebGPU/WebGL2 portability, and adaptive performance. Target: ≥ 30 fps with 138+ agents on modest integrated GPUs. A 1,000-agent scene is a **rendering stress test only**; the simulation and inference budgets in [02](02-architecture.md) target ~130–150 agents and are not designed for 1,000.

## 17.1 Visual goals from the reference

Observed in the 137 s walkthrough: warm stylized medieval diorama, cobbled square with striped market stalls, winding river, crop fields, distinct houses with half-timber/purple/green facades, dormers, balconies, chimneys, glowing forest altar, crown/canopy trees, rocks, soft directional shadows, day/sun arc, festival garlands on ~25 houses, ~10 simultaneous parchment speech bubbles, household badges, gold selection outline, low-angle tilted close-ups with soft background blur.

Key aesthetic principles:
1. **Stylized, not photorealistic** — flat-ish PBR, saturated greens/browns, readable silhouettes from top-down and tilted angles.
2. **State-driven variation** — paint, tier, garlands, ribbons, decay, altar glow all come from `House`/`WorldState`, never hard-coded per building.
3. **Lively without heavy rigs** — motion comes from interpolated positions, shader bob/wind, lighting, particles, and bubbles. Near-tier villagers are the one exception: light CC0 humanoid rigs (Quaternius Universal Base Characters, [§17.3](#villager-rigs-and-animation-quaternius-universal-base-characters)).

## 17.2 Two-clock animation architecture

```
Backend tick (authoritative, 1× / 10× / 60× / 600×)
   └── WS delta frame (changed scalars + position/heading)
          └── Client normalized store ──> Interpolator (lerp / spring)
                 └── requestAnimationFrame (60 fps) ──> GPU instance buffers
```

| Layer | Rate | Technique |
| --- | --- | --- |
| Simulation state | step loop (1 sim minute) sampled ≤ 10 Hz by WS frames | Authoritative; ≤ 10× smooth, ≥ 60× snap positions to avoid smearing |
| Agent position/heading | 60 fps | Lerp between previous and next delta; shortest-angle slerp for heading |
| Walk cycle | 60 fps | Vertex shader / TSL bob + arm sway from velocity magnitude + per-instance phase seed |
| Emotion icon | 60 fps | Spring ease scale/color on shown-emotion billboard |
| Foliage / grass | 60 fps | Vertex-shader wind wave (world position + time); zero CPU cost |
| Sun / lighting | 60 fps | Sim clock → directional light angle, color temperature, shadow frustum |
| Particles | 60 fps | GPU point/instanced pool: smelter smoke, altar motes, festival confetti, rain/snow |
| Speech bubbles | event | HTML/CSS overlay; FIFO cap by quality tier6/10/12; high-speed skips stale turns but retains history |
| Camera | input | Damped orbit/pan/zoom, presets (`hoch`, `schräg`, `nah`), fly-to, optional DOF on high tier |

**Never** animate by polling HTTP or spawning per-agent JS objects each frame. Buffers are preallocated typed arrays; `setMatrixAt` writes into them; `instanceMatrix.needsUpdate = true` uploads once per frame.

## 17.3 Scalable villagers

```mermaid
flowchart LR
  S["AgentDelta stream<br/>pos, heading, velocity, emotion, paletteSeed"] --> I["Interpolator<br/>Float32Array matrices + colors"]
  I --> M["InstancedMesh parts<br/>body / head / hat / cloak / emotion billboard"]
  M --> G["Shader bob + sway<br/>per-instance phase attribute"]
  G --> LOD{"camera distance"}
  LOD -->|"far"| B["Billboard / colored dot"]
  LOD -->|"mid"| M
  LOD -->|"near / selected"| D["Detailed mesh with emote animation + gold ring"]
```

- **Instancing.** One `InstancedMesh` per body part/archetype. Three.js `InstancedMesh` shares geometry and material across instances and reduces draw calls; `setMatrixAt(i, matrix)` + `instanceMatrix.needsUpdate = true`, `setColorAt(i, color)` + `instanceColor.needsUpdate = true`, and `instanceMatrix.setUsage(THREE.DynamicDrawUsage)` for per-frame updates. 138 agents ≈ 6–10 draw calls, not 138 × 6.
- **Palette / identity.** Color derived from `portraitSeed` + profession via `setColorAt`; no unique material per villager. Hat/cloak variants = a few shared geometries reused across instances.
- **Animation.** Walk bob computed in shader from velocity + phase; idle sway when stationary. Only the selected/inspected agent upgrades to detailed LOD with skeletal emotes (talking, waving, ceremonies) — rig source and animation modes (library clips / procedural bones / hybrid): [subsection below](#villager-rigs-and-animation-quaternius-universal-base-characters).
- **LOD.** Three.js `THREE.LOD` with `addLevel(mesh, distance)`, or manual distance buckets into separate instanced pools. Far zoom-out collapses crowds into colored dots plus household badges so 1,000+ agents stay cheap.
- **Grounding.** Agents follow road/graph paths (A* or flow field) with local separation; heading comes from smoothed velocity, not raw target direction.

### Villager rigs and animation (Quaternius Universal Base Characters)

Villager bodies are not modeled from scratch: they use the **Quaternius Universal Base Characters** pack (<https://quaternius.com/packs/universalbasecharacters.html>, **CC0** — free for personal, educational and commercial use). Contents: 6 game-ready base models (superhero / regular / teen proportions, male + female), 20 mix-and-match hairstyles, customizable eye/skin color (source build), animation-optimized topology, ~13k triangles average, a humanoid rig that retargets in any engine, `.glTF`/`.FBX` formats. The pack contains **no baked animation clips** — it is built to pair with Quaternius's **Universal Animation Library** (<https://quaternius.com/packs/universalanimationlibrary.html>, CC0): 120+ clips on the same universal humanoid rig — 8-direction locomotion, walk/jog/sprint, sit, crawl, swim, death, combat, emotes — exported with and without root motion. Animation is therefore entirely code-driven, in one of three modes:

| Mode | Assets loaded | Technique | Typical use |
| --- | --- | --- | --- |
| A — library clips | UBC model glTF + animation-library glTF | `THREE.AnimationMixer` plays the library's `AnimationClip`s on the character skeleton | Default locomotion/emote repertoire |
| B — procedural bones | UBC model only | Per-frame bone rotations in the render loop (sine waves; optional IK) | Lightweight figurine motion, zero extra assets |
| C — hybrid | Both | Base clip via mixer, then per-frame per-bone overrides | Selected/inspected agents, prop-holding, look-at |

**Mode A — pre-made clips (easiest).** Load both glTFs, take the clips from the library file, play them on the character's skeleton:

```ts
const villager = await loader.loadAsync(`${assetBase}/characters/villager.glb`);   // UBC model
const lib = await loader.loadAsync(`${assetBase}/characters/universal-anims.glb`); // clip source
const mixer = new THREE.AnimationMixer(villager.scene);
const walk = mixer.clipAction(THREE.AnimationClip.findByName(lib.animations, 'Walk')!); // clip names from library file
walk.play();
// render loop: mixer.update(deltaSeconds); one mixer per animated character
```

Clips bind to bones by track name. Both packs share the universal humanoid rig convention, so library clips apply to UBC skeletons directly; if a track name mismatches, remap the clip's track names before `clipAction()`. State changes cross-fade (`crossFadeTo`, action weights). `mixer.timeScale` can follow sim speed, but ≥60× snaps positions anyway ([18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)), so clips at high speed are decorative only.

**Mode B — procedural bones.** The rigged skeleton ships inside the loaded glTF. Grab individual bones by name (hips, spine, head, shoulders, arms, legs — exact names from the loaded rig) via `mesh.skeleton.getBoneByName(name)` or `mesh.skeleton.bones`, and rotate them every frame in the render loop: sine waves for walking, breathing, waving, nodding; `CCDIKSolver` for reach/hold poses. No extra animation file — ideal for small stylized figurines.

**Mode C — hybrid.** Play a base idle/walk clip through the mixer, then override specific bones after `mixer.update()` each frame — head looks at a target, right arm holds a staff/tool, gesture emotes on top of locomotion via additive blending (`AdditiveAnimationBlendMode`).

**Budget rules (preserve the §17.3 targets):**

- **Skeletal animation is near/selected tier only.** Far/mid crowd stays instanced primitives + shader bob + billboards: 138 full rigs ≈ 1.8 M triangles and one draw call per skinned mesh, which is exactly what the instanced path avoids.
- **Parse once, clone.** Each UBC glTF is parsed once; villagers spawn via `SkeletonUtils.clone`. Hairstyle/colour variants are mesh/material swaps on the clone, not new files. Mixers update inside the existing `requestAnimationFrame` loop; no per-frame allocations.
- **Local, pinned, CC0.** Files download once, commit under `frontend/public/characters/`, and are pinned in the asset manifest (`AssetEntry.license = "CC0"`, provenance quaternius.com); runtime never fetches from a CDN (§17.10 rule).

## 17.4 Scalable buildings and props

### Modular kit-of-parts

| Category | Modules | State driver |
| --- | --- | --- |
| Structure | foundation, 1–3 wall levels, half-timber trim, stairs | `House.level`, `House.tier` (`Stufe 4 - Stadthaus`) |
| Roof | gable/hip, dormer, chimney, roof color | `House.level`, `paint` |
| Facade | plaster/wood/brick palettes, balcony, shopfront, sign | `House.paint`, `trade_sign` (`Waage (Händler)`) |
| Transient | wedding garlands, festival garlands, black death ribbon, ash ring, decay decals | `weddingDecorUntilTick`, `festival`, `deathRibbonUntilTick`, `ashRing`, `decay` |
| Venues | church, tavern (`Gasthaus Zum Krug`), smelter (`Schmelzofen`), mine (`Erzgrube`), altar | `Place.kind` |

Each house is assembled at build/load time from shared module geometries and one **texture atlas + material palette**. Changing state toggles a module or swaps a material color — no full geometry rebuild. Repeated modules (fences, lanterns, window frames, trees, rocks, crop rows) use `InstancedMesh`. Distant houses switch to a 2-mesh silhouette via `THREE.LOD`.

### Asset pipeline

1. **Model in Blender** (modular kit, origin at ground center, consistent scale, baked vertex colors/AO where useful). Villager characters are the exception: use the Quaternius Universal Base Characters pack + Universal Animation Library (§17.3), not bespoke models.
2. **Export glTF/GLB** once. Compress geometry with Draco (`KHR_draco_mesh_compression`) via `GLTFLoader.setDRACOLoader`.
3. **Compress textures with KTX2/Basis** (`toktx` / `basisu`), loaded via `GLTFLoader.setKTX2Loader` + `KTX2Loader.detectSupport(renderer)` so one file set transcodes to each GPU's native compressed format (BC7/BC3, ASTC, ETC2) at runtime.
4. **Generate tileable textures with FLUX** offline (as in original build), bake into atlases; commit static files under `frontend/public/textures/`. Never run FLUX during simulation.
5. **Budget:** ≤ 150 draw calls, ≤ 30 MB compressed asset download (local box, so mostly a VRAM concern), ≤ 512 MB GPU texture memory on low tier.

## 17.5 Portability: WebGL2 baseline with optional WebGPU

**v1 baseline: Three.js `WebGLRenderer` (WebGL2)**, matching the source stack and the most mature code path. `WebGPURenderer` (`import * as THREE from 'three/webgpu'`) is an **optional experimental path** behind a feature flag (`?gpu=1` / setting): it targets WebGPU and, when WebGPU is unavailable, falls back to a WebGL 2 backend (`forceWebGL: true` pins it; checked in the three.js source). That fallback is a separate implementation (`WebGLBackend` inside `WebGPURenderer`) from the classic `WebGLRenderer`, so v1 keeps the classic renderer as the default and treats WebGPU as opt-in until it passes the same performance gates. Initialization is async (`await renderer.init()` or `setAnimationLoop`). Classic `Mesh*Material`s map to node-material equivalents automatically; **TSL** can be adopted incrementally and transpiles to WGSL or GLSL.

All renderer access goes through `createRenderer()` so the choice stays isolated to one module (engine swaps such as Babylon.js would also stay behind it). The prototype in [`prototype/`](../prototype/README.md) exercises the `WebGPURenderer` path with a `?webgl=1` toggle; the production client starts on WebGL2 and exposes WebGPU as a setting once it passes the same performance gates.

Boot capability detection:
- `KTX2Loader.detectSupport(renderer)` → compressed texture transcode target.
- `renderer.capabilities.maxTextureSize`, `navigator.deviceMemory`, `hardwareConcurrency` → initial quality tier.
- WebGPU available **and** flag on → `WebGPURenderer`; otherwise `WebGLRenderer`.

> Hardware independence means portable code/graceful quality reduction, **not guaranteed30fps on every GPU**. Acceptance names a measured reference GPU/resolution.

## 17.6 Adaptive quality governor

| Tier | Pixel ratio | Shadows | Foliage/particles | DOF / bloom | LOD distance | Bubble cap |
| --- | --- | --- | --- | --- | --- | --- |
| `low` | ≤ 1.0 | off or 512px | 25% | off | short | 6 |
| `medium` | ≤ 1.25 | 1024px | 60% | off | medium | 10 |
| `high` | ≤ 1.75 | 2048px | 100% | on (subtle bokeh) | long | 12 |
| `auto` | starts from capability probe | steps down/up on EMA frame time > 26 ms / < 16 ms for 3 s | | | | Bubble cap per tier is the single source for all docs |

- Frame-time EMA over ~60 frames; hysteresis prevents oscillation.
- Manual override in settings (`auto | low | medium | high`) + `forceWebGL` debug toggle.
- Renderer abstraction (`createRenderer()`) keeps future engine swaps (e.g. Babylon.js WebGPU/WGSL + WebGL2) isolated to one module; default stays Three.js to match the original stack.

## 17.7 Performance budget and instrumentation

| Metric | Target | Countermeasure if exceeded |
| --- | --- | --- |
| Frame time | ≤ 33 ms (≥ 30 fps) on integrated GPU | Quality governor steps down |
| Draw calls | ≤ 150 | Merge modules, instance repeated props, atlas textures |
| Instanced updates | 138 × 6 matrices/frame ≈ 828 `setMatrixAt` calls | Typed arrays, no per-frame allocations |
| GPU memory | ≤ 512 MB (low), ≤ 1.5 GB (high) | KTX2 compression, lower shadow map, LOD |
| Network | ≤ 16 KB per delta frame; snapshot on connect/resync | Compact binary option for positions if needed |
| Visible speech bubbles | ≤ 10–12 | FIFO + distance cull |

Expose `renderer.info` (draw calls, triangles, textures) in `Übersicht` debug view plus frame-time EMA and active backend (`webgpu` / `webgl2`).

## 17.8 Collision and navigation (2D analytic, not mesh colliders)

Villagers in both the reference video and the naive prototype walk straight through houses, stalls, wells, trees, and each other. **Do not use triangle/mesh-vs-mesh colliders**: 138 agents × ~50 multi-part buildings is wasteful and roof/geometry detail above head height is irrelevant.

The responsibilities are split between backend and client ([18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)):

| Concern | Owner | Technique |
| --- | --- | --- |
| Not entering buildings, trees, rocks, wells, river | **Backend (authoritative)** | A* paths over a 1–2 m walkability grid with footprints inflated by the villager radius (0.28 m) + 0.5 m clearance; paths are valid by construction, so **no per-step collision test** is needed and tunneling is impossible at any speed |
| Agent–agent separation, wall sliding, smooth bunching | **Client (cosmetic)** | Uniform spatial hash (cell ≈ 4 m), circle-vs-circle push-out, velocity projection onto wall tangent, re-resolve against static colliders so separation cannot push an agent through a wall; displacement is kept small and fades back to the authoritative position |
| Debug overlay | Client | Wireframes: green static boxes/circles, cyan props; toggle `C` / `Colliders` button |

Shared **versioned** layout drives renderer/grid/colliders. Rotation-aware footprints, doorway anchors, bridge width and prop seeds are in the same data; version mismatch resyncs. Grid marks any cell intersecting an inflated footprint blocked. A* forbids diagonal corner cutting; every final waypoint segment gets a swept-circle clearance validation. Grid centers alone are not proof of collision-free segments.

| Layer | Shape | Derived from |
| --- | --- | --- |
| Buildings / stalls | AABB footprints + 0.18 m margin | `PlaceDef.x, z, w, h`; fixed well + market stalls |
| Trees / rocks | Circles (`0.34 × scale`, `0.72 × scale`) | `generateProps()` (shared by renderer, backend grid, and client colliders) |
| River / world edge | Analytic boundary `riverCenterX(z) ± 3.6`, bridge at `abs(z) < 3.2` | Same spline as terrain mesh |
| Villagers | Circles, radius 0.28 m | `AgentDelta` |
| Triggers | Non-solid box/circle zones | tavern/church interiors, market, altar, flood zones |

Client cost: ~3–8 analytic tests per agent per frame, well under 1 ms for 138 agents, no GPU cost. Reference implementation of the client-side resolver: `prototype/src/collision.ts` + `prototype/src/layout.ts`. At ≥ 60× the client skips separation and snaps to authoritative positions.

**Interior occupancy is logical**, not a path through a solid building: authoritative agent arrives at an exterior door anchor, enters a bounded interior slot and is hidden in outdoor rendering; its physical anchor remains outside the footprint. Exiting releases slot and resumes from door. No rendered indoor avatar path is required in v1. Triggers sit at entrances; inspector lists interior occupants from occupancy state, not arbitrary circles intersecting houses.

Client interpolation follows transmitted path segments/progress, not a straight chord between samples across a corner. Any cosmetic separation is capped .5m and projected back to valid clearance; at60× snap only to already valid authoritative positions. On geometry change, validate current positions/new anchors and paths before acceptance; occupied/blocked placement rejects `SITE_BUSY`, then invalidate all affected destination caches. Extensions cannot appear around a walking agent. Client simulation remains cosmetic and never authorizes occupancy/resources.

### Renderer portability boundary

`createRenderer()` alone is not complete portability: custom walking/wind shaders, selection outline, postprocessing/DOF and compressed-loader capability probes also need backend-specific adapters. Classic WebGL custom shaders/onBeforeCompile and postprocessing are **not** drop-in WebGPURenderer features; the optional path needs node-material/TSL equivalents and independent initialization/capability checks. v1 acceptance requires only classic WebGL2; optional WebGPU remains disabled unless parity tests pass. If WebGL2/context creation fails, show unsupported-browser/error state rather than promise a guaranteed30fps floor. Context loss pauses rendering, not simulation, and rebuilds buffers/assets on restore.

House-module draw calls must be counted across the whole village: merge static modules/material groups and instance repeatable modules, not one draw per window. Quality budgets include geometry, shadow maps, render targets/DOF, texture caches and decoder workers. Measure30fps on a named integrated-GPU reference machine/resolution; adaptive quality reduces work but cannot guarantee30fps on every machine. Bundle decoder/transcoder/font assets locally to preserve no-egress.

Production layout is a versioned authored `data/layout.json`: IDs/kinds, x/z/rotation/footprint, door anchors, capacity, road/bridge/river shapes, prop seeds, fields/resource zones and safe spawn points. Genesis seed varies permitted props/palettes, not arbitrary overlapping footprints. Defaults:60 houses,48 plots; tavern20/church40/smelter4/forge4/kiln4/bakery4/mine6/market50/assembly120 interior slots. House4/6/8 by level; plot reserved to one harvest/sow operation (tending helpers may assist). Reject layout if any required venue/spawn/plot is unreachable or crosses static clearance. This is production data to implement, not a claim the standalone prototype already has it.

Riverbank bathing uses exterior safe triggers; some house yards provide stable-door placement anchors without requiring livestock simulation. Well/market source-story tests use the same layout anchors/reserves as ordinary actions, not invisible test-only buildings.

## 17.10 Exact starter layout and asset contracts

Starter layout v1 is a deterministic **generator contract**, not a missing artist-authored file that developers must guess. Terrain flat y=0, bounds[-100,100] metres both axes; grid2m (100×100 cells), agents radius.28/clearance.5, collider extra margin.18. IDs/coordinates are stable; seed varies permitted props/palette, never moves required sites into unsafe geometry. Terrain/roads/fields are non-solid; building/stall/well/tree/rock footprints solid; interiors logical at exterior anchors.

**Homes:** h001..h060, x columns[-80,-64,-48,-32,-16,16,32,48,64,80], z rows[-40,-24,-8,8,24,40], row-major z then x. Level1 footprint8×6, level2 10×6, level3 10×8; north exterior door at(x,z+depth/2+1.5), initial level1/capacity4. Initial paint cycles timber/ochre/lime/red from seed offset; no indistinguishable palette. Families f001..f050 occupy same-numbered houses. Yard stable-door anchor at(x+6,z+5) for every fifth house; validate against updated footprints before ritual use.

**Fields:** p001..p048 row-major, x[-84,-70,-56,-42,-28,-14,14,28,42,56,70,84], z[-88,-76,-64,-52], footprint10×8/non-solid, anchor centre. Roads4m wide: vertical x[-88,-72,-56,-40,-24,-8,8,24,40,56,72,88] from z−48 to48; horizontal z[-48,-32,-16,0,16,32,48] on each bank, only z0 connects through bridge. River piecewise-linear centre points(0,−100),(2,−50),(−1,0),(1,50),(0,100), halfwidth3.6; bridge rectangle x[-6,6]/z[-3.2,3.2]. No sinusoid/renderer-specific curve changes authoritative banks. Bridge overrides river mask only within its safe footprint.

| ID/kind | Centre | Footprint/capacity | Anchor |
| --- | --- | --- | --- |
| council/council_hall |(−16,64)|12×10/120|(−16,57.5)|
| market/market |(16,64)|16×14 non-solid/50|(16,68)|
| tavern/tavern |(40,64)|12×10/20|(40,57.5)|
| church/church |(−40,64)|12×12/40|(−40,56.5)|
| bakery/bakery |(64,64)|10×8/4|(64,58.5)|
| forge/forge |(−64,64)|10×8/4|(−64,58.5)|
| smelter/smelter |(−84,64)|8×8/4|(−84,58.5)|
| kiln/kiln |(−84,82)|6×6/4|(−84,77.5)|
| mine/mine |(−64,84)|10×10/6|(−64,77.5)|
| healer/clinic |(40,84)|8×8/4|(40,78.5)|
| meadow/meadow |(−20,84)|18×12 non-solid/20|(−20,84)|
| forest/forest |(64,84)|28×20 non-solid/20|(64,74)|
| edge/forest_edge |(48,76)|8×4 non-solid/20|(48,76)|
| altar/altar |(0,84)|radius1/non-solid trigger/20|(0,81.5)|
| bank/riverbank |(7,24)|4×8 non-solid/10|(7,24)|
| shelter/shelter |(−40,84)|12×8 non-solid safe camp/200|(−40,84)|

Well radius.8 at(16,64)/sample anchor(16,67); stalls3×2 at(10,60),(16,60),(22,60), props in non-solid market zone. Healer is a clinic/venue inspector, not a61st House with missing state. Altar site exists before construction, no glow/oracle/wish before eligibility. Patrol route bridge(−8,0)/(8,0)/market/church and return uses grid paths, not building-cutting chords.

Generate128 trees/32 rocks from separate seeded prop streams, radius .34/.72×scale (scale.8..1.2). Candidate coordinates quantized2m, reject inside river/fields/buildings/roads expanded2m, any required anchor expanded2m, or another solid prop expanded agent clearance.≤32 attempts/prop; omit an optional prop if exhausted, report omission. Verify connectivity from bridge to every home/service/plot/safe-bank anchor; failure GENESIS_INVALID. Optional omission cannot silently remove a required site. Geometry revision increments once per accepted house/altar change; rebuild/invalidate affected paths before movement.

<!-- contract:layout -->
```ts
interface LayoutDef {
  version: 1; bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  gridMetres: 2; agentRadius: number; clearance: number;
  places: { id: PlaceId; kind: PlaceKind; position: Point2; width: number; depth: number;
    rotation: number; capacity: number; anchor: Point2; solid: boolean }[];
  river: { centre: Point2[]; halfWidth: number };
  bridges: { minX: number; maxX: number; minZ: number; maxZ: number }[];
  roads: { points: Point2[]; width: number }[];
  props: { id: string; kind: 'tree' | 'rock' | 'well' | 'stall'; position: Point2; radius: number; width: number; depth: number }[];
  stableDoorAnchors: Record<HouseId, Point2>; patrolRoutes: Record<string, Point2[]>;
}
interface AssetEntry { id: string; kind: 'model' | 'texture' | 'font' | 'decoder'; path: string; sha256: string; bytes: number; license: string; provenance: string }
```

Asset IDs required: house-level1/2/3, church/tavern/workshop modules, villager body/head/hat/cloak (instanced crowd parts), villager UBC base models + hairstyle variants + universal animation library glTF (CC0, quaternius.com), tree/rock/stall/well, terrain/roof/wood/stone/parchment atlases, Latin-Extended UI fonts, local decoder/transcoder. P0 uses procedural primitive placeholders with **same footprints/anchors**, P4 adds art without changing rules. Asset manifest pins local paths/checksums/licenses; missing required assets show a local fallback/error, never CDN. Render record contains geometryRevision/seed/palette IDs, not GPU-dependent authoritative collision shapes.

## 17.9 Prototype

A runnable, self-contained prototype lives in [`prototype/`](../prototype/README.md). It demonstrates:
- `WebGPURenderer` with automatic WebGL2 fallback and `forceWebGL` toggle
- 138 instanced villagers with interpolated positions, per-frame bob + palette colors, **2D colliders + wall sliding + agent separation + substepping**
- Instanced trees/rocks/crops and modular houses with festival/death modifiers + LOD
- Day/night sun arc, altar glow, smoke particles, speech-bubble overlay
- Adaptive quality governor with live HUD readout and collider debug overlay (`C`)

Prototype uses synthetic local state, **not a verified implementation of the revised production protocol**. Production integration needs auth/snapshot/global epoch sequencing, paths/progress/occupancy, receipts/error states and renderer-material adaptation; it is not guaranteed by one adapter swap. Backend owns paths; client follows transmitted paths and applies cosmetic separation. Prototype files are unchanged by this documentation review.

## 17.11 Final non-character graphics state

Final scene includes `World3D`, terrain, buildings/models, props, sky, water, effects, overlay, camera, quality, textures/fonts. Villager characters remain a separate UBC approach tracked in **#41**; no TheCity `people.ts` / `people-look.ts` code is copied. See [22-final-state.md](22-final-state.md).

Non-character effects/overlay implementation: `frontend/src/scene/effects-overlay.ts` (quality-tier particle/effect budgets, priority-capped bubble overlay, seasonal sky/water lighting, character-asset exclusion), wired into `frontend/src/SceneView.tsx` (fog/exposure, shadow budget, `.bubble-layer` speech overlay) and `frontend/src/style.css`; trace tests: `frontend/test/diorama-effects.test.ts` and `frontend/test/graphics.test.ts`. Direct TheCity building port: `frontend/src/scene/thecity/` (`buildings.ts`, `models/*`, `adapt-layout.ts`); primitive boxes hidden via `BuildingsRenderer.setPrimitiveBuildingsVisible(false)` while instanced trees/rocks/crops remain. First headless-Chromium measure at 1280×720: 121 fps / 320 draw calls; draw-call reduction and named M1 baseline remain open (#56). Trace test: `frontend/test/thecity-buildings.test.ts`.

Diorama ground/sky/picking: `frontend/src/scene/terrain-height.ts` (flat core, carved river, outer hills, vertex colours), gradient sky dome in `frontend/src/scene/atmosphere.ts` (`skyColors`), villager satchel/lean + `VillagerRenderer.pickAt`, and `SceneView` click raycast with selection follow. Trace test: `frontend/test/diorama-terrain.test.ts`.

Measured perf baseline recorded in `frontend/src/scene/instrumentation.ts` (`NAMED_BASELINE`: Apple M1 16GB, 1920x1080, DPR1, low WebGL2, 30 fps, 140 villagers + 2 visitors, 33 ms frame budget).
