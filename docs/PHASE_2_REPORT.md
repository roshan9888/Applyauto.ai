# Phase 2 Report — Manual Job Ingestion and Safety Controls

Date: 2026-12-23
Branch: `applypilot-development`
Scope: see the Phase 2 instruction block this phase was executed against (preserved
in full in the project's working notes); summarized by section below.

## 1. Summary

Phase 2 removed every upstream code path that violated ApplyPilot's two binding
product rules — "only process manually supplied job URLs" and "every submission
requires explicit human approval" — and replaced automatic job discovery with a
manual URL/CSV ingestion pipeline. This was done by deleting the violating code,
not by flagging it off. All verification gates (lint, typecheck, build, test,
audit) pass clean on this checkout.

## 2. Changed files

**Deleted:**
- `lib/jobs/linkedin.ts`, `lib/jobs/search.ts`, `lib/jobs/web.ts`
- `lib/agent/autopilot.ts`
- `app/api/autopilot/route.ts`, `app/api/jobs/search/route.ts`
- `app/app/_components/AutopilotPanel.tsx`, `app/app/_components/SearchPanel.tsx`

**Created:**
- `lib/jobs/url.ts` — URL parsing/validation (`parsePostingUrl`, `JobUrlError`)
  and normalization (`normalizeJobUrl`: strips hash, lowercases host, removes a
  fixed tracking-param set, sorts remaining params, strips trailing slash).
- `lib/jobs/csv.ts` — minimal RFC4180 CSV splitter and `parseJobUrlCsv`
  (header detection with fallback to first column, syntax-only validation,
  row cap).
- `lib/jobs/ingest.ts` — `importJobRows()`: concurrency-limited
  (`CONCURRENCY = 3`), per-row independent outcome, within-batch and
  against-store dedup (check-and-reserve with no `await` between check and
  set, closing the race window), an in-process `importLock` serializing
  concurrent import batches, and an append-only audit trail via
  `appendImportRows`/`listImportRows`.
- `app/api/jobs/import/preview/route.ts` — CSV preview endpoint, no network
  call, nothing persisted.
- `app/app/_components/AddJobsPanel.tsx` — paste/CSV-import UI with per-row
  processing status (replaces `SearchPanel.tsx`).
- `tests/job-import.spec.ts`, `tests/approval-gate.spec.ts`,
  `tests/global-setup.ts`.
- `docs/sbom/sbom-2026-12-23.cyclonedx.json`,
  `docs/sbom/npm-audit-2026-12-23.json`.

**Modified (non-exhaustive, grouped by concern):**
- Job discovery removal: `lib/jobs/ats.ts` (dropped LinkedIn branch, added
  `detectAtsPlatform`), `lib/jobs/details.ts` (dropped LinkedIn branch),
  `lib/ai.ts` (dropped `webSearch()`), `lib/agent/browser.ts` (dropped
  `linkedInMarker`/`linkedInSignedIn`), `app/api/browser/route.ts` (dropped
  `linkedin-login` action), `lib/agent/prompts.ts` (dropped LinkedIn
  instruction bullet), `lib/types.ts` (dropped `"linkedin"` from `JobSource`),
  `app/app/_components/ui.tsx` (dropped LinkedIn source label).
- `autoSubmit` removal: `lib/types.ts` (dropped field from `ApplicationRun`),
  `lib/agent/runner.ts` (dropped the autopilot/autoSubmit branches in
  `stepInput`, `ready_to_submit`, `startApplication`; added approval
  invalidation in `fill_fields`; broadened the submit gate in `click` to
  `isSubmitLike(label) || isFormSubmitControl(snap, id)`),
  `app/api/applications/route.ts` (explicit 400 rejection of
  `autoSubmit: true`), `app/app/_components/JobPanel.tsx` (dropped the
  autoSubmit checkbox).
- S3 hardening: `lib/agent/snapshot.ts` (added `formSubmit` detection to the
  in-page snapshot script), `lib/agent/actions.ts` (added
  `isFormSubmitControl`).
- Manual ingestion wiring: `app/api/jobs/import/route.ts` (rewritten for
  `{urls, source}`), `app/app/page.tsx` (rewritten around Add Jobs → Job Queue
  → History), `lib/store.ts` (added `import_rows` ledger functions),
  `lib/config.ts` (`dataDir` changed from property to function for test
  isolation).
- Dependency/security: `package.json`/`package-lock.json` (`zod` `^3.24.1` →
  `^4.6.7`), `playwright.config.ts` (`globalSetup`).
- Documentation: `README.md`, `CLAUDE.md`, `PROGRESS.md` (this phase's updates).

## 3. Architectural decisions

- **LinkedIn dropped entirely**, not retained for manual-URL import. The PRD's
  proposed adapters are Greenhouse/Lever/Ashby only, and LinkedIn's
  manual-detail fetch used the same signed-out scraping endpoint as its search
  function — keeping half of it would have contradicted "remove LinkedIn job
  scraping." The "Connect LinkedIn" browser UI and related agent instructions
  were removed with it.
- **Ingestion built on the existing JSON-file store**, not a new datastore.
  `import_rows` is an append-only ledger using the same lock/queue pattern as
  `saveRun`. An in-process `importLock` serializes concurrent import batches —
  sufficient for this app's single-process local-deployment target, but not a
  substitute for the cross-process atomicity `docs/DATABASE_DESIGN.md`'s
  Postgres migration will provide. This is documented in `CLAUDE.md` as a known
  limitation, not hidden.
- **Approval gate uses two independent signals**, OR-gated: the pre-existing
  label-text regex (`isSubmitLike`) and a new DOM-structural check
  (`isFormSubmitControl`, a native submit control inside a `<form>`, correctly
  handling the HTML-spec default of an untyped `<button>` being
  `type="submit"`). This is strictly more conservative than before (fires on
  either signal) without removing the existing check. It is explicitly **not**
  the full verified-receipt/reconciliation model in `docs/DATABASE_DESIGN.md`
  — that remains Phase 5/6 work.
- **Approval invalidation is same-run and lightweight**: if `fill_fields`
  changes form content after `ctl.approved` was set but before
  `ctl.submitClicked`, approval resets and a fresh `ready_to_submit` cycle is
  required. A full version-tracked review/digest system is Phase 3/4 work.
- **`config.dataDir` converted from property to function** specifically so
  tests can reliably redirect storage to a temp directory via a Playwright
  `globalSetup`, before any module-load-time reads of the real `data/`
  directory could occur.

## 4. Removed functionality

| Removed | Replacement / rationale |
|---|---|
| Autopilot (automatic job search loop) | None — manual URL/CSV import only |
| OpenAI-powered job discovery (`lib/jobs/web.ts`) | None — no web-search tool exists anywhere in the codebase now |
| LinkedIn job scraping (search + detail-fetch) | None — dropped entirely, see decision above |
| `autoSubmit` (type, param, UI, runner branches) | Every submission requires a fresh in-run `waitForUser` approval; legacy `autoSubmit: true` requests are rejected with 400 |
| "Connect LinkedIn" browser UI / `linkedInSignedIn` | None — no LinkedIn-specific browser state tracked |
| Label-text-only submit classification | OR-gated with DOM-structural `isFormSubmitControl` check |

## 5. Test results (2026-12-23, this checkout)

```
npm run lint        → clean, 0 problems
npm run typecheck   → clean (next typegen && tsc --noEmit)
npm run build       → production build succeeds (Next.js 16.5.3 / Turbopack)
npm test             → 26/26 Playwright tests pass
                       (tests/agent-engine.spec.ts, tests/url-safety.spec.ts,
                       tests/job-import.spec.ts, tests/approval-gate.spec.ts)
npm audit --json    → 0 vulnerabilities at every severity
                       (info/low/moderate/high/critical all 0)
```

All tests run against a fresh temp `ROLEFLOW_DATA_DIR` (`tests/global-setup.ts`)
and mock `global.fetch` for ATS calls — no real `data/` directory, no real job
site, no real OpenAI call, no real job application submitted at any point.

## 6. Remaining security issues

- **S3 (click classification) — improved, not closed.** The two-signal gate
  narrows the gap but the verified-receipt/reconciliation model
  (`docs/DATABASE_DESIGN.md`'s `attempts` table) is not implemented. Scheduled
  for Phase 5/6 per `docs/IMPLEMENTATION_PLAN.md`.
- **S4 (local-deployment assumptions) and S5** — unchanged from Phase 1/
  `docs/SECURITY.md`; not in Phase 2's scope.
- **Cross-process import-race protection** is only as strong as a single
  Node process's in-memory lock; true atomicity needs the Phase 3 Postgres
  migration (`docs/DATABASE_DESIGN.md`'s `import_rows` table design already
  anticipates this).
- **`public/landing/` marketing page** still describes pre-Phase-2
  functionality (search/autopilot) and has not been updated — flagged as a
  follow-up in `README.md`.
- **Demo video/screenshots** in `README.md` predate Phase 2 and still show the
  retired search/autopilot UI in places; a reshoot is a noted follow-up, not
  done this phase.
- `video/` (separate Remotion project) remains explicitly out of scope, per
  the Phase 1 and Phase 2 instructions.

## 7. Phase 3 readiness

Phase 2 leaves the following groundwork for Phase 3 (PostgreSQL migration):
- `import_rows`' shape already matches `docs/DATABASE_DESIGN.md`'s proposed
  table (decision: accepted/duplicate/rejected, per-row audit trail) — the
  migration should be close to a straight port from JSON-file rows to table
  rows.
- The ingestion service (`lib/jobs/ingest.ts`) is already isolated behind a
  single `importJobRows()` entry point with no UI/route code touching the
  store directly — swapping the storage backend should not require UI or route
  changes.
- The in-process `importLock` is a known placeholder for real transactional
  locking; this should be an explicit Phase 3 task, not an afterthought.
- No Phase 3 work (schema design, migrations, Prisma setup, or any actual
  PostgreSQL code) was started, per the explicit instruction to stop after
  Phase 2 verification.

## 8. Explicitly not done this phase (by instruction)

- No commit or push was made.
- Phase 3 was not started.
- No real job application was submitted, in testing or otherwise.
- No real candidate information was used in any test.
