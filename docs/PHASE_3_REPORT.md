# Phase 3 Report — Production-Grade Backend Infrastructure

Date: 2026-12-23
Branch: `applypilot-development`
Scope: see the Phase 3 instruction block this phase was executed against (preserved
in full in the project's working notes); summarized by section below.

## 1. Summary

Phase 3 replaced the Phase 1/2 JSON-file store with PostgreSQL (Prisma 7, a
`@prisma/adapter-pg` driver adapter), added a Redis/BullMQ background-processing
layer behind a transactional outbox, implemented a typed database-backed workflow
state machine with crash recovery and optimistic concurrency, split the flat
candidate profile into a live editable profile plus immutable evidenced versions,
wrote an idempotent JSON→Postgres migration script, containerized the new
dependencies with Docker Compose, added structured logging and health/readiness
endpoints, and preserved every Phase 1/2 safety control — manual-only job
ingestion, the mandatory approval gate, and `autoSubmit`'s removal — while adding
a second, independent kill switch (`LIVE_SUBMISSION_ENABLED`, default `false`)
that holds back the actual final submit click regardless of approval, pending the
verified-receipt dispatch model that is still Phase 5/6 scope.

All 26 Phase 1/2 tests still pass, unmodified, against the new Postgres-backed
store. 28 new tests were added (54 total). All verification gates — lint,
typecheck, build, test, `npm audit`, `prisma validate`, `prisma migrate deploy`,
`docker compose config`, and a real build/run/stop/restart of the `worker`
container — pass or complete successfully on this checkout, recorded in full in
§6 below.

## 2. Changed files

**Created — database layer:**
- `prisma/schema.prisma` — 25 models, 10 enums (see `docs/DATABASE_DESIGN.md`'s
  "Implementation status" section for the full table).
- `prisma/migrations/` — 4 migrations: `20261223112112_init`,
  `20261223112200_attempt_partial_unique` (hand-written raw SQL: a partial
  unique index so an application can have at most one "live" attempt),
  `20261223112331_candidate_profile_live_fields`,
  `20261223112526_agent_run_resume_version`.
- `prisma.config.ts` — Prisma 7's config file (migrations/Studio connection,
  reusing `@next/env`'s `loadEnvConfig` so `.env.local` stays the single source
  of truth instead of a separate `.env`).
- `prisma/seed.ts` — upserts the one bootstrapped local user + profile.
- `lib/db.ts` — the runtime `PrismaClient`, built with `@prisma/adapter-pg`,
  exported behind a lazy `Proxy` (see §3 — constructing it eagerly broke
  `next build`).
- `lib/owner.ts` — `getCurrentOwnerId()` (single-local-user stand-in for real
  auth; schema-ready for multi-user later without a migration) and
  `OwnershipError`.
- `lib/repo/applications.ts` — `acceptImportedJob` (one transaction: Job +
  ImportRow + Application + WorkflowCheckpoint + AuditEvent + BackgroundTask/
  OutboxEntry — the real cross-process duplicate-import guarantee, replacing
  Phase 2's in-process lock), `recordRejectedOrDuplicateRow`,
  `getApplicationForJob`, `recoverIfOrphaned` (crash recovery).
- `lib/repo/profile.ts` — `createProfileVersionSnapshot`, `verifyProfileVersion`.
- `lib/workflow/engine.ts` — the state machine: `canTransition`,
  `transitionWorkflow` (atomic, optimistic-concurrency, audited),
  `appendAuditEvent`, `getCheckpoint`, `InvalidTransitionError`,
  `StaleCheckpointError`.

**Created — background processing:**
- `lib/queue/connection.ts` — cached `ioredis` connection, also behind a lazy
  `Proxy` for the same reason as `lib/db.ts`.
- `lib/queue/queues.ts` — `QUEUE_NAMES`, `getQueue`, default job options
  (overridable via env for fast tests).
- `lib/queue/outbox.ts` — `relayOutboxOnce`/`startOutboxRelay`.
- `lib/queue/handlers.ts` — the 4 real queue handlers (ingestion, extraction,
  resume parsing, document preparation), reusing existing `lib/jobs`/
  `lib/resume` functions.
- `lib/queue/worker.ts` — `createWorker`, `startWorkers` (idempotent
  processing, progress tracking, retry/backoff, dead-lettering, graceful
  shutdown on `SIGINT`/`SIGTERM`).
- `lib/queue/cancel.ts` — `cancelBackgroundTask` (cooperative cancellation).

**Created — observability:**
- `lib/log.ts` — a redacted, structured `pino` logger (never logs API keys,
  authorization headers, resume text/content or contact details, even if a
  caller passes one into a logged object by mistake).
- `lib/health.ts` — `checkReadiness()`: database/Redis connectivity, queue
  depth, worker health (`BackgroundTask` counts by status), retry counts,
  recent failure reasons, recent workflow transitions, average processing
  duration.
- `app/api/health/route.ts` — liveness (no dependency checks).
- `app/api/ready/route.ts` — readiness (503 if database or Redis is down).

**Created — migration and infrastructure:**
- `scripts/migrate-json-to-postgres.ts` — see `docs/DATABASE_MIGRATION.md`.
- `docker-compose.yml`, `Dockerfile.worker`, `.dockerignore`.

**Created — tests:**
- `tests/database.spec.ts` (8), `tests/workflow.spec.ts` (10),
  `tests/queue.spec.ts` (5), `tests/resilience.spec.ts` (2),
  `tests/migration.spec.ts` (3).

**Modified:**
- `lib/store.ts` — rewritten; every exported function keeps its Phase 1/2 name
  and signature, now backed by Prisma instead of JSON files. `mapJob` and
  `jobCreateData` exported for reuse by `lib/repo/applications.ts` and the
  migration script.
- `lib/jobs/ingest.ts` — `importJobRows` simplified: the in-process
  `importLock` is gone (the database unique constraint in `acceptImportedJob`
  is now the real guarantee); `processImportRow` exported and reused by the
  `job_ingestion` queue handler.
- `lib/jobs/ats.ts` — Greenhouse/Lever/Ashby/web extraction now also sets
  `provider`/`tenant`/`externalId` (the `Job.provider`/`tenant`/`externalId`
  columns, populated directly rather than reverse-parsed from the composite
  `id` string).
- `lib/types.ts` — `Job` gained optional `provider`/`tenant`/`externalId`.
- `lib/config.ts` — `liveSubmissionEnabled()`.
- `lib/agent/runner.ts` — every lifecycle point now calls `transitionWorkflow`
  (best-effort via a new `advance()` helper, except the initial
  IMPORTED→QUEUED→PROCESSING start, which is hard); the live-submission kill
  switch gates both final-click paths (`click` and `ready_to_submit`); crash
  recovery via `recoverIfOrphaned` runs before a new run starts.
- `playwright.config.ts` — `workers: 1` (tests share one isolated Postgres/
  Redis instance rather than per-worker JSON directories).
- `tests/global-setup.ts` — rewritten: recreates a dedicated `applypilot_test`
  Postgres database and flushes a dedicated Redis logical DB on every run,
  migrates via `prisma migrate deploy`.
- `package.json` — `prisma`, `@prisma/client`, `@prisma/adapter-pg`, `pg`,
  `bullmq`, `ioredis`, `pino` (runtime); `@types/pg`, `tsx` (dev); an
  `overrides.tar` entry; `allowScripts` extended for Prisma's own
  engine-download scripts and `msgpackr-extract`.
- `.env.example` — documents `DATABASE_URL`, `REDIS_URL`, `APP_OWNER_SUBJECT`.
- `.github/workflows/ci.yml` — the `check` job gained `postgres`/`redis`
  service containers (on the same non-default ports
  `docs/LOCAL_DEVELOPMENT.md` uses locally) so `npm test` has something to
  connect to in CI; see §3 for why this was necessary.
- Documentation: `CLAUDE.md`, `PROGRESS.md`, `README.md`,
  `docs/ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md` (this phase's updates).

## 3. Architectural decisions

- **Prisma 7, not 8.** Prisma 8's CLI is restructured around Prisma
  Platform/cloud Postgres deployment and has no classic `migrate dev`/
  `validate`/`generate` workflow for a self-hosted database in the same form.
  This app's architecture target — loopback-only, Docker-Compose Postgres,
  no managed cloud database — needs that classic workflow, so Prisma was
  deliberately pinned to `^7` instead. This is the direct cause of two
  accepted `npm audit` findings; see §6.
- **A driver adapter at runtime, a config file for Migrate.** Prisma 7 no
  longer reads `datasource.url` from `schema.prisma`; `prisma.config.ts`
  supplies it for Migrate/Studio, and `lib/db.ts`'s `PrismaClient` is built
  with `@prisma/adapter-pg` instead of a bare constructor.
- **The cross-process duplicate-import race is now a real database guarantee,**
  not an in-process lock. `docs/PHASE_2_REPORT.md` explicitly flagged the old
  `importLock` as "not a substitute for the cross-process atomicity the
  Postgres migration will provide." `lib/repo/applications.ts`'s
  `acceptImportedJob` now attempts `tx.job.create()` inside one transaction and
  catches the Postgres unique-constraint violation (P2002) as the
  authoritative "already imported" signal — this closes that gap.
- **`CandidateProfile` is the live, editable master profile; `ProfileVersion`
  + `Fact` are immutable, evidenced snapshots taken from it on demand.**
  `CandidateProfile` mirrors the old flat JSON `Profile` 1:1, so every
  existing upload/edit/answer code path is unchanged. The versioning/evidence
  capability (`createProfileVersionSnapshot`) is real, tested and working, but
  is **not** wired into every answer-generation code path this phase — full
  evidence-linked matching/tailoring/review snapshots are Phase 4 scope
  (`docs/IMPLEMENTATION_PLAN.md` Week 4).
- **A second, independent kill switch holds back live submission regardless
  of approval.** Phase 2's approval gate can click a real submit button once a
  human approves — that is the point of the review tool. Phase 3's
  instructions ask to "keep actual live submission disabled" in addition to
  that, pending the verified-receipt dispatch model
  (`docs/DATABASE_DESIGN.md`'s transition rules 4–6, Phase 5/6 scope).
  `config.liveSubmissionEnabled()` (env `LIVE_SUBMISSION_ENABLED`, default
  `false`) is checked in both of `runner.ts`'s final-click paths, strictly
  after the existing approval mechanics, so Phase 2's behavior is otherwise
  unchanged and auditable independently of this flag.
- **Crash recovery maps "no side effect yet could have happened" states to
  `FAILED` (retryable) and `SUBMITTING` specifically to `UNKNOWN`** (per
  `docs/DATABASE_DESIGN.md`'s transition rule 5 — "any uncertain send... Never
  replay that attempt"), never silently back to an active state. Implemented
  in `lib/repo/applications.ts`'s `recoverIfOrphaned`, run before a new
  `startApplication` call, and tested directly in `tests/workflow.spec.ts`'s
  crash-recovery cases.
- **`Job.id` stays the deterministic Phase 1/2 string id** (e.g.
  `web-acd32841-5d3`), not a surrogate UUID. This is a known, documented
  limitation: two different owners cannot both hold a `Job` row for the
  identical external posting today, because `Job.id` is a table-wide primary
  key even though the `(ownerId, provider, tenant, externalId)` unique index
  is correctly owner-scoped. A real fix needs a surrogate-key schema
  migration — out of scope for this phase's target deployment, one local
  candidate (`docs/IMPLEMENTATION_PLAN.md`), not multi-tenancy. Documented and
  tested explicitly in `tests/database.spec.ts` rather than silently
  discovered later.
- **The transactional outbox, not a direct enqueue, is how Postgres state
  changes reach BullMQ.** `acceptImportedJob` commits an `OutboxEntry` +
  `BackgroundTask` row in the same transaction as the application's creation;
  a relay (`lib/queue/outbox.ts`) polls unpublished entries and enqueues them
  using the `BackgroundTask.id` as the BullMQ job id, so a crash between
  "committed to Postgres" and "enqueued in Redis" is corrected by the next
  relay pass instead of silently losing the work or double-enqueuing it.
- **No automatic retry of application submissions**, per the explicit Phase 3
  instruction. BullMQ's retry/backoff/dead-letter machinery applies to the 4
  background queues (ingestion, extraction, parsing, document preparation)
  only — there is no queue, retry policy or background task for the browser
  agent's submission step itself; that remains a foreground, approval-gated,
  one-shot run exactly as in Phase 2.

- **`prisma`/`redisConnection` are exported as lazy Proxies, not eager
  module-scope instances — found and fixed by actually running `npm run
  build` without `DATABASE_URL`/`REDIS_URL` set, not assumed safe.** An
  earlier version of this phase's work constructed the `PrismaClient`/
  `ioredis` connection eagerly at module-import time (as `lib/db.ts` did
  before Phase 3, just pointed at a different backend). Next.js's production
  build imports every route module to collect its route-segment config, even
  for fully dynamic routes that are never executed at build time — so an
  eager client that reads `process.env.DATABASE_URL` and throws if it's
  unset broke `next build` the moment any route imported `lib/db.ts`, which
  is effectively all of them. The fix exports `prisma`/`redisConnection` as
  `Proxy` objects that construct and cache the real client/connection on
  first property access rather than at import time, binding any returned
  method to the real instance (not the Proxy) so `this` stays correct for
  methods like `$transaction` that rely on it. **A first version of this fix
  cached the lazily-created instance only in development** (mirroring the
  pre-Phase-3 code's own `if (NODE_ENV !== "production")` guard, which was
  safe there only because the client was still constructed once, eagerly, at
  module scope in every environment) — in production this meant every single
  property access on the Proxy created a brand-new client, which broke the
  Dockerized worker outright (BullMQ attaches custom Lua commands to one
  specific `ioredis` instance; a fresh instance on every access doesn't have
  them, failing with `client[name] is not a function`). Caught by actually
  building, running and exercising the `worker` Docker container end to end
  — not just reading the code — and fixed by caching unconditionally,
  regardless of `NODE_ENV`.

## 4. Added / removed functionality

| Area | Phase 2 | Phase 3 |
|---|---|---|
| Persistence | JSON files under `data/`, per-file write queues | PostgreSQL via Prisma; `lib/store.ts`'s public API unchanged |
| Duplicate-import race | In-process `importLock` | Database unique constraint, enforced in one transaction |
| Background work | None — all inline | Redis/BullMQ, 4 queues, transactional outbox, idempotent workers |
| Workflow state | Ad hoc `RunStatus` strings on an in-memory `ctl` | Typed 14-state DB-backed machine with optimistic concurrency and an audit trail |
| Candidate profile | Flat JSON `Profile` only | Live `CandidateProfile` (unchanged behavior) + immutable `ProfileVersion`/`Fact` evidence trail (new capability, not yet wired everywhere) |
| Live submission | Gated by approval only | Approval **and** a separate `LIVE_SUBMISSION_ENABLED` kill switch (default off) |
| Observability | `console.error` only | Structured, redacted `pino` logs; `/api/health`, `/api/ready` |
| Local infrastructure | None | `docker-compose.yml` (Postgres, Redis, opt-in worker), `Dockerfile.worker` |
| Data migration | N/A | `scripts/migrate-json-to-postgres.ts` — backup-first, idempotent, dry-run, validated |

Nothing from Phase 2's safety controls was removed or weakened: manual-only
ingestion, the mandatory approval gate, `autoSubmit`'s rejection, and the
two-signal submit-click classification are all unchanged and still covered by
their original Phase 2 tests, which still pass unmodified.

## 5. Test results (2026-12-23, this checkout)

```
npm run lint        → clean, 0 problems
npm run typecheck   → clean (next typegen && tsc --noEmit)
npm run build       → production build succeeds (Next.js 16.5.3 / Turbopack),
                       17 routes, including /api/health and /api/ready —
                       verified both with .env.local present AND with
                       DATABASE_URL/REDIS_URL entirely unset (matches CI,
                       which has no .env.local), after the lazy-Proxy fix above
npm test            → 54/54 Playwright tests pass:
                       26 unmodified from Phase 1/2 (agent-engine, approval-gate,
                       job-import, url-safety)
                       + tests/database.spec.ts        (8)
                       + tests/workflow.spec.ts        (10)
                       + tests/queue.spec.ts           (5)
                       + tests/resilience.spec.ts      (2)
                       + tests/migration.spec.ts       (3)
npm audit --json    → 4 high, 0 critical/moderate/low/info — see §6
npx prisma validate → "The schema at prisma/schema.prisma is valid"
npx prisma migrate status (dev DB) → "Database schema is up to date!"
docker compose config
  and --profile workers config  → both valid
docker compose --profile workers build worker  → succeeds
docker compose --profile workers up worker     → starts, logs "worker started"
                                                   (rebuilt and re-verified after
                                                   the lazy-Proxy caching fix above;
                                                   stayed stable with no further
                                                   job-processing errors)
docker compose --profile workers stop worker   → logs graceful SIGTERM shutdown
                                                   ("finishing active jobs" →
                                                   "shut down cleanly")
docker compose --profile workers start worker  → restarts cleanly
```

Tests run against a dedicated, freshly recreated `applypilot_test` Postgres
database and a dedicated Redis logical DB index (never the project's real
`data/`, dev Postgres or dev Redis), with `workers: 1` so the whole suite
shares that isolated state serially. `tests/resilience.spec.ts` deliberately
terminates the Postgres connection and disconnects Redis mid-suite to prove
reconnection — the rest of the suite is unaffected.

### Dependency audit — 4 high-severity findings, all documented and unreachable

```json
{ "high": 4, "critical": 0, "moderate": 0, "low": 0, "info": 0 }
```

All 4 trace to the same two advisories, both solely inside the `prisma`
devDependency CLI tool's own transitive tree, confirmed via `npm explain`:

- `effect` (ReDoS, GHSA-7589-6fvf-x4pw) via `@prisma/config` via `prisma`.
- `mysql2` (SQL injection under `NO_BACKSLASH_ESCAPES`, GHSA-f763-mv98-7rv9)
  via `prisma` (Prisma's CLI bundles multi-database-driver support).

`fixAvailable` for both is `prisma@8.0.1`, a semver-major bump — the exact
version whose CLI restructuring is incompatible with this app's self-hosted
migration workflow (see §3). A repo-wide search confirms neither `effect` nor
`mysql2` is imported anywhere in `app/` or `lib/` — application code only ever
reaches Postgres through `@prisma/client` + `@prisma/adapter-pg` at runtime;
`prisma` itself is a build-time CLI tool, never bundled or shipped. Accepted
and documented here, consistent with the Phase 1/2 precedent of documenting
rather than silently ignoring an unreachable finding (e.g. the `mammoth`/
`sprintf-js` CLI-path finding from Phase 2).

SBOM and audit snapshots regenerated for Phase 3's dependency tree:
`docs/sbom/npm-audit-2026-12-23-phase3.json`,
`docs/sbom/sbom-2026-12-23-phase3.cyclonedx.json` (590 components, full tree).

## 6. Remaining risks and open items

- **S3 (click classification) — unchanged from Phase 2, still open.** The
  two-signal gate (`isSubmitLike` OR `isFormSubmitControl`) is unchanged;
  Phase 3 added a second, independent kill switch
  (`LIVE_SUBMISSION_ENABLED`) in front of it, but the verified-receipt/
  reconciliation model itself (`docs/DATABASE_DESIGN.md`'s `attempts` table
  and transition rules 4–6) is still not implemented. Scheduled Phase 5/6.
- **`Job.id` is not owner-scoped as a primary key** (§3) — two owners
  importing the identical external posting collide. Documented and tested
  (`tests/database.spec.ts`); a real fix is a surrogate-key migration, out of
  this phase's single-local-candidate scope.
- **`effect`/`mysql2` high-severity findings** (§5) — accepted, unreachable,
  blocked on a Prisma 8 bump this app cannot currently take.
- **Profile versioning/evidence is not yet wired into matching, tailoring or
  review snapshots** — the capability exists and is tested
  (`createProfileVersionSnapshot`, `verifyProfileVersion`,
  `tests/database.spec.ts`'s profile-versioning test) but nothing in the live
  product flow calls it yet. Phase 4 scope.
- **4 of the Phase 3 queue handlers are real but not all wired into the live
  synchronous UI flow.** `lib/queue/handlers.ts`'s `handleJobExtraction`,
  `handleResumeParsing` and `handleDocumentPreparation` call genuine,
  already-tested library functions (not stubs), and are exercised directly by
  `tests/queue.spec.ts`, but the product's existing UI still calls
  `lib/jobs/ats.ts`/`lib/resume/*` synchronously inline rather than through
  these queues. Wiring the UI to the async path is Phase 4 scope.
- **`public/landing/` and the demo video/screenshots** still predate Phase 2
  and now also Phase 3 — unchanged this phase, carried forward from
  `docs/PHASE_2_REPORT.md`.
- **`video/` (separate Remotion project)** remains explicitly out of scope.

## 7. Phase 4 readiness

Phase 3 leaves the following groundwork for Phase 4 (evidence-linked
matching/tailoring/review snapshots, per `docs/IMPLEMENTATION_PLAN.md` Week 4):
- `ProfileVersion`/`Fact`/`Draft`/`DraftFact`/`ApplicationAnswer` are already
  modeled and migrated; Phase 4's work is wiring the existing match/tailor
  code paths to create and reference them, not designing new tables.
- The workflow engine already has `ANALYZED`/`DOCUMENTS_READY` states and
  valid edges from `PROCESSING`/`READY_FOR_REVIEW` through them — Phase 4 can
  route through the longer path without a schema change.
- `lib/queue/handlers.ts`'s extraction/parsing/document-preparation handlers
  are ready to be the actual implementation behind those states; only the UI
  wiring (and deciding which steps move from synchronous to queued) remains.
- No Phase 5/6 work (verified-receipt dispatch, `Review`/`Approval`/`Attempt`
  wiring into the live runner beyond the schema itself) was started, per the
  explicit instruction to stop after Phase 3 verification.

## 8. Explicitly not done this phase (by instruction)

- No commit or push was made.
- Phase 4 was not started.
- `LIVE_SUBMISSION_ENABLED` was left at its default (`false`) throughout —
  no real submit click occurred in any test or manual check this phase.
- No real job application was submitted, in testing or otherwise.
- No real candidate information was used in any test; the migration test
  fixtures use synthetic data (`tests/migration.spec.ts`).
