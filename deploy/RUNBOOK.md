# TheCity Backup & Operations Runbook

11 §11.5–11.8, 13 §13.5. Durable state = complete core checkpoint plus the
same-transaction hash/projections. Backups are disaster recovery; uncommitted
input ≤6h (including a partial hour) is intentionally lossy.

## Backup schedule

| Target | Procedure | Cadence | Retention |
| --- | --- | --- | --- |
| SQLite | `VACUUM INTO 'backups/thecity-<ts>.db'` on the **read-only reader connection** (consistent committed snapshot while the writer holds a transaction; works through Bun.SQL) | hourly (wall) | 72 hourly + 30 daily, local, encrypted external drive, **no cloud upload** |
| PostgreSQL | `pg_dump -Fc thecity` on the same schedule + WAL archiving if point-in-time recovery is wanted | hourly (wall) | 72 hourly + 30 daily |
| Cold exports | atomic, checksummed, local; never silent deletion | seasonal | world life (bounded paging / compressed cold segments) |

Never independently copy a live `.db` plus a changing `-wal`.

## Restore

1. Stop the backend.
2. SQLite: place the chosen backup file as the data DB. PostgreSQL: `pg_restore`.
3. Start the backend — it loads the latest committed tick and verifies
   `state_hash` (03 §3.9). Clients reconcile via `snapshot_required` / new epoch.
4. Record the restore proof: backup file digest, restored tick, `state_hash`,
   verification result. **Test restores on both dialects before every release.**

Backend switching without re-simulating: `thecity db import` (08 §8.5) — resets
identity sequences, preserves constraints/indexes/checkpoint/projection tables.

## Retention policy

- Command/cognition/conversation/chronicle facts: retained for world life with
  bounded paging and optional compressed cold segments.
- Snapshots: genesis + every 360 ticks; older than 30 sim years may thin to
  one/year, always retaining genesis and all replay inputs.
- Inference logs: kept ≥1 season, then pruned after export.

## Annual storage forecast

Measure bytes per event / conversation / tick / decision, then project:

```
annual_GB = (bytes_per_tick × ticks_per_year + bytes_per_event × events_per_year
           + bytes_per_conversation × conversations_per_year) / 1e9
ticks_per_year = 8640 × speed_factor (600× → 5.18M ticks/year)
```

Full prompts at 600× are **not** assumed affordable — forecast from measured
medians, keep inference logs ≥1 season, prune after export. Re-measure every
release; write results into this runbook with the date.

## Disk guard

At 95% disk (`evaluateDiskPressure`, backend/src/ops/soak.ts):

- mutations stop; DB/lease failures stop mutations too (never merely persist),
- the last durable view stays exposed,
- commands are rejected with 503 and the UI shows `storage-paused`,
- no corrupt DB: the writer never truncates mid-commit.

## Chaos & soak procedures (13 §13.5)

| Test | Procedure | Pass condition |
| --- | --- | --- |
| 24h soak | run at 10× for 24 wall hours (≈600 sim days) | memory growth ≤10%/h, DB <20GB, tick p95 stable (`evaluateSoak`), network capture shows zero external HTTP |
| Model outage | kill Jeff, then Nemotron, restart mid-season | 0 failed ticks; fallback ladder holds; recovery without backend restart (hot-join) |
| Extremes | 600× + God flood + tax_collector + spawn_stranger in one tick | all commands applied atomically at the boundary; invariants hold |
| Crash injection | `kill -9` at random points incl. mid-commit / mid-grouped-commit | recovery to a verified committed tick (invariant 13) |
| Endpoint abuse | `PUT /config/models` with a non-allowlisted endpoint | rejected before any outbound connection (validator + packet capture) |
| Run language | EN/PL worlds in separate data dirs; attempt change/restart | no switcher; mismatch rejected; templates/labels/prose match stored language |
| Disk pressure | fill the data volume to 95% | read-only observation mode, clean alert, no corrupt DB |

## Release manifest (11 §11.8)

Pin in the release manifest and record its digest in snapshots: Bun/Three.js/
server image digests, model revisions, tokenizer, rule and law data, templates,
asset hashes. Real-hardware model/economy/storage/rendering benchmarks are
pre-release measurements, never results assumed from design.
