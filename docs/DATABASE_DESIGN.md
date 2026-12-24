# ApplyPilot AI | Database design

**Proposal • PostgreSQL and Prisma • 23 December 2026**

## Implementation status (Phase 3, 2026-12-23)

This proposal is now implemented in `prisma/schema.prisma` (25 models, 10
enums, 4 migrations). The implementation follows this proposal's intent —
UUID primary keys (except `Job.id`, below), owner-scoped rows, immutable
evidence/review/document records, an append-only audit trail, the
transactional outbox, and the six transition rules under "Transition rules"
below — but some table and state names differ from the literal proposal text,
reconciled against Phase 3's own explicit instructions. Differences, not a
silent rewrite:

| This proposal | Actual implementation | Why |
|---|---|---|
| `postings` | `Job` | Phase 3's instructions explicitly named `Jobs` as a required model; kept the Phase 1/2 name rather than renaming a table every existing route/store function already references. |
| `work_items` (stage, lease_until, retry_count) | `BackgroundTask` + `OutboxEntry` (BullMQ-backed) | Phase 3's instructions specifically asked for Redis/BullMQ queues with their own retry/backoff/dead-letter mechanics, which subsumes the proposed lease-based `work_items` design — `BackgroundTask` tracks status/attempts/progress; the outbox guarantees delivery into BullMQ. |
| States: `PREPARING`, `READY_FOR_REVIEW`, `SKIPPED`, `UNKNOWN`, `SUBMITTED` (implied) | `WorkflowState` enum: `IMPORTED, QUEUED, PROCESSING, ANALYZED, NEEDS_INPUT, DOCUMENTS_READY, READY_FOR_REVIEW, APPROVED, SUBMITTING, SUBMITTED, UNKNOWN, FAILED, SKIPPED, CANCELLED` | Phase 3's instructions enumerated this exact 14-state list literally; implemented as given rather than the proposal's shorter sketch. `PROCESSING -> READY_FOR_REVIEW` is also a direct edge (not only via `ANALYZED`/`DOCUMENTS_READY`), since Phase 3's runner doesn't yet wire the full matching/tailoring pipeline that would populate those as distinct stops — Phase 4 scope; both routes are valid so Phase 4 can add the longer one without a schema change. |
| `Job.id` implied UUID (via "UUID primary keys") | `Job.id` is still the Phase 1/2 deterministic string (e.g. `web-acd32841-5d3`) | Changing `Job`'s id type would be invasive across the whole codebase for a capability (true multi-tenant Job identity) outside this phase's target: one local candidate. **Known limitation, not silently accepted:** the `(ownerId, provider, tenant, externalId)` unique index is correctly owner-scoped, but the primary key itself is not, so two different owners cannot both hold a `Job` row for the identical external posting today. Tested and documented explicitly in `tests/database.spec.ts`. A real fix needs a surrogate-key schema migration. |
| `approvals`, `attempts` reconciliation fully wired into live dispatch | `Approval`/`Attempt` modeled and migrated; nothing in the live runner creates or consumes them yet | The verified-receipt dispatch model these tables exist for is explicitly Phase 5/6 scope (`docs/IMPLEMENTATION_PLAN.md`); Phase 3 keeps live submission behind an additional, independent kill switch (`LIVE_SUBMISSION_ENABLED`, default `false`) rather than wiring partial, unverified dispatch logic ahead of that model. |
| `profile_versions`/`facts` wired into matching/tailoring | **Done in Phase 4** — `lib/ai/retrieval.ts`/`lib/ai/matching.ts`/`lib/ai/resumeTailoring.ts` read `Fact` rows for the candidate's current `ProfileVersion` (`ensureCurrentProfileVersion()`) | Was Phase 4 scope (`docs/IMPLEMENTATION_PLAN.md` Week 4); now complete, see `docs/PHASE_4_REPORT.md`. |
| `drafts.answers_ref`/`match_ref` | **Done in Phase 4** as `MatchResult` (own table, not an inline ref) + `Draft.validationStatus`/`validationReport` + `ApplicationAnswer` rows keyed to a `Draft` | `MatchResult` was added as its own table rather than an inline JSON ref on `Draft`, since it's also read independently by the match-analysis API route; `answers_ref` became the existing Phase 3 `ApplicationAnswer` table's `draftId` foreign key rather than a new ref column. |

Everything else in this document — the logical schema's intent, the six
transition rules, and the migration/retention principles — is implemented as
originally proposed. See `docs/PHASE_3_REPORT.md`/`docs/PHASE_4_REPORT.md` for
the full changed-files lists and `docs/LOCAL_DEVELOPMENT.md`/
`docs/DATABASE_MIGRATION.md` for how to run and migrate into it.

Phase 4 also added four tables not in the original proposal, all additive —
`job_analyses` (cached `JobAnalysisAgent` output, keyed by job + prompt version
+ description digest), `match_results` (the deterministic match engine's output,
keyed by application + profile version + job analysis), `ai_usage_events` (per-call
provider/model/task/tokens/cost/duration/retry/cache-hit accounting), and
`approved_answers` (the screening-answer memory, owner- and optionally
company-scoped). None of these replace or alter a proposed table — see
`docs/AI_ARCHITECTURE.md` for their role.

## Implementation status (Phase 5, 2026-12-24)

Phase 5 added two tables, both additive, neither replacing nor repurposing any
proposed table — see `docs/BROWSER_ARCHITECTURE.md` for their role:

- **`application_plans`** — an immutable, versioned snapshot of what the
  browser-inspection engine discovered and proposed for a real posting
  (platform, verified destination, form-snapshot digest, field/classification
  counts, proposed answers, missing information, validation errors, required
  human decisions). A new version supersedes (`supersededAt`) the previous one
  whenever the form-snapshot digest changes, invalidating any prior review of
  it. **This is deliberately not the proposal's `reviews` table** — `reviews`,
  `approvals` and `attempts` remain exactly as Phase 3 left them (modeled,
  migrated, unused by the live runner), still reserved for the Phase 6
  verified-receipt dispatch model this document's "Transition rules" section
  describes. `ApplicationPlan` only ever feeds the human-facing preview UI;
  nothing in `lib/browser/*` creates a `Review`, `Approval` or `Attempt` row.
- **`browser_telemetry_events`** — sanitized, owner-scoped observability events
  for the inspection pipeline (session opened/closed/crashed/recovered, ATS
  detected, form snapshot taken, field classification, answer mapping, plan
  created/invalidated, validation failed, fixture check), analogous in spirit
  to `audit_events` but scoped to browser-automation telemetry rather than the
  application state machine's audit trail.

The `QueueName` enum also gained `browser_automation`, alongside `ai_pipeline`
and the four Phase 3 queues — a separate queue so a slow or stuck browser
session never blocks AI-pipeline or ingestion work, exactly as Phase 3/4 kept
each concern on its own queue. No change to the `work_items`/`outbox`/
`BackgroundTask` design above.

The [upstream store](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/store.ts) uses files and process-local write coordination. Use PostgreSQL for authorization and work history, private encrypted storage for documents, and Redis only for replaceable work references.

## Logical schema

Use UUID primary keys, UTC timestamps, owner_id on candidate records and composite foreign keys including owner_id. Enforce ownership in the service and database. Store sensitive values encrypted. The following fields are in addition to standard identity columns.

| Table | Principal fields | Constraint or purpose |
|---|---|---|
| users | auth_subject, disabled_at | Unique subject |
| profile_versions | revision, verified_at, facts_ref | Unique owner and revision. Immutable once verified |
| facts | profile_version_id, source_ref, value_ref | Stable evidence for generated statements |
| import_rows | request_id, row_no, source, original_url_ref, actor_id, decision, posting_id | Unique owner, request and row. Source limited to paste or confirmed CSV. Only the interactive import service can insert. |
| postings | provider, tenant, external_id, canonical_url, description_digest | Unique owner, provider, tenant and external ID. Reserved for verified direct postings |
| applications | posting_id, accepted_row_id, state, version, current_review_id | Unique owner and posting. Enforce that the accepted row names that same posting |
| drafts | application_id, revision, profile_version_id, match_ref, answers_ref, fact_refs | Unique application and revision. New revision on edit |
| documents | draft_id, kind, object_ref, content_digest | Immutable bytes. Unique draft and kind |
| reviews | application_id, draft_id, destination, form_digest, payload_digest, created_at | Frozen review includes exact answers, consent selections, document digests and posting identity |
| approvals | review_id, actor_id, session_ref, approved_at, expires_at, revoked_at, consumed_at | One active grant per review. Require actor ownership and positive lifetime |
| attempts | application_id, approval_id, status, started_at, receipt_ref, reason | Unique approval. Partial unique index on application for dispatching, unknown or confirmed outcomes |
| work_items | application_id, stage, version, lease_until, retry_count | Unique application, stage and version. Preparation only |
| outbox | work_id, published_at, created_at | Unique work ID. Index unpublished entries |
| audit_events | application_id, sequence, actor_type, event, reason, occurred_at | Append-only for application roles. Unique application and sequence |

Index the review inbox by owner, state and updated time. Index expired leases and pending grants. Use database migrations for partial indexes. Keep approved snapshots immutable even when the candidate edits a later draft.

## Transition rules

1. A confirmed import records the input row. Resolve posting identity and atomically create or reuse the application. Only accepted rows enter PREPARING through the outbox.
2. PREPARING can pause in NEEDS_INPUT, fail before dispatch or produce READY_FOR_REVIEW. Recovery reuses verified checkpoints. SKIPPED closes unclaimed work.
3. Lock the application during approval. Verify the active owner, current review ID, digest, completeness and state. Create a grant with a proposed ten-minute lifetime, transition to APPROVED and append an event in one transaction. Edits, expiry or cancellation invalidate unused grants.
4. Dispatch locks the application and active grant, revalidates the snapshot and conditionally consumes the grant. Insert one attempt and transition to SUBMITTING in the same transaction. Commit before external work. Never hold a database transaction across browser I/O.
5. Recheck form and target immediately before dispatch. Proven pre-send changes require a fresh review. Explicit rejection returns to review with errors. A matching receipt permits SUBMITTED. Any uncertain send or stale SUBMITTING lease becomes UNKNOWN. Never replay that attempt.
6. Reconcile UNKNOWN against employer evidence. Confirm receipt or record verified non-delivery and require new review and approval. Absence of a receipt alone is inconclusive. A database transaction cannot guarantee exactly-once delivery to an external site.

## Migration and retention

Start empty by default. For opt-in migration, back up the local data first, validate profile versions and reconcile document counts and digests. Keep prior applications as read-only history for duplicate warnings. Never turn previous searches, sessions, approvals or queued runs into active imports. Quarantine ambiguous rows and verify restoration before switching storage.

Proposed defaults — delete temporary browser state on exit, purge optional diagnostics within 24 hours, retain drafts and receipts for 90 days after closure and minimize audit metadata after 180 days. Keep the master profile until deletion. Remove private objects with their records, expire backups within 30 days and reapply deletion records after restore. Restores start with dispatch disabled and all incomplete attempts under reconciliation.

