# ApplyPilot AI | Implementation plan

**Review gate • 23 December 2026**  
This package contains planning only. Leave upstream unchanged. Start downstream engineering only after review. Keep production dispatch off until the release criteria pass.

## Decisions for review

| Decision | Recommendation | Reason |
|---|---|---|
| Reuse boundary | Retain the TypeScript workspace and evaluate form helpers and resume rendering separately | The existing runner combines discovery, model actions and approval decisions |
| Deployment | Start local, single candidate, separate preparation and dispatch permissions | Limits exposure of personal files and signed-in sessions |
| First adapter | Greenhouse, then Lever | Prove one end-to-end workflow before multiplying browser paths |
| Review experience | Preview locally and populate personal data only after approval | Forms may transmit information during typing or upload |
| Recovery | Lock unclear outcomes for evidence-based reconciliation | An automatic retry can reach an employer twice |

## Proposed eight-week sequence

Estimates assume one engineer and synthetic test environments. The exit evidence controls progression. Defer the second adapter if the first requires longer.

| Week | Work and dependency | Exit evidence |
|---|---|---|
| 1 | After review, create a separate downstream repository at the [reviewed revision](https://github.com/Deveshu04/roleflow/commit/efa575778fa64014fa3922bcf7430fe6229b407f). Preserve MIT notices. Verify full dependency graph and scripts. Isolate all external traffic before running baseline tests. | Record SHA, lockfile diff, SBOM, scans, lint, typecheck, test and build results. Document any existing failures. |
| 2 | Retire search, Autopilot and autoSubmit across UI, routes, request types, stored runs and tools. Implement owner sessions, manual import ledger and posting identity. | T1 and T2 pass. No provider receives searches. Every queued posting has an explicit input row. |
| 3 | Add PostgreSQL migrations, outbox, preparation leases and audit history. Build versioned profile intake with source evidence. | Restore rehearsal, duplicate import race and interrupted preparation pass. Old search results cannot enqueue work. |
| 4 | Add evidence-linked matching, tailoring, structured answers and review snapshots. Use a deterministic provider stub before optional live inference. | T7 passes. Each claim has a source, edits create new versions and missing facts pause work. |
| 5 | Build Greenhouse inspector and restricted browser worker against fixtures. Classify reads, uploads, intermediate writes, final operation and receipt. | Network recorder proves no personal data reaches the employer before approval. Unsupported forms pause. |
| 6 | Add owner review UI, single-use grants, dispatch ledger and outcome reconciliation. Use a simulated employer only. | T2–T5 pass under concurrency, expiry, changes, rejection and crashes. |
| 7 | Add Lever only if Greenhouse passes. Implement history, telemetry, cost budgets, deletion and incident controls. | T6–T9 pass per supported adapter. Publish limitations for each unqualified flow. |
| 8 | Package local deployment, rehearse recovery, record a synthetic demo and publish measured evaluation notes in the downstream project when authorized. | All release gates documented. Independent review of sample receipts and denied requests. No live application needed for the demo. |

## Deployment and rollback

1. Package a loopback-only Next.js service, PostgreSQL, Redis, a preparation worker and a restricted dispatch worker in Compose. Keep the interactive browser visible locally when needed. Expose no database, queue or browser debugging port publicly.
2. Use separate secrets and service roles. Pin container and browser versions. Make staging synthetic, deny external employer traffic and use fake model responses in CI. Keep dispatch disabled by default in every environment.
3. Run CI checks in [Testing strategy](TESTING_STRATEGY.md). Back up the database and private objects together. Apply additive migrations and verify health, queue lag, outbox delivery and log redaction before enabling workers.
4. Enable only qualified adapters. Stop on unrecognized form changes, missing approvals, unexpected outbound operations or unresolved attempts. Monitor queue age, cost per draft, blocked actions and UNKNOWN counts separately from confirmed submissions.
5. On rollback disable dispatch first, invalidate grants, drain preparation tasks and restore the previous compatible image. Preserve the attempt ledger. Compare restored records with audit events and reconcile in-flight work. Never restore the upstream auto-submit path.

## Review packet

Read [requirements](PRODUCT_REQUIREMENTS.md), [architecture](ARCHITECTURE.md), [security findings](SECURITY.md), [data model](DATABASE_DESIGN.md) and [test gates](TESTING_STRATEGY.md) together. The two mandatory rules apply across every milestone and environment.

For a future CV, distinguish upstream features from downstream work. Record fixture count, adapter versions, denied attempts and crash outcomes. Claim only measured behavior and identify simulated submissions explicitly.

