# ApplyPilot AI | Confirmation, crash recovery and reconciliation

**Phase 6, 2026-12-24.** Covers items 6E (crash recovery) and 6F
(confirmation classification + reconciliation) of `docs/PHASE_6_REPORT.md`.
Builds directly on `docs/SUBMISSION_ENGINE.md`'s dispatch flow and implements
`docs/DATABASE_DESIGN.md`'s transition rules 5–6: "Any uncertain send... becomes
UNKNOWN. Never replay that attempt." / "Reconcile UNKNOWN against employer
evidence... Absence of a receipt alone is inconclusive."

## 1. Confirmation classification (`lib/execution/confirmation.ts`)

The governing rule, stated in the module's own doc comment: **never treat a
button click alone, or the absence of an error, as confirmation.**
`classifyConfirmation({resultVisible, resultText, validationErrorVisible,
receiptRef?})` requires *positive* pattern-matched evidence:

| Input | Outcome |
|---|---|
| `validationErrorVisible` | `rejected` — "The form reported a validation error after submission." |
| No result panel appeared within the wait window | `unknown` — "No confirmation panel appeared within the wait window." |
| Result text matches `/already applied/i` | `rejected` — duplicate |
| Result text matches `/no longer accepting\|closed\|position.*filled/i` | `rejected` — posting closed |
| Result text matches `/reference\s*#[a-z0-9-]+/i` | `confirmed`, with `receiptRef` |
| Anything else (unparseable, ambiguous wording) | `unknown` — "didn't match any known confirmation or rejection pattern" |

Every branch other than the explicit reference-number match is a rejection or
an unknown — there is no fallback branch that defaults to `confirmed`. The
`ambiguous` synthetic fixture (`"Thanks."`, a result panel that *did* appear
but says nothing parseable) and the `timeout` fixture (no panel ever appears)
both exercise this: neither is ever classified as `confirmed`, verified by
`tests/approval-security.spec.ts`'s "an ambiguous synthetic-employer response
is never falsely confirmed" test and `tests/review-approval-execution.spec.ts`'s
unknown-outcome test.

## 2. Crash recovery (`lib/execution/recovery.ts`) — item 6E

Phase 3 already has `lib/repo/applications.ts`'s `recoverIfOrphaned`, but its
semantics are specifically wrong for Phase 6's new durable states: that
function treats an application left at `READY_FOR_REVIEW`/`APPROVED` as
orphaned (because in the *legacy* runner's model, those states only exist
while an in-memory agent run is alive — losing that memory on restart really
does mean the work is abandoned). Phase 6's `READY_FOR_REVIEW`/`APPROVED` are
candidate-paced, meant to sit indefinitely waiting for a human. Reusing or
extending `recoverIfOrphaned` for Phase 6 would have incorrectly failed every
application sitting in review across a routine restart.

`recoverOrphanedExecutions(ownerId)` is narrower by design: it only looks for
an `Attempt{status: "dispatching"}` whose application is *still* `SUBMITTING`
— the one state that genuinely represents in-flight work that could die with
the process. For each, in its own transaction (best-effort — a concurrent
recovery pass or the original dispatch resolving at the last moment is not an
error, just "someone else got there first," caught and ignored): flips the
attempt to `unknown`, transitions the workflow to `UNKNOWN`, and appends an
`unknown_outcome` audit event reasoned `"recovered from an orphaned
SUBMITTING state"`. **Never auto-retried, never assumed failed or
succeeded** — exactly the same "uncertain send" treatment as a live executor
throw (`docs/SUBMISSION_ENGINE.md` §3.6).

This is called lazily, not on a timer: `lib/reconciliation.ts`'s
`listUnreconciledAttempts()` calls it before every read, the same
lazy-recovery-on-next-touch philosophy Phase 3's `recoverIfOrphaned` already
uses elsewhere.

`tests/review-approval-execution.spec.ts`'s "an unknown outcome requires
reconciliation" test and `tests/approval-security.spec.ts`'s crash-recovery
test both verify a `SUBMITTING` application that's had its `Attempt` manually
reset (simulating a crashed process) comes back as `UNKNOWN` on the next
`listUnreconciledAttempts()` call, never silently resolved either way.

## 3. Reconciliation (`lib/reconciliation.ts`) — item 6F

`listUnreconciledAttempts(ownerId)` — every `Attempt{status: "unknown",
reconciledAt: null}` for this owner, after the lazy recovery pass above.
**No automatic process ever reads from this list** — it exists purely to
drive `app/app/_components/ReconciliationPanel.tsx`.

`reconcileAttempt({attemptId, ownerId, outcome, notes?, evidence?})` is the
only way an `UNKNOWN` attempt is ever resolved, and it is always a deliberate,
human-supplied verdict against verified (sanitized) evidence — never a retry
of the same attempt:

| `outcome` | Meaning | Resulting workflow state | Resulting `Attempt.status` |
|---|---|---|---|
| `confirmed` | Employer-side evidence later proved the application went through | `SUBMITTED` (terminal) | `confirmed` |
| `non_delivery` | Verified the application never landed | `READY_FOR_REVIEW` — a **fresh** review+approval cycle, never a direct retry of the same attempt | `rejected` |
| `failed` | Unrecoverable (e.g. the posting is confirmed gone) | `FAILED` | `failed` |

Sets `reconciledAt`/`reconciledByActorType: "candidate"`/
`reconciliationNotes`, merges any supplied `evidence` under the attempt's
existing evidence (never overwrites it), and appends a
`reconciliation_completed` audit event. This directly implements transition
rule 6: "Absence of a receipt alone is inconclusive" (an `UNKNOWN` outcome
never auto-resolves to anything) and "require new review and approval" for a
verified non-delivery (never a bare retry).

### 3.1 Reconciliation Center UI

`app/app/_components/ReconciliationPanel.tsx` lists every unreconciled
attempt (hidden entirely when the list is empty) with Confirm/Non-delivery/
Failed resolution buttons, prompting for notes on each — there is no
one-click "retry" affordance anywhere in this panel, by design.

## 4. API routes

- `GET /api/reconciliation` — the pending-attempt queue.
- `POST /api/reconciliation/[attemptId]` — body `{outcome: "confirmed" |
  "non_delivery" | "failed", notes?, evidence?}`, 400 if `outcome` isn't one
  of the three allowed values.
