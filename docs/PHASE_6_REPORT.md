# Phase 6 Report — Human Approval and Submission Architecture

**2026-12-24, this checkout. Branch `applypilot-development`. Phases 1–5
(commit `0139379`) are committed. Phase 5.5 and Phase 6 are both
uncommitted, working-tree-only, pending the user's explicit go-ahead to
commit and push, per the active instruction's "do not commit Phase 6 without
permission" / "do not push to GitHub" / "do not start Phase 7" scope.**

## 1. Summary

Phase 6 wires the `Review`/`Approval`/`Attempt` tables Phase 3 modeled and
left unused into a complete, working approval → execution → reconciliation
pipeline, entirely in simulation/synthetic-employer scope — **live
submission is never reachable**, by construction, at four independent
layers (§4). Five new areas of the codebase, each with its own reference
document:

1. **Approval architecture** (`docs/APPROVAL_ARCHITECTURE.md`) — immutable
   `Review` snapshots (`lib/review/`) and one-time `Approval` grants
   (`lib/approval/`), surfaced through a Review Center panel.
2. **Submission execution engine** (`docs/SUBMISSION_ENGINE.md`) —
   `lib/execution/`: a typed `Executor` interface, a `SimulationExecutor`
   (zero I/O), a `SyntheticEmployerExecutor` (a real local Playwright session
   against an in-memory-only fixture, never a real navigation), a
   `LiveExecutor` that throws unconditionally, and `dispatchAttempt()`
   implementing `docs/DATABASE_DESIGN.md`'s transition rules 4–5.
3. **Confirmation, recovery and reconciliation** (`docs/RECONCILIATION.md`)
   — pattern-matched confirmation evidence (never "a click didn't throw"),
   narrow crash recovery scoped correctly for Phase 6's durable states, and a
   human-only reconciliation workflow for `UNKNOWN` outcomes.
4. **Application tracker** (`docs/APPLICATION_TRACKER.md`) — a derived,
   paginated read model across the whole lifecycle, with cancellation.
5. **Security regression tests** (item 6J, §7) and **measured performance**
   (item 6K, §8) — including two genuine, previously-latent concurrency bugs
   found and fixed in existing Phase 3/4 code, not in anything new this phase
   wrote.

**30 new tests, all passing, on top of the 124 inherited from Phase 1–5.5:
154/154 tests pass** (`npm test`, full suite). `npm run lint` and `npm run
typecheck` are clean, `npm run build` succeeds, `npm audit --json` is
unchanged from Phase 3/4/5/5.5 (4 high, 0 critical — the same confirmed-
unreachable Prisma-CLI-only transitive findings; Phase 6 added zero new npm
dependencies), and `npx prisma validate` passes.

## 2. Why reuse `Review`/`Approval`/`Attempt` instead of new tables

`docs/DATABASE_DESIGN.md`'s "Logical schema" table already specifies
`reviews`/`approvals`/`attempts` with almost exactly this phase's shape
(`payload_digest`, "one active grant per review", "partial unique index on
application for dispatching, unknown or confirmed outcomes", "never replay
that attempt"). Phase 3 migrated these tables (`prisma/migrations/
20261223112112_init/`) specifically so a future phase could build the
verified-receipt dispatch model against them without a schema rewrite, and
Phase 5's own `CLAUDE.md` rule says explicitly: "Do not repurpose the
Review/Approval/Attempt Prisma models for anything Phase 5's ApplicationPlan
needs... Add a new model instead" — Phase 5 obeyed that by building a
separate `ApplicationPlan` model; Phase 6 is the phase that table was always
reserved for. Extending the three existing models additively (new columns,
no renamed/removed ones) was the correct move, not a new parallel schema:

- `Review` gained `ownerId`/`profileVersionId`/`planId`+`planVersion` (FK to
  `ApplicationPlan`) and the three JSON snapshot columns
  (`finalAnswers`/`documentRefs`/`consentSelections`) plus `payloadDigest`.
- `Approval` gained `mode ExecutionMode @default(simulated)`.
- `Attempt` gained `executionMode`, `evidence Json?`,
  `reconciledAt`/`reconciledByActorType`/`reconciliationNotes`.

Migration `prisma/migrations/20261224065521_phase6_approval_execution_engine/`
is purely additive `ALTER TABLE`s — all three tables were empty in every
environment before this phase (nothing had ever written to them), so the new
`NOT NULL` columns applied cleanly with no backfill needed.

## 3. Architecture at a glance

```
READY_FOR_REVIEW ──createOrRefreshReview──▶ Review (frozen snapshot)
                                               │
                                        grantApproval (mode: simulated | synthetic_employer)
                                               │
                                               ▼
                                           APPROVED ──dispatchAttempt──▶ SUBMITTING
                                                                             │
                                                            executor.execute() (outside any transaction)
                                                                             │
                                               ┌─────────────────────────────┼─────────────────────────┐
                                               ▼                             ▼                         ▼
                                           confirmed                     rejected                   unknown
                                               │                             │                         │
                                          SUBMITTED                       FAILED                    UNKNOWN
                                         (terminal)                                            ──reconcileAttempt──▶
                                                                                                 SUBMITTED | READY_FOR_REVIEW | FAILED
```

Every arrow above is implemented by exactly one function, each audited
(`AuditEvent` rows: `review_created`, `approval_granted`/`approval_revoked`,
`execution_initiated`, `confirmation_received`/`unknown_outcome`,
`reconciliation_completed`) and each guarded by the workflow engine's
optimistic-concurrency `transitionWorkflow()` — no new state-transition
mechanism was built; Phase 6 uses the Phase 3 engine's existing, unchanged
`TRANSITIONS` table.

## 4. Four independent layers keep live execution unreachable

This is the single most important property of this phase, so it is stated
once here and cross-referenced rather than re-argued in each sub-document:

1. `lib/approval/service.ts`'s `grantApproval()` refuses `mode: "live"`
   before an `Approval` can exist.
2. `app/api/jobs/[id]/approve/route.ts`'s request-body allow-list
   (`["simulated", "synthetic_employer"]`) refuses it before layer 1 is ever
   reached.
3. `lib/execution/dispatch.ts`'s `dispatchAttempt()` independently re-checks
   `approval.mode !== "live"` — catching a hand-crafted `Approval` row
   written directly to the database, bypassing both routes above
   (`tests/approval-security.spec.ts` exercises exactly this).
4. `lib/execution/liveExecutor.ts`'s `LiveExecutor.execute()` throws
   unconditionally with zero network/browser/filesystem calls — fails closed
   by construction, verified with a `global.fetch` spy.

`LIVE_SUBMISSION_ENABLED` and the entire legacy `lib/agent/runner.ts` path
are **completely untouched** by this phase — a grep-based test
(`tests/approval-security.spec.ts`'s import-boundary check) asserts neither
`lib/execution/`, `lib/approval/` nor `lib/review/` imports `lib/agent/
runner` or `lib/agent/actions`, and vice versa. The two systems remain
intentionally parallel, exactly as `docs/PHASE_5_5_REPORT.md` §4/§8 already
concluded they should.

## 5. Two genuine concurrency bugs found and fixed (not in Phase 6 code)

Item 6K explicitly asks for measured, not fabricated, performance numbers.
Writing a real 10-concurrent-cycle load test
(`tests/phase6-performance.spec.ts`) to get those numbers surfaced two
pre-existing races in Phase 3/4 code that nothing had exercised under load
before:

1. **`lib/owner.ts`'s `getCurrentOwnerId()`** — ten concurrent first-callers
   each ran `prisma.user.upsert()` independently, racing on the
   `users_authSubject_key` unique constraint. **Fixed** by memoizing the
   *in-flight promise itself*, not just its resolved value
   (`inFlight ??= bootstrapOwner().finally(() => { inFlight = null; })`), so
   concurrent synchronous-tick callers share one upsert.
2. **`lib/repo/profile.ts`'s `createProfileVersionSnapshot()`** — after
   fixing bug 1, the same ten concurrent cycles (all sharing the single
   bootstrapped owner) surfaced a second race: reading
   `MAX(revision)` then inserting `revision + 1` isn't atomic across
   concurrent transactions, so two callers could compute the same next
   revision and collide on `profile_versions_profileId_revision_key`.
   **Fixed** with `SELECT id FROM candidate_profiles WHERE "ownerId" = $1
   FOR UPDATE` as the first statement inside the snapshot transaction —
   this serializes concurrent snapshot creation for the same owner at the
   database level, so the revision read-then-write is no longer a race. A
   bounded (5-attempt) retry-on-`P2002` wrapper around the whole transaction
   remains as defense-in-depth, not the primary guard.

Both are real, previously-latent bugs in code that predates this phase —
found because item 6K's instruction to measure concurrency honestly, rather
than skip straight to "add a test that asserts success," is what surfaced
them. Neither bug could have been hit by any single-request code path in
Phase 1–5's own tests, which is why they went unnoticed until now.

## 6. Test inventory (30 new, all passing)

| File | Tests | Covers |
|---|---|---|
| `tests/review-approval-execution.spec.ts` | 10 | simulated/synthetic-employer happy paths, reinspection revocation, expiry/revoke/consumed rejection, double-grant rejection, concurrent double-dispatch, unknown→reconciliation→fresh-cycle, rejection classification, live-mode refusal |
| `tests/approval-security.spec.ts` (item 6J) | 11 | cross-application/cross-owner misuse, tampered digest, stale review, superseded-plan dispatch, hand-crafted live approval, `LiveExecutor` zero-fetch, crash recovery, ambiguous-confirmation safety, import-boundary grep |
| `tests/review-approval-api.spec.ts` (item 6I) | 5 | full review→approve→execute through the actual route handlers, route-level mode rejection, 404 not 500, revoke-via-route, empty-list well-formedness |
| `tests/phase6-performance.spec.ts` (item 6K) | 4 | measured concurrency/latency, see §8 |

Plus one pre-existing test fixed, not newly written:
`tests/migration.spec.ts` asserted `prisma.approval.count()` was globally
zero — true before this phase existed, broken once any Phase 6 test in the
same shared test database legitimately created an `Approval` row. Scoped the
assertion to the specific application `tests/migration.spec.ts` migrates,
rather than weakening or deleting the check. Re-verified: 3/3 passed in
isolation and as part of the full suite.

## 7. Security regression coverage (item 6J)

`tests/approval-security.spec.ts`'s 11 tests, each targeting a specific
misuse an attacker or a bug elsewhere in the codebase could attempt:

| Scenario | Guard that stops it |
|---|---|
| Approving/dispatching another application's review/approval | Ownership + cross-reference checks in `grantApproval`/`dispatchAttempt` |
| A second `User` row's owner touching another owner's application | `ownerId` equality checks (not just existence checks) throughout |
| A tampered `payloadDigest` sent to `/approve` | `grantApproval` re-derives and compares the stored review's own digest |
| An approval whose review is no longer `application.currentReviewId` (superseded by reinspection) | `dispatchAttempt`'s `currentReviewId` check |
| An approval whose plan was superseded after grant, before dispatch | `dispatchAttempt`'s plan-currency check (`plan.id === approval.review.planId`) |
| A hand-crafted `Approval{mode: "live"}` row written directly to Postgres | `dispatchAttempt`'s independent mode re-check (layer 3, §4) |
| `LiveExecutor` ever making an external call | `global.fetch` spy asserts zero calls |
| A crashed `SUBMITTING` attempt | `recoverOrphanedExecutions` → `UNKNOWN`, never auto-retried |
| An ambiguous synthetic-employer response | `classifyConfirmation` → `unknown`, never `confirmed` |
| `lib/execution`/`lib/approval`/`lib/review` importing the legacy runner, or vice versa | grep-based import-boundary test |

`tests/review-approval-api.spec.ts` adds the route-level version of the
live-mode rejection (a 400 from the HTTP layer itself, confirming layer 2 of
§4 independently of layer 1).

## 8. Performance and reliability (item 6K) — measured, not fabricated

Standalone run of `tests/phase6-performance.spec.ts` on this checkout
(`npx playwright test tests/phase6-performance.spec.ts`), 2026-12-24, after
the concurrency fixes in §5:

| Test | Measured result |
|---|---|
| 10 concurrent prepare→approve→dispatch (simulated) cycles, distinct applications | p50 = 236–240ms, p95 = 241–244ms, max = 241–244ms (varies slightly run to run); 10/10 reached `SUBMITTED`; 10 distinct `applicationId`s (no row sharing); exactly 1 `Attempt` row per application |
| 100 application records, tracker pagination | seeded in 732–888ms; page 1 of 20 returned in 4–16ms; `total` ≥ 100 and consistent across the last page |
| 20 concurrent approval-grant attempts against one application | exactly 1 `Approval` row created, 19 rejected with `ApprovalError` |
| 10 concurrent dispatch attempts against one approved application | exactly 1 `Attempt` row, consistent terminal state |

These numbers come directly from `console.log` output in the test run, not
estimated or rounded to a target — they vary a few milliseconds between runs
depending on machine load and whether the shared test database already has
warm connections (e.g. the same test logged p50=91ms when run as part of the
full 154-test suite, since by then Postgres connections and query plans were
already warm). No specific SLA is claimed; the test's own assertion is a
generous `p95 < 10,000ms` sanity bound, explicitly documented as "a
correctness/sanity check, not a strict SLA."

**Honest scope note**: 100 records and 10-way concurrency are what this
environment's test database and single-worker Playwright run can exercise
in a few seconds — they demonstrate the concurrency-safety mechanisms (unique
constraints, row locks, transaction boundaries) work correctly under
contention, not a claim about throughput at production scale with a
connection-pooled, multi-instance deployment.

## 9. API and UI surface added

Routes (`lib/api.ts`'s existing `route()`/`badRequest()` pattern, keyed by
`jobId` via `jobWithDetails()` + `getApplicationForJob()`, a distinct keying
scheme from the legacy `app/api/applications/*` routes which key by
`AgentRun.id`):

| Route | Purpose |
|---|---|
| `POST`/`GET /api/jobs/[id]/review` | Prepare / read the current `Review` |
| `POST`/`DELETE /api/jobs/[id]/approve` | Grant / revoke an `Approval` |
| `POST /api/jobs/[id]/execute` | Dispatch an attempt |
| `POST /api/jobs/[id]/cancel` | Revoke + cancel from the tracker |
| `GET /api/reconciliation` | List pending `UNKNOWN` attempts |
| `POST /api/reconciliation/[attemptId]` | Resolve one attempt |
| `GET /api/tracker` | Paginated application listing |
| `GET /api/tracker/[applicationId]` | Full timeline for one application |

UI: `ReviewCenterPanel.tsx` (wired into `JobPanel.tsx`), `ApplicationTrackerPanel.tsx`
and `ReconciliationPanel.tsx` (wired into `app/app/page.tsx`).

## 10. Verification run (2026-12-24, this checkout)

| Check | Result |
|---|---|
| `npm run lint` | clean (no output) |
| `npm run typecheck` | clean |
| `npm test` (full suite) | **154/154 passed** |
| `npm run build` | succeeds (`next build`, Turbopack); all 8 new routes listed in the route manifest |
| `npm audit --json` | 4 high, 0 critical/moderate/low — unchanged from Phase 3/4/5/5.5, zero new dependencies |
| `npx prisma validate` | schema valid |
| Route-level smoke check against a running dev server | `GET /api/jobs/does-not-exist/review` → 404; `GET /api/tracker` → `200 {"items":[],"total":0,...}`; `GET /api/reconciliation` → `200 {"attempts":[]}` |
| `docker compose config` | **not run** — same tooling-access gap already documented in `docs/PHASE_5_5_REPORT.md` §6: the `docker` CLI is not reachable via this session's shell. Postgres/Redis were confirmed running and every test above connected successfully. |
| Manual UI click-through (Review Center approve/execute, Tracker, Reconciliation Center) | **not performed** — no `OPENAI_API_KEY` configured in this environment and no visual browser tool available in this session. Correctness evidence for this phase's logic is the automated Playwright suite (§6–§8), not a manual click-through; this gap is stated honestly rather than claimed as tested. |

## 11. Remaining limitations (stated honestly)

- **No manual UI verification** of the Review Center, Tracker, or
  Reconciliation panels — see §10. The route-level and Playwright-level
  evidence is strong (full approve→execute→reconcile chains exercised
  through the actual route handlers in `tests/review-approval-api.spec.ts`),
  but a human has not clicked through the rendered React UI in this session.
- **Live execution has no implementation at all**, only a structurally
  unreachable stub (`LiveExecutor`) and a reserved enum value — this is
  intentional scope, not a gap, per every constraint in this phase's
  instructions, but it means the "verified receipt" model
  `docs/DATABASE_DESIGN.md`'s transition rules 4–6 fully describe for a real
  employer site remains future work, same as Phase 5.5 left it.
  `docs/SUBMISSION_ENGINE.md` §1 is explicit about this.
  `docs/SECURITY.md`'s S3 finding is improved on the *simulated/synthetic*
  side (a real one-time-use, digest-verified, pattern-confirmed approval and
  receipt model now exists and is tested) but remains **open** for the real
  live-submission case, since nothing in this phase touches that path.
- **Performance numbers are small-scale** (10-way concurrency, 100 records)
  — see §8's honest scope note.
- `docker compose config` was not re-validated this phase — tooling-access
  gap in this session, not a code change; see §10.
- The two concurrency bugs fixed in §5 were found by this phase's load test
  but exist in Phase 3/4 code paths (`lib/owner.ts`, `lib/repo/profile.ts`)
  used well beyond Phase 6 — worth flagging to whoever next touches owner
  bootstrap or profile versioning that both now rely on in-flight-promise
  memoization and a row lock, respectively, not just a cache.

## 12. Phase 7 readiness

Nothing in this phase blocks or constrains a future phase: the approval/
execution/reconciliation layer is additive, fully separate from the legacy
runner, and the `live` `ExecutionMode` value plus the reserved transition
rules 4–6 language in `docs/DATABASE_DESIGN.md` are exactly where a future
verified-receipt dispatch model would attach, whenever that work is
explicitly requested. Per this phase's own closing instruction, **no Phase 7
work has been started**, and **none of Phase 5.5 or Phase 6 has been
committed or pushed** — both remain in the working tree pending explicit
user go-ahead.
