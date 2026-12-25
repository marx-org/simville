# AGENTS.md — Development Rules

These rules apply to all development work in this repository. The design docs in `docs/` are the specification; see `docs/README.md` for the document map and `docs/14 §14.9` for the change policy.

## 1. Write tests first

Always write tests **before** changing any code. Add the test, confirm it fails for the expected reason, then implement the change. Unit and integration tests use `bun test`; end-to-end tests use Playwright (see `docs/13-testing-and-validation.md`).

## 2. All tests must pass before commit

Run the full relevant test suite (plus catalog lint and SQLite/PostgreSQL parity checks where applicable) and ensure everything passes before `git commit`. Never commit failing, disabled, or skipped tests.

## 3. Reflect every development decision in docs

Every decision made during development must be written into `docs/` in the same change as the code:

- Update the owning document from the map in `docs/README.md`.
- Add architectural decisions as a new `A<n>` row in `docs/02-architecture.md §2.4` with rationale.
- Follow `docs/14 §14.9`: update the owning doc, type/default, trace fixture, and version together. No silent behavior changes.

## 4. Start every work from a board task

Every piece of work starts with a task on the board: https://github.com/orgs/marx-org/projects/2

No implementation, tests, or commits without an existing board task covering the work.

## 5. Acceptance criteria required to close a task

Every task must have explicit **Acceptance criteria** defined before work starts, and every criterion must be verified as met before the task is closed. Record the criteria on the board task; use the test pyramid, invariants, and acceptance gates in `docs/13-testing-and-validation.md` as the baseline where applicable.
