# ApplyPilot AI | Submission execution engine

**Phase 6, 2026-12-24.** Covers item 6D (the execution engine itself) and the
dispatch half of items 6E/6F — recovery and the confirmation-classification
contract are detailed in `docs/RECONCILIATION.md`. Builds on
`docs/APPROVAL_ARCHITECTURE.md`'s `Review`/`Approval` layer and implements
`docs/DATABASE_DESIGN.md`'s transition rules 4–5.

## 1. `ExecutionMode`: three modes, one structurally unreachable

```prisma
enum ExecutionMode {
  simulated
  synthetic_employer
  live
}
```

`live` exists in the enum (so the schema, `Attempt.executionMode` and
`Approval.mode` have a name ready for the still-undesigned verified-receipt
dispatch model `docs/DATABASE_DESIGN.md`'s transition rules 4–6 describe) but
is rejected at **every** layer that could reach it:

1. `lib/approval/service.ts`'s `grantApproval()` rejects `mode === "live"`
   before an `Approval` row can even be created — no approval, no attempt.
2. `app/api/jobs/[id]/approve/route.ts`'s `ALLOWED_MODES` allow-list rejects
   it with a 400 before it reaches `grantApproval` at all.
3. `lib/execution/dispatch.ts`'s `dispatchAttempt()` independently re-checks
   `approval.mode !== "live"` and throws `DispatchError` — this catches a
   hand-crafted `Approval` row created directly against the database (bypassing
   both routes above), which `tests/approval-security.spec.ts` exercises
   explicitly.
4. `lib/execution/liveExecutor.ts`'s `LiveExecutor.execute()` throws
   unconditionally, with **zero** network, browser or filesystem calls of any
   kind — fails closed by construction, not by a runtime flag check.
   `tests/approval-security.spec.ts` verifies this with a `global.fetch` spy
   asserting it is never called.

This keeps `CLAUDE.md`'s "Do not flip `LIVE_SUBMISSION_ENABLED` to `true`...
until the verified-receipt dispatch model... exists" fully intact: Phase 6
builds the *scaffolding* the eventual live model will need (one-time grants,
a dispatch transaction, a typed executor interface, confirmation evidence,
reconciliation), but attaches nothing live to it. The legacy
`lib/agent/runner.ts`/`LIVE_SUBMISSION_ENABLED` path remains the only
(still-disabled) route to a real submit click, completely untouched by any
file under `lib/execution/`, `lib/approval/` or `lib/review/`.

## 2. The two usable executors

Both implement the same `Executor` interface (`lib/execution/types.ts`):

```ts
interface Executor {
  execute(ctx: ExecutionContext): Promise<ExecutionOutcome>;
}
```

so `dispatch.ts` never branches on executor-specific behavior — only on this
shared contract (`{status: "confirmed"|"rejected"|"failed"|"unknown",
receiptRef?, reason?, evidence?}`).

- **`SimulationExecutor`** (`lib/execution/simulationExecutor.ts`, the
  default mode) — zero I/O. Always returns `confirmed` with
  `evidence.simulated: true`, so nothing downstream (tracker, export, log)
  can mistake it for a real outcome.
- **`SyntheticEmployerExecutor`** (`lib/execution/syntheticEmployer/
  executor.ts`) — drives a *real* isolated Playwright session (reusing Phase
  5's bounded-concurrency pool, `lib/browser/sessions/manager.ts`) against a
  **local, in-memory fixture** loaded with `page.setContent()`. There is no
  `page.goto()` call anywhere in this file — no navigation to any URL, public
  or private, ever happens, so there is no network request to any host of any
  kind. This exists specifically so the whole approve→dispatch→confirm chain
  can be exercised against a real browser round trip (filling fields,
  clicking submit, waiting for and reading a result panel) without the
  pipeline ever being able to reach a real employer site — the outcome is
  fixed by which fixture key was requested, never derived from the
  destination URL in the `Review` snapshot.

### 2.1 A deliberately separate fixture set

`lib/execution/syntheticEmployer/fixtures.ts` is new, Phase-6-owned, and
**not** a reuse of Phase 5's `lib/browser/eval/fixtureFill.ts` — which
`CLAUDE.md` requires stay reachable only from `lib/browser/eval/` and tests,
never the live pipeline. Six outcome keys, each a minimal local HTML page
with a form + submit handler: `confirmed` (reveals `#result` with
`"Reference #<id>"`), `duplicate` (`"You have already applied..."`), `closed`
(`"...no longer accepting applications."`), `validation_error` (reveals
`#error-banner` instead of `#result`), `ambiguous` (reveals `#result` with
just `"Thanks."` — deliberately unparseable), and `timeout` (the submit
handler intentionally never reveals `#result` at all, modeling a page that
never responds).

## 3. Dispatch (`lib/execution/dispatch.ts`) — transition rules 4–5

`dispatchAttempt({applicationId, ownerId, approvalId})` is the single entry
point, reached only through `POST /api/jobs/[id]/execute`. In order:

1. **Ownership and provenance**: application belongs to the caller, and its
   `acceptedRow.decision === "accepted"` — a defensive, structural re-check
   that every application this engine can ever touch originated from
   CLAUDE.md rule 1's manual-URL ingestion, not merely assumed.
2. **Approval binding**: the approval belongs to this application and owner,
   and `application.currentReviewId === approval.reviewId` — refuses an
   approval whose review was since superseded (e.g. by a reinspection) even
   if the approval row itself still looks individually "valid".
3. **Validity**: `approvalValidityReason(approval) === "valid"` (not
   expired/revoked/consumed), state is `APPROVED`, mode isn't `"live"`.
4. **Plan-currency check**: the application's *current* `ApplicationPlan`
   must still be the exact one (`plan.id === approval.review.planId`) the
   approval was granted against, with no `missingInformation`/
   `validationErrors` — detects a reinspection or an edit that happened
   after approval but hasn't yet produced a fresh `Review`/`Approval` pair.
5. **One short transaction** (transition rule 4's "commit before external
   work"): `UPDATE approvals SET consumedAt = now() WHERE id = ? AND
   consumedAt IS NULL` (an `updateMany` guard — zero rows affected means
   "already consumed", turned into a `DispatchError`, the same free
   concurrency protection pattern as `grantApproval`), creates the `Attempt`
   row (`status: "dispatching"`), transitions the workflow to `SUBMITTING`,
   appends an `execution_initiated` audit event. **This transaction commits
   before the executor ever runs** — no database transaction is ever held
   across browser I/O, exactly transition rule 4's requirement.
6. **Then, outside any transaction**, the selected executor runs. If it
   throws, the outcome becomes `{status: "unknown", reason: <error
   message>}` — an executor crash mid-flight is treated exactly like "the
   send was uncertain," per transition rule 5, never assumed to have failed
   or succeeded.
7. **`resolveAttempt()`** (a second, separate transaction) maps the outcome
   to a terminal state: `confirmed → SUBMITTED`, `unknown → UNKNOWN`,
   `rejected`/`failed → FAILED` — and appends either a `confirmation_received`
   or `unknown_outcome` audit event.

A partial unique index on `Attempt` (pre-existing from Phase 3,
`prisma/migrations/*_attempt_partial_unique/`) restricts an application to at
most one `dispatching`/`unknown`/`confirmed` attempt at a time — this is what
gives "exactly one Attempt row under concurrent dispatch" for free from an
existing constraint, verified by `tests/review-approval-execution.spec.ts`'s
and `tests/phase6-performance.spec.ts`'s concurrent-dispatch tests.

## 4. What a confirmed outcome requires

See `docs/RECONCILIATION.md` for `classifyConfirmation()` — the short version
relevant here: `SyntheticEmployerExecutor` never maps "the submit click
didn't throw" to `confirmed`. It waits (3s) for a result panel, reads its
text, and only a positive pattern match (`"Reference #..."`-shaped) becomes
`confirmed`; a validation-error banner, known rejection phrasing, no panel at
all, or unparseable text all become `rejected` or `unknown` — never silently
`confirmed`.

## 5. Test coverage

- `tests/review-approval-execution.spec.ts` — simulated and synthetic-employer
  happy paths (the latter a real local browser round trip), reinspection
  revoking a prior approval, expired/revoked/already-consumed rejection,
  double-grant rejection, concurrent double-dispatch (exactly one wins),
  unknown→reconciliation→fresh-cycle, duplicate/closed/validation_error all
  classified as rejections not confirmations, live mode rejected at grant
  time.
- `tests/approval-security.spec.ts` (item 6J, see `docs/PHASE_6_REPORT.md`
  §7) — cross-application/cross-owner approval misuse, tampered
  `payloadDigest`, stale `currentReviewId`, a superseded-plan dispatch
  attempt, a hand-crafted `mode: "live"` `Approval` row still refused at
  dispatch, `LiveExecutor` failing closed with a `global.fetch` spy proving
  zero calls, a crashed `SUBMITTING` attempt recovered to `UNKNOWN` never
  auto-retried, an ambiguous synthetic response never falsely confirmed, and
  the grep-based import-boundary check against `lib/agent/`.
- `tests/phase6-performance.spec.ts` (item 6K) — measured concurrency/latency
  numbers, see `docs/PHASE_6_REPORT.md` §8.
