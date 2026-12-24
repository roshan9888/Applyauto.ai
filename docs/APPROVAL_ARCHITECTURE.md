# ApplyPilot AI | Approval architecture

**Phase 6, 2026-12-24.** Covers items 6A (Review Center UI), 6B (immutable
review snapshots) and 6C (one-time approval service) of
`docs/PHASE_6_REPORT.md`. This is the layer between a `READY_FOR_REVIEW`
application (produced by Phase 4's AI pipeline and Phase 5's browser
inspection) and an execution attempt (`docs/SUBMISSION_ENGINE.md`).

## 1. What this solves

CLAUDE.md rule 2 requires "explicit human approval for that exact application
and version" for every final submission, and rule binding instruction states
"starting a batch, answering a question, resuming a session, or a previous
approval grants no submission authority." Phase 3 modeled `Review`/`Approval`/
`Attempt` for exactly this but left them unused — no code created or
consumed a row in any of the three tables until Phase 6. This document is
that wiring: a frozen snapshot of exactly what's being approved (`Review`), a
single-use grant tied to that exact snapshot (`Approval`), and the dispatch
layer that can only ever consume a grant that still matches (`docs/
SUBMISSION_ENGINE.md`).

## 2. Review snapshots (item 6B)

`lib/review/snapshot.ts`'s `createOrRefreshReview({applicationId, ownerId,
actorType?})` is the only place a `Review` row is ever created. It:

1. Requires the application's workflow state to be `READY_FOR_REVIEW` and a
   current `ApplicationPlan` to exist (`getCurrentApplicationPlan` —
   Phase 5's `lib/browser/plan.ts`) with an associated `Draft`.
2. Snapshots, not references: `finalAnswers` (the plan's `proposedAnswers`),
   `documentRefs` (the draft's `Document` rows — kind/objectRef/
   contentDigest/mimeType), and `consentSelections` (every proposed answer
   with `category === "consent"`) are copied into the `Review` row as JSON,
   not foreign keys. A later edit to the plan or draft — even though neither
   is ever mutated in place by design — can never retroactively change what a
   past `Review` says was approved.
3. Computes `payloadDigest` via `lib/review/digest.ts`'s `canonicalDigest()`
   — a SHA-256 over a key-sorted canonical JSON serialization of
   `{applicationId, ownerId, draftId, profileVersionId, planId, planVersion,
   destination, formDigest, finalAnswers, documentRefs, consentSelections}`.
   This digest is what `grantApproval` later re-checks before it will issue a
   grant (§3) — the same tamper-evident-snapshot idea `docs/DATABASE_DESIGN.md`
   describes for `reviews.payload_digest`.
4. Is idempotent with one deliberate exception: if the application's current
   review still points at the same `ApplicationPlan` version *and has never
   had an approval granted against it*, calling this again returns the
   existing row rather than creating a duplicate. If any `Approval` has ever
   existed for that review — consumed, revoked, or merely expired — a fresh
   `Review` row is minted instead. This is forced by the schema itself:
   `Approval.reviewId` is `@unique`, so a review that already has an approval
   row (of any status) can never receive a second one. Discovered via
   test-driven development while writing `tests/review-approval-execution.
   spec.ts`'s reconciliation test (an `UNKNOWN` attempt must be able to return
   to `READY_FOR_REVIEW` and go through a *fresh* approve→dispatch cycle) —
   without this fix, that second cycle would fail with a database
   unique-constraint violation instead of a clean candidate-facing retry.
5. Inside one transaction: creates the `Review`, revokes any unconsumed,
   unrevoked `Approval` tied to the application's *previous* current review
   (with an `approval_revoked` audit event reasoned `"superseded by a new
   review snapshot"` — so re-inspecting or editing an application after
   approval doesn't silently orphan a stale grant, it explicitly kills it),
   updates `Application.currentReviewId`, and appends a `review_created`
   audit event.

`getCurrentReview(applicationId, ownerId)` is the read-only companion the API
route and tracker use.

## 3. One-time approval service (item 6C)

`lib/approval/service.ts`'s `grantApproval()` is the **only** place an
`Approval` row is ever created. Verifies, in order:

1. `mode !== "live"` — checked explicitly even though the parameter type
   (`Exclude<ExecutionMode, "live">`) already excludes it at compile time,
   because a caller could still pass the raw string through an unchecked API
   boundary. This is defense-in-depth #1 of three independent places live
   mode is refused (the other two: the `/api/jobs/[id]/approve` route's own
   `ALLOWED_MODES` allow-list, and `lib/execution/dispatch.ts` refusing to
   construct anything but `SimulationExecutor`/`SyntheticEmployerExecutor`).
2. Application ownership, that `reviewId` matches
   `application.currentReviewId` (the review being approved must still be the
   *current* one — reinspection revokes and replaces it, see §2.5), that the
   caller-supplied `payloadDigest` matches the stored review's own digest
   (the candidate must be approving what they actually saw, not a snapshot
   that moved under them), and that the workflow state is still
   `READY_FOR_REVIEW`.
3. Inside one transaction: creates the `Approval` row with `expiresAt = now +
   config.approvalExpirySeconds()` (env `APPROVAL_EXPIRY_SECONDS`, default
   600s / 10 minutes, per `docs/DATABASE_DESIGN.md`'s transition rule 3's
   "proposed ten-minute lifetime"), transitions the workflow to `APPROVED`,
   appends an `approval_granted` audit event.
4. **Concurrent double-grant protection is free from the schema**:
   `Approval.reviewId @unique` means two simultaneous `grantApproval()` calls
   for the same review race on a Postgres unique-constraint violation; the
   loser's `tx.approval.create()` throws `P2002`, caught and re-raised as
   `ApprovalError("An approval already exists for this review.")` — no
   application-level locking was written, none was needed.
   `tests/phase6-performance.spec.ts`'s 20-concurrent-grant test and
   `tests/review-approval-execution.spec.ts`'s "granting a second approval...
   fails" test both verify this.

`revokeApproval()` is explicit candidate cancellation (also used internally by
`createOrRefreshReview` on reinspection and by the `/api/jobs/[id]/cancel`
route): refuses to revoke an already-*consumed* approval (that ship has
sailed — an execution attempt already exists), is idempotent on an
already-revoked one (returns the current state rather than erroring, since
"revoke what's already revoked" is not a real error from the caller's
perspective), and returns the application to `READY_FOR_REVIEW` only if it
was still `APPROVED` (a revoke after dispatch has already moved the state
elsewhere is a no-op on the workflow side).

`approvalValidityReason(approval)` returns exactly one of `"valid"` /
`"expired"` / `"revoked"` / `"consumed"` — these are kept as **distinct,
auditable reasons**, never collapsed into a single boolean, because dispatch
(`docs/SUBMISSION_ENGINE.md`) and the Review Center UI both need to tell a
candidate *why* their approval can no longer be used.

## 4. Review Center UI (item 6A)

`app/app/_components/ReviewCenterPanel.tsx`, wired into `JobPanel.tsx`
directly after `BrowserInspectionPanel`. For an application at
`READY_FOR_REVIEW` or later:

- **"Prepare review"** button calls `POST /api/jobs/[id]/review` → renders
  the frozen `finalAnswers`, `consentSelections` and `documentRefs` from the
  `Review` row — never the live, possibly-since-changed plan.
- **Mode selector** offers only `simulated` and `synthetic_employer` — there
  is no `live` option in the UI at all, not merely a disabled one, mirroring
  `grantApproval`'s own refusal.
- **Approve** calls `POST /api/jobs/[id]/approve` with the review's own
  `id`/`payloadDigest` (read back from the loaded review, never
  re-entered by hand) and the selected mode. **Revoke** calls `DELETE` on the
  same route. **Execute** calls `POST /api/jobs/[id]/execute` with the
  granted `approvalId`.
- Displays the resulting `Attempt` (status, receipt reference, reason) once
  execution resolves.
- Carries an explicit, persistent notice: *"Every action in this panel is
  simulated or run against a local synthetic employer fixture — no data is
  ever sent to a real employer."* — stated once, not buried in a tooltip.

## 5. What this does not do

- Nothing here creates a submission authority that outlives one exact
  `Review`/`Approval` pair — approving a batch, or re-approving after any
  edit, is structurally impossible (§2.5, §3.2).
- This layer has no path to a real employer site. `grantApproval` refuses
  `mode: "live"`; see `docs/SUBMISSION_ENGINE.md` for how dispatch and the
  executors enforce that a second and third time.
- This is entirely separate from, and does not touch, the legacy
  `lib/agent/runner.ts` approval gate (`waitForUser`, `isSubmitLike`/
  `isFormSubmitControl`, `LIVE_SUBMISSION_ENABLED`) — a grep-based test in
  `tests/approval-security.spec.ts` asserts neither `lib/review/`,
  `lib/approval/` nor `lib/execution/` imports `lib/agent/runner` or
  `lib/agent/actions`, and vice versa.
