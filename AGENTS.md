# AGENTS.md

1. Tests first: failing test before code (`bun test`, Playwright).
2. Green before commit: all tests pass; no skipped/disabled.
3. Every decision in `docs/` same change; new `A<n>` in `docs/02 §2.4`; follow `docs/14 §14.9`.
4. Board task first: https://github.com/orgs/marx-org/projects/2
5. Every task has Acceptance criteria; verify all before closing.
6. Board tasks = real repo issues on board; all issues on board; no draft/duplicate tasks.
7. Descriptions extensive: context + source/final-state doc references + scope + acceptance criteria; no re-investigation.
8. Parent task + ordered subtasks via parent/sub-issue + blocked-by dependencies.
9. Docs describe final state, not migration plan.
10. Docker Compose must be used for tests: rebuild affected services, then run test commands inside the Compose container (for example `docker compose run --rm backend -- bun test <file>`); host-only test runs are not sufficient.
11. Board movement is mandatory when processing a task: move its project card to `In progress` on start (and the parent card when work is underway), then to `Done` only after all acceptance criteria and Compose tests pass; never leave processed cards in `Backlog`.
12. Committing and pushing are mandatory before closing a task or moving its board card to `Done`; never mark `Done` with uncommitted or unpushed changes.
