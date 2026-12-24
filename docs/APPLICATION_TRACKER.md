# ApplyPilot AI | Application tracker

**Phase 6, 2026-12-24.** Covers item 6G of `docs/PHASE_6_REPORT.md`. The
owner-facing view across every application's lifecycle — import through
review, approval, execution and (if needed) reconciliation.

## 1. Design: a read model, not a new table

`lib/tracker.ts` is deliberately a plain, paginated query layer — no new
Prisma model. Every field it returns is derived at query time from existing
rows (`Application`/`Job`/`MatchResult`/`Review`/`Attempt`/`Approval`), joined
through Prisma's `include`. This keeps the tracker from ever drifting out of
sync with the actual state machine (`lib/workflow/engine.ts`) or the
approval/execution rows it summarizes — there is nothing to keep
synchronized, because there is no duplicate copy of the data.

## 2. `listTrackedApplications(filters)`

```ts
type TrackerFilters = {
  ownerId: string;
  search?: string;       // matches Job.title or Job.company, case-insensitive
  state?: WorkflowState; // exact match
  sort?: "updatedAt" | "createdAt" | "matchScore"; // default updatedAt desc
  page?: number;         // default 1
  pageSize?: number;     // default 20, capped at 100
};
```

Returns `{items, total, page, pageSize}`. Each item flattens:

| Field | Source |
|---|---|
| `applicationId`, `jobId`, `company`, `title`, `state` | `Application`/`Job` |
| `matchScore` | `MatchResult.score` (Phase 4's deterministic match engine — never an LLM-assigned number, see `docs/AI_ARCHITECTURE.md`) |
| `preparedAt` | `Application.createdAt` |
| `reviewedAt` | latest `Review.createdAt` |
| `approvalStatus` | `"consumed"` / `"revoked"` / `"active"` / `null`, from the latest `Attempt`'s `Approval` |
| `executionMode` | latest `Attempt.executionMode` — always `"simulated"` or `"synthetic_employer"` today; the live path has no executable attempt to report (`lib/execution/liveExecutor.ts` never completes one) |
| `confirmationStatus` | latest `Attempt.status` |
| `lastActivityAt` | `Application.updatedAt` |
| `errorReason` | latest `Attempt.reason` |

**Simulated and real executions are never conflated** — `executionMode` is
always one of the two non-live values, so nothing in the tracker UI could
ever imply a real employer submission happened, by construction of the data
it reads, not by a display-layer label.

`getApplicationTimeline({applicationId, ownerId})` is the detail view: full
`checkpoint`, `matchResult`, every `Review` (each with its `Approval` and that
approval's `Attempt`, if any), and the complete append-only `auditEvents`
trail in sequence order.

## 3. UI

`app/app/_components/ApplicationTrackerPanel.tsx` — search box, state filter,
sort control, pagination, and a per-row **Cancel** button (hidden for
terminal states: `SUBMITTED`/`FAILED`/`CANCELLED`/`SKIPPED`). Wired into
`app/app/page.tsx` near the bottom, with a "Tracker" nav link.

Cancel calls `POST /api/jobs/[id]/cancel`
(`app/api/jobs/[id]/cancel/route.ts`): revokes any unconsumed approval first
(so it can never be dispatched after cancellation — reusing
`lib/approval/service.ts`'s `revokeApproval`, not a parallel implementation),
then transitions the workflow to `CANCELLED`, returning a 400 with the
current state if the transition isn't legal from wherever the application
currently sits.

## 4. API routes

- `GET /api/tracker?search=&state=&sort=&page=&pageSize=`
- `GET /api/tracker/[applicationId]` — 400/404-shaped error (not a 500) for a
  nonexistent or cross-owner application id.

## 5. Performance (measured, item 6K)

`tests/phase6-performance.spec.ts` seeds 100 application records for a single
owner and measures a cold page-1 listing: **100 records seeded in ~660–900ms
(varies by run/machine), page 1 of 20 returned in 4–16ms** — see
`docs/PHASE_6_REPORT.md` §8 for the exact numbers from the verification run
this report is dated against, and the honest caveat about what 100 rows does
and doesn't prove about the pagination query's scaling behavior at a much
larger size.
