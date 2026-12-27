# 22 — Final State

> Final Simville state after the full port from TheCity, excluding villager character rigs. This document describes the **target architecture and rules**, not migration steps.

## 22.1 Final topology

- Two application services: **React/Vite frontend** + **Bun/TypeScript backend**.
- Backend is the single source of truth; frontend renders authoritative state and sends intent commands.
- Villager characters remain a separate UBC approach tracked in **#41**; TheCity `people.ts` / `people-look.ts` are not copied.

## 22.2 Final backend state

| Area | Final modules | Owning docs |
| --- | --- | --- |
| Core | `sim`, `world`, housing, movement | [03](03-backend-simulation-core.md), [18](18-time-calendar-and-scheduling.md) |
| Economy / transport / land / knowledge / development | `economy`, `smithy`, `transport`, `land`, `knowledge`, `wissensbaum`, `entwicklung` | [20](20-economy-and-labor.md), [21](21-hidden-laws-and-hypothesis-engine.md), [06](06-world-systems.md) |
| Society / lifecycle / civic / fate / guilds / higher being | `life`, `drama`, `gilden`, `wesen`, `figures`, `seelen`, `geld` | [04](04-agent-model.md), [05](05-knowledge-and-culture.md), [06](06-world-systems.md) |
| AI layer | decision / dialogue / writing clients, prompts, budgets, fallbacks, capture + distillation | [07](07-inference-layer.md) |
| Persistence / publications / tools | saves, newspaper, chronicle, monthly/yearly reports, Discord daily, screenshot/test/probe tools | [08](08-data-model.md), [11](11-deployment-and-operations.md) |

## 22.3 Final frontend state

| Area | Final modules | Owning docs |
| --- | --- | --- |
| React UI | person/house/overview/chronicle/newspaper/report panels, search, EN/PL, operator controls | [10](10-frontend-design.md), [15](15-internationalization.md) |
| 3D non-character graphics | `World3D`, terrain, buildings/models, props, sky, water, effects, overlay, camera, quality, textures/fonts | [17](17-graphics-design.md) |
| Characters | UBC rigs + animation library / procedural / hybrid modes; separate queue **#41** | [17 §17.3](17-graphics-design.md#villager-rigs-and-animation-quaternius-universal-base-characters) |

## 22.4 Final rules

- Authoritative backend; rules/templates fallback when models fail.
- Local-only; no runtime CDN assets.
- WebGL2 baseline; optional WebGPU remains gated.
- Immutable creation-time EN/PL run language.
- TheCity protocol is adapted directly in the backend; tile coordinates are converted affinely to `Point2` metres at the API boundary, with no separate frontend adapter layer ([09 §9.11](09-api-contract.md#911-thecity-protocol-adaptation-contract)).
- Housing core rules derive capacity/tier and enforce repair/repaint/extension preconditions in `backend/src/sim/housing.ts` ([06 §6.2](06-world-systems.md#62-houses-and-visual-state)).
- Economy core maps production recipes/fields onto existing catalogs; knowledge tree, transport, land and development are backend-authoritative ([20](20-economy-and-labor.md), [21](21-hidden-laws-and-hypothesis-engine.md), [06](06-world-systems.md)).
- Society core includes lifecycle, council, hazards, higher being, guilds and money in `backend/src/sim`; trace tests: `backend/test/society-core.test.ts` ([04](04-agent-model.md), [05 §5.4](05-knowledge-and-culture.md#54-faith-and-the-higher-being), [06](06-world-systems.md)).
- AI layer uses non-blocking deadlines, rules/templates fallback, local JSONL capture (1 GB cap) and capability-slot distillation; trace tests: `backend/test/ai-core.test.ts` ([07](07-inference-layer.md), [18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)).
- Persistence/backups are atomic; weekly/monthly/yearly reports, bounded Discord digest and copy-only local tool guards live in `backend/src/ops`; trace tests: `backend/test/operations-core.test.ts` ([08](08-data-model.md), [11 §11.5](11-deployment-and-operations.md#115-backup-and-recovery), [05 §5.5](05-knowledge-and-culture.md#55-chronicle-and-weekly-newspaper)).
- React UI wires ranked search, Bearer/WS-auth operator controls and live portfolio/newspaper/report read models into `App.tsx`; frontend tests and `frontend:build` run in Compose; trace tests: `frontend/test/ui-core.test.ts`, `frontend/test/rest-client.test.ts`, `backend/test/read-models.test.ts` ([10](10-frontend-design.md), [09 §9.2](09-api-contract.md#92-rest-endpoints)).
- Non-character effects/overlay use tier budgets with character-asset exclusion and are wired into `SceneView.tsx`; TheCity procedural building factories render via `frontend/src/scene/thecity/` using a metre↔tile adapter; diorama heightfield, gradient sky dome and canvas click-picking with follow are wired; trace tests: `frontend/test/diorama-effects.test.ts`, `frontend/test/thecity-buildings.test.ts`, `frontend/test/diorama-terrain.test.ts` ([17 §17.7/17.11](17-graphics-design.md#1711-final-non-character-graphics-state)).
- No villager character code inside the non-character graphics port.

## 22.5 Board-task traceability

| Board issue | Final-state owning docs |
| --- | --- |
| #50 Backend core | [03](03-backend-simulation-core.md), [18](18-time-calendar-and-scheduling.md) |
| #51 Economy / transport / land / knowledge / development | [20](20-economy-and-labor.md), [21](21-hidden-laws-and-hypothesis-engine.md), [06](06-world-systems.md) |
| #52 Migration scope + protocol adapter | [02](02-architecture.md), [09](09-api-contract.md) |
| #53 Persistence / publications / Discord / tools | [08](08-data-model.md), [11](11-deployment-and-operations.md) |
| #54 Docs + acceptance verification | [13](13-testing-and-validation.md), [14](14-roadmap-and-open-questions.md) |
| #55 AI layer + capture/distillation | [07](07-inference-layer.md) |
| #56 3D non-character graphics + assets | [17](17-graphics-design.md) |
| #57 React UI / panels / search / i18n / operator controls | [10](10-frontend-design.md), [15](15-internationalization.md) |
| #58 Society / lifecycle / civic / fate / guilds / higher being | [04](04-agent-model.md), [05](05-knowledge-and-culture.md), [06](06-world-systems.md) |
