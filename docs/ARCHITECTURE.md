# ApplyPilot AI | Architecture review

**Decision requested • 23 December 2026**  
Reuse Roleflow’s document and form handling selectively. Replace how work enters the system and how it reaches an employer before permitting live operation.

## What the upstream project does

Reviewed [Deveshu04/roleflow](https://github.com/Deveshu04/roleflow/tree/efa575778fa64014fa3922bcf7430fe6229b407f) at the revision identified by GitHub, efa575778fa64014fa3922bcf7430fe6229b407f. This is a static review of selected files visible on main. The Git transport failed certificate verification. No local checkout, install, runtime tests or dependency scan took place. The lockfile view ended partway through the file.

The [upstream design](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/docs/ARCHITECTURE.md) describes one local Next.js application. The workspace polls route handlers, which call job, resume, AI and browser modules. OpenAI processes structured data and browser observations. A visible Chrome profile retains sessions and a separate headless instance renders documents. JSON and files under the data directory hold personal information. There is no external queue or database in that design.

| Evidence | Decision for ApplyPilot |
|---|---|
| [Autopilot](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/autopilot.ts) calls searchJobs and passes autoSubmit to startApplication. The API tree includes import and search. | Keep single-posting import behind a new admission check. Remove search, Autopilot and web-search tools from the product build. |
| [Application API](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/app/api/applications/route.ts#L19-L25) and [Autopilot API](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/app/api/autopilot/route.ts#L18) accept autoSubmit. The [runner](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/runner.ts#L285-L305) can set approved without waiting. | Reject the legacy setting, retire general approval replies and isolate dispatch. The README promise alone cannot establish compliance. |
| [Actions](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/actions.ts#L249) classify clicks by label. The [runner](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/runner.ts#L311-L322) uses a click flag and model outcome. | Keep field mapping and validation. Allow only adapter-defined operations and require positive receipt evidence. |
| [Store](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/store.ts) serializes local writes. Live control uses a process registry in [runner](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/runner.ts). | Move durable transitions into PostgreSQL. Reconstruct the form after interruption and compare it with the reviewed version. |
| [Browser](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/browser.ts) persists a profile and intercepts requests. | Use an isolated context per run. Keep sign-in manual. Reuse snapshot structure after redaction. |
| Resume parsing, tailoring and rendering appear in the design. | Evaluate each against synthetic profiles before reuse. A new claim must point to verified facts. |

## Proposed runtime

Use a TypeScript modular application with separate browser processes. PostgreSQL owns state. Redis carries disposable BullMQ work references. A model may suggest text or field mappings and has no submission tool.

```mermaid
flowchart TD
  U[Candidate] --> W[Next.js review and import]
  W --> D[(PostgreSQL)]
  D --> O[Outbox relay]
  O --> Q[BullMQ]
  Q --> P[Preparation worker]
  P --> M[Model gateway]
  P --> B[Isolated form inspector]
  P --> D
  W --> G[Approval service]
  G --> D
  D --> S[Single-use dispatch worker]
  S --> E[Restricted network gateway]
  B --> E
  E --> A[Verified posting]
```

Only the import route creates posting records. The relay publishes committed work IDs. Workers reload owner, posting and state before acting. The preparation worker reads a posting, extracts requirements, validates model output with Zod and renders a versioned draft. Its browser may inspect the form without candidate data. Keep personal values in local preview until approval to avoid premature uploads or autosave.

The dispatch worker claims an approved attempt directly from PostgreSQL. It verifies the live destination and form, applies the reviewed values, checks them again and releases one matching final request. Each adapter must describe permissible intermediate requests, final operation and receipt. If these cannot be distinguished, offer manual completion. Browser controls and network rules must both enforce this boundary.

## Proposed API contracts

| Operation | Input → behavior |
|---|---|
| POST /imports | Explicit URL rows and request key → accepted, duplicate or rejected per row |
| GET /applications/{id} | Owner only → status, sanitized timeline and review version |
| PATCH /applications/{id}/draft | Expected version and changes → new snapshot, revoke prior grant |
| POST /applications/{id}/approve | Authenticated user gesture, review ID and digest → one short-lived grant or conflict |
| POST /applications/{id}/cancel | Revoke unclaimed work. Report in-flight uncertainty honestly. |
| POST /applications/{id}/reconcile | Record evidence for an uncertain result. No dispatch authority. |

Start with Next.js route handlers, Prisma, Playwright and the existing OpenAI integration behind a typed interface. Add Claude after the same evaluation passes. Defer Fastify, vector storage and orchestration frameworks until measured needs justify extra services. See [storage](DATABASE_DESIGN.md) and [security](SECURITY.md).

## Implementation status (Phase 3, 2026-12-23)

The proposed runtime above is implemented: Next.js route handlers write to
PostgreSQL (via Prisma 7, `lib/db.ts`), a transactional outbox
(`lib/queue/outbox.ts`) relays committed work into BullMQ (`lib/queue/queues.ts`),
and an independent worker process (`lib/queue/worker.ts`, also packaged as a
Docker Compose service) consumes it. No web-search or job-discovery tool exists
anywhere in the codebase — unchanged from Phase 2.

Two deliberate differences from this sketch, both explained in full in
`docs/PHASE_3_REPORT.md` and `docs/DATABASE_DESIGN.md`'s "Implementation
status" section:
- The "isolated form inspector" / "restricted network gateway" / single-use
  dispatch worker in the diagram above is **Phase 5/6 scope, not yet built**.
  Phase 3 instead keeps the existing Phase 2 approval-gated browser agent
  (`lib/agent/runner.ts`) as the only path to a submit click, and adds a
  second, independent kill switch (`LIVE_SUBMISSION_ENABLED`, default
  `false`) in front of it — so live submission stays disabled regardless of
  approval until that verified-receipt model exists.
- The proposed `work_items` table (stage/lease/retry) is implemented instead
  as `BackgroundTask` + BullMQ's own retry/backoff/dead-letter machinery,
  which was explicitly requested by Phase 3's instructions and subsumes the
  proposed design.

The API contracts table below remains the Phase 5/6 target shape; Phase 3's
actual route handlers (`applications/*`, `jobs/import*`, `profile/*`,
`resume/*`, `health`, `ready`) are the Phase 1/2 surface, unchanged, now
backed by the database above instead of JSON files.

## Implementation status (Phase 4, 2026-12-24)

The "Model gateway" box in the proposed runtime diagram above is now
implemented: `lib/ai/gateway.ts`'s `generateStructured()`, behind which sit four
providers (openai/anthropic/ollama/mock) and seven agents (job analysis,
matching, evidence retrieval, resume tailoring, cover letters, screening
answers, factual validation). Full detail in `docs/AI_ARCHITECTURE.md`. This
is additive to Phase 3's runtime, not a change to it:

- The import route is still the only path that creates a posting record — the
  AI engine only ever reads an already-imported `Job`, never creates one.
- "A model may suggest text or field mappings and has no submission tool" is
  unchanged and now also true of every Phase 4 agent — none of `lib/ai/*` has
  any capability to act on a real application form; that remains exclusively
  `lib/agent/*`'s job, gated by the unchanged approval mechanism.
- The single-use dispatch worker / restricted network gateway / isolated form
  inspector in the diagram remain Phase 5/6 scope, exactly as the Phase 3
  status note above says — Phase 4 did not touch that boundary.
- `runAiPipeline()` (`lib/ai/orchestrator.ts`) is the "preparation worker" box
  made concrete for the AI-generation stage specifically: it reads a posting,
  extracts requirements (`JobAnalysisAgent`), validates model output with Zod
  schemas at every step, and renders a versioned draft (`Draft`/`Document`) —
  exactly the proposal's own description of that box's job, now implemented.

## Implementation status (Phase 5, 2026-12-24)

The "Isolated form inspector" box in the proposed runtime diagram above is now
implemented: `lib/browser/` adds isolated per-application Playwright sessions
(`lib/browser/sessions/manager.ts`), ATS platform detection, a typed
`FormSnapshot` inspection layer, ~30-category field classification, answer
mapping against verified facts/preferences, a centralized action-safety
policy, and an immutable/versioned `ApplicationPlan`. Full detail in
`docs/BROWSER_ARCHITECTURE.md`; the audit of what was reused vs. built new in
`docs/BROWSER_AUTOMATION_AUDIT.md`. This is additive to Phases 3/4's runtime,
not a change to it:

- `runBrowserInspectionPipeline()` (`lib/browser/orchestrator.ts`) is the
  "Isolated form inspector" box made concrete: it reads a posting's
  `applyUrl`, inspects the live form without ever filling or submitting it,
  and writes a versioned plan — exactly the proposal's own description of
  that box's job ("may inspect the form without candidate data").
- The "Restricted network gateway" and "Single-use dispatch worker" boxes,
  and the API contracts table's `approve`/`cancel`/`reconcile` endpoints,
  remain **Phase 6 scope, not yet built** — this is the one piece of the
  original sketch Phase 5 deliberately did not touch. The existing Phase 2
  approval-gated browser agent (`lib/agent/runner.ts`) is still the only path
  to a real submit click, still behind `LIVE_SUBMISSION_ENABLED` (default
  `false`), exactly as Phase 3 left it.
- "A model may suggest text or field mappings and has no submission tool" is
  unchanged and now also true of `lib/browser/mapping/`: field classification
  is deterministic keyword/regex matching, never a model call, and answer
  mapping only ever produces a *proposed* answer for human review — nothing
  in `lib/browser/*` can act on a real form (`fillField`/`clickElement`/
  `uploadFile` are never called from the live inspection pipeline).
- A new, separate `ApplicationPlan` Prisma model carries the inspector's
  output, not a repurposing of the `Review`/`Approval`/`Attempt` models the
  diagram's still-unbuilt dispatch worker will eventually need.

## Implementation status (Phase 6, 2026-12-24)

The "Approval service" and "Single-use dispatch worker" boxes above are now
implemented — `lib/review/`, `lib/approval/` and `lib/execution/` — using the
`Review`/`Approval`/`Attempt` models exactly as Phase 5 reserved them. Full
detail in `docs/APPROVAL_ARCHITECTURE.md`, `docs/SUBMISSION_ENGINE.md`,
`docs/RECONCILIATION.md`, `docs/APPLICATION_TRACKER.md` and
`docs/PHASE_6_REPORT.md`.

- **The approval service** (`G` in the diagram) is `lib/approval/service.ts`'s
  `grantApproval()`/`revokeApproval()`: "Create a grant with a proposed
  ten-minute lifetime, transition to APPROVED and append an event in one
  transaction" (`docs/DATABASE_DESIGN.md` transition rule 3) implemented
  almost verbatim, built on an immutable `Review` snapshot
  (`lib/review/snapshot.ts`) rather than the live, possibly-since-changed
  `ApplicationPlan` directly.
- **The dispatch worker** (`S` in the diagram) is `lib/execution/dispatch.ts`'s
  `dispatchAttempt()`: "revalidates the snapshot and conditionally consumes
  the grant. Insert one attempt and transition to SUBMITTING in the same
  transaction. Commit before external work" (transition rule 4) implemented
  exactly as specified.
- **The "restricted network gateway" (`E`) and "verified posting" (`A`) nodes
  are deliberately NOT built for a real destination.** The diagram's dispatch
  worker in this implementation only ever talks to one of two things: nothing
  at all (`SimulationExecutor`), or a local, in-memory-only HTML fixture
  loaded via `page.setContent()` with no `page.goto()` call anywhere
  (`SyntheticEmployerExecutor`) — never a real network request to any
  employer site. A third executor, `LiveExecutor`, exists as a placeholder
  for what would eventually implement the real gateway/verified-posting nodes,
  but it throws unconditionally with zero I/O and is unreachable through any
  current code path (`docs/PHASE_6_REPORT.md` §4 — four independent layers
  all refuse `ExecutionMode.live`). Building the real gateway described by
  this diagram — one that can distinguish a permissible intermediate request
  from "one matching final request" against an actual employer's adapter —
  remains explicitly future work, not attempted this phase.
- **Reconciliation** (transition rule 6, "Reconcile UNKNOWN against employer
  evidence") is `lib/reconciliation.ts`'s `reconcileAttempt()` — always a
  human-supplied verdict, never an automatic process, exactly as "a database
  transaction cannot guarantee exactly-once delivery to an external site"
  requires.
- **The API contracts table's `approve`/`cancel`/`reconcile` endpoints are now
  built**: `POST /api/jobs/[id]/approve` (+ `DELETE` for the proposal's
  implied revoke), `POST /api/jobs/[id]/cancel`, `POST /api/reconciliation/
  [attemptId]` — plus `POST /api/jobs/[id]/execute` (dispatch) and
  `GET`/`POST /api/jobs/[id]/review`, `GET /api/tracker(/[applicationId])`,
  which the original sketch's table didn't separately enumerate.
- The legacy `lib/agent/runner.ts` path and `LIVE_SUBMISSION_ENABLED` are
  completely untouched by any of the above — a grep-based test
  (`tests/approval-security.spec.ts`) asserts no import crosses between
  `lib/execution`/`lib/approval`/`lib/review` and `lib/agent/runner`/
  `lib/agent/actions` in either direction.

## Implementation status (Phase 7, 2026-12-24)

Phase 7 is a presentation-layer addition, not a change to anything above:
a new `app/(shell)/` route tree (12 pages, a 33-component design system, a
command palette, and a fully client-side Demo Mode) sits alongside the
unchanged Phase 2–6 `/app` workspace. Nearly every page calls an API route
this document already describes; 5 new, thin, read-only (or revoke-only)
routes were added only where no read surface existed yet (AI analytics,
browser telemetry, profile versions, approved-answer memory), each wrapping
existing or newly-added pure query functions. No Prisma model/schema,
workflow transition, queue, or approval/execution/reconciliation rule
changed, and no new mutation path or safety check was added. Full detail:
`docs/FRONTEND_ARCHITECTURE.md`, `docs/DESIGN_SYSTEM.md`,
`docs/DEMO_MODE.md`, `docs/ACCESSIBILITY.md`, `docs/VISUAL_QA.md`,
`docs/PHASE_7_REPORT.md`.

Known gap, documented rather than silently left: the static landing page
(`public/landing/index.html`)'s two "Open Workspace"/"Start Applying" CTAs
still link to `/app`, not `/overview` — the new shell has no inbound link
from the marketing page yet.

