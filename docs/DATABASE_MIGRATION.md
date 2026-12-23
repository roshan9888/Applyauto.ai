# Migrating Phase 1/2 JSON data into PostgreSQL

`scripts/migrate-json-to-postgres.ts` is a one-time migration from the old
`ROLEFLOW_DATA_DIR`-based JSON file store (`profile.json`,
`resume-versions.json`, `jobs.json`, `import-rows.json`,
`application-runs.json`) into the Phase 3 PostgreSQL schema. It is only
needed if you have an existing `data/` directory from before Phase 3 — a
fresh install has nothing to migrate.

## What it does

1. **Backs up first.** If the data directory exists, it is copied in full to
   a sibling `<data-dir>-backup-<timestamp>` directory before anything is
   written to Postgres. The original JSON files are never modified or
   deleted — only read.
2. **Reads the JSON files**, tolerating any of them being absent (an empty
   fallback is used).
3. **Migrates the profile** (if one exists) into `CandidateProfile`'s live
   fields — the same shape the app has always used.
4. **Migrates resume versions** into `ResumeVersion` rows, computing a
   `contentDigest` (SHA-256) from the resume file's bytes on disk if present.
5. **Migrates jobs — but only those with an accepted import row.** A `Job` in
   `jobs.json` with no matching *accepted* row in `import-rows.json` is
   **skipped entirely**, not migrated as a `Job` and never as an
   `Application`. This is deliberate: such a job can only have come from
   pre-Phase-2 automatic discovery (since Phase 2, the only way a job is
   created is through the import ledger), and "never reactivate old
   discovery... jobs" is a binding rule (`CLAUDE.md`). The script reports how
   many it skipped.
6. **Migrates import rows verbatim** into `ImportRow` — this preserves the
   manual-URL provenance audit trail exactly as it was recorded.
7. **Creates one `Application` + `WorkflowCheckpoint` per migrated job**,
   with its state derived from that job's most recent `ApplicationRun` (if
   any):
   - no run at all → `IMPORTED`
   - run ended `submitted`/`skipped`/`cancelled` → the matching terminal state
   - run ended `failed`, or was still mid-flight (`running`, `needs_input`,
     `blocked`, `awaiting_approval`) when the JSON snapshot was taken →
     `FAILED` (interrupted, retryable)

   Never `QUEUED`, `PROCESSING`, `APPROVED`, `SUBMITTING` or any other active
   state — "never reactivate old... submission jobs" is a binding rule. A
   run that was mid-flight when the data was dumped means the process that
   was running it is gone; treating that as still-active work would be
   exactly the silent-replay risk the workflow engine's own crash-recovery
   logic (`recoverIfOrphaned`) is built to avoid, so the migration applies
   the same reasoning up front.
8. **Migrates each job's agent-run history** (`AgentRun` + `RunEvent` rows) —
   this is kept for audit/history purposes even though the application's
   current state is always terminal, per the above.
9. **Never creates an `Approval` row.** The old JSON model never persisted an
   approval grant at all — approval lived only in the runner's in-memory
   `ctl.approved` flag, which doesn't survive a process restart and was never
   written to any JSON file. "Never migrate old approvals as active
   permissions" is therefore satisfied vacuously: there is nothing to
   migrate, and the script does not invent one.
10. **Validates record counts** after migration (JSON records found vs. rows
    actually present in Postgres afterward) and reports any mismatch as a
    failure (non-zero exit code).

## Usage

```bash
# Preview what would happen — reads and reports counts, writes nothing
npx tsx scripts/migrate-json-to-postgres.ts --dry-run

# Migrate the default data directory (ROLEFLOW_DATA_DIR, or ./data)
npx tsx scripts/migrate-json-to-postgres.ts

# Migrate a specific directory
npx tsx scripts/migrate-json-to-postgres.ts --data-dir /path/to/old/data
```

Run it against the same `DATABASE_URL` your app will use — it reads
`.env.local` the same way `npm run dev` does (see
`docs/LOCAL_DEVELOPMENT.md`'s troubleshooting note on why it loads `lib/db.ts`
dynamically rather than as a normal top-level import).

## Idempotency

The script is safe to run more than once against the same data and the same
database. Every write is either:
- an **upsert keyed by the JSON record's own id** (resume versions, jobs,
  import rows), so re-running never creates a duplicate row, or
- **guarded by an existence check** (applications: a job that already has an
  `Application` row is skipped on a second pass, not recreated).

This is exercised directly in `tests/migration.spec.ts`'s "is idempotent" test,
which runs the script twice against the same fixture data and database and
asserts the row counts are identical after each pass.

## Validation

After writing, the script re-counts rows in Postgres for the current owner
and compares them against how many it attempted to migrate. If any count is
lower than expected, it prints `VALIDATION FAILED` with the specific
mismatches and exits non-zero — it does not report success on a partial or
inconsistent migration.

## If something looks wrong afterward

The original JSON files are untouched (never deleted, never modified) and a
timestamped backup was made before any write — restoring the old state means
nothing more than pointing `ROLEFLOW_DATA_DIR` back at the backup directory
(or the original, since it was never changed) and reverting to a pre-Phase-3
checkout if needed. The migration never deletes anything, in Postgres or on
disk, so partial re-runs are always safe to retry.
