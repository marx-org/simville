# Shared catalog (P0a skeleton)

Generated from docs by `bun shared/scripts/build-catalog.ts` and checked by `bun run lint:catalog` (`T-CONTRACT`).

- `action-defs.json`: one `ActionDef` per `ActionParamsMap` key (`schema`, `handler`, `questionKey`, `templateKey`, `phase`, `defaultParams`).
- `god-action-defs.json`: 28 reference + 6 v1.1 extension `GodActionDef` entries (`06 §6.5`, `16 §16.4`).
- `situations.json`: 30 situation builders (`19 §19.3`, including `JOB_OFFER` from `19 §19.5`).
- `templates.en.json` / `templates.pl.json`: canonical UI keys from `15 §15.2` plus action/question/God template keys.

Action/question template strings outside the canonical `15 §15.2` UI keys are **skeleton labels**, not authored Polish prose; full EN/PL prose and placeholders are delivered by the content/catalog tasks (`#3`, `#4`, `P4a`).
