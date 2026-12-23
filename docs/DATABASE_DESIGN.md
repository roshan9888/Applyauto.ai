# ApplyPilot AI | Database design

**Proposal • PostgreSQL and Prisma • 23 December 2026**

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

