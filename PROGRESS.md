# PROGRESS.md — ApplyPilot AI

Tracks the `docs/IMPLEMENTATION_PLAN.md` eight-week sequence. Each milestone lists
its exit evidence and whether that evidence has actually been produced (not just
planned).

## Week 1 — Repository foundation — **complete (Phase 1)**

Plan text: *"After review, create a separate downstream repository at the reviewed
revision. Preserve MIT notices. Verify full dependency graph and scripts. Isolate
all external traffic before running baseline tests."*
Exit evidence required: *"Record SHA, lockfile diff, SBOM, scans, lint, typecheck,
test and build results. Document any existing failures."*

Date: 2026-12-23.

- [x] Repo confirmed at the reviewed revision: `efa5757` on `main`, working branch
      `applypilot-development`, `upstream` remote = `https://github.com/Deveshu04/roleflow.git`.
- [x] MIT license intact and untouched (`LICENSE`, copyright Deveshu Pathak).
- [x] Node/npm compatibility verified: Node `v24.17.0`, npm `12.0.1` against
      `engines.node >=20.9.0`.
- [x] Full codebase read: `app/`, `lib/` (agent, jobs, resume, store, safety
      modules), `tests/`, config files. Architecture understood and cross-checked
      against `docs/ARCHITECTURE.md` and `docs/SECURITY.md`'s claims — all code
      citations in those docs verified accurate against this checkout.
- [x] Dependency graph verified: `npm ci --ignore-scripts`, `npm ls <each direct dep>`,
      `npm explain sprintf-js`, `npm explain cross-spawn`.
- [x] Install scripts reviewed before approval: only `fsevents` (native macOS
      binding via tailwindcss→chokidar) and `unrs-resolver` (native resolver via
      eslint-config-next) had install scripts; both reviewed and approved via
      `npm install-scripts approve`, both dev-only.
- [x] `npm audit --json` run and read in full (18 findings: 2 low, 11 moderate,
      3 high, 2 critical). `npm audit fix` (no `--force`) applied — 17/18 resolved
      within existing semver ranges, including the critical Next.js RCE pair.
      1 unresolved: `zod` high-severity memory-exhaustion advisory, fix requires a
      major v3→v4 bump — deliberately deferred, documented in `CLAUDE.md`.
- [x] Lockfile metadata drift (`roleflow-demo`/`0.1.0` vs. `roleflow`/`1.0.0`,
      flagged in `docs/SECURITY.md`) — confirmed real, self-corrected by
      regenerating the lockfile; no longer present.
- [x] Baseline checks run and passing on this checkout:
  - `npm run lint` → clean, 0 problems.
  - `npm run typecheck` → clean (`next typegen && tsc --noEmit`).
  - `npm run build` → production build succeeds (Next.js 16.5.3 / Turbopack),
    11 routes compiled (9 API routes, `/app`, `/_not-found`, `/icon.svg`).
  - `npm test` → 11/11 Playwright tests pass (`tests/agent-engine.spec.ts`,
    `tests/url-safety.spec.ts`), fixture-based, no live network, no app server
    required, chromium installed via `npx playwright install chromium`.
- [x] Existing bugs/architectural issues documented in `CLAUDE.md` under "Known
      scope violations": S1 (`autoSubmit` bypasses human approval, in
      `runner.ts`'s `ready_to_submit`), S2 (job discovery via `searchJobs` in
      `autopilot.ts`/`search.ts`/`web.ts`/`linkedin.ts`), S3 (label-text-only
      submit classification in `actions.ts`).
- [x] SBOM generation — **done in Phase 2**. `npm sbom --sbom-format cyclonedx`
      run 2026-12-23, 420 components, `docs/sbom/sbom-2026-12-23.cyclonedx.json`.
- [ ] "Isolate all external traffic before running baseline tests" — **partially
      done**. Tests themselves make no live network calls (verified: fixture-based,
      no real ATS/LinkedIn/employer traffic). Install and audit commands
      (`npm ci`, `npm audit`, `npx playwright install`) did reach the public npm
      registry and Playwright's CDN — this session had no network-isolation
      sandbox available for that part. Flagging as a gap against the plan's letter,
      not a safety issue (no job-site or OpenAI traffic occurred).
- [ ] Separate downstream repository — **not done as a distinct repo**. Work is
      happening in this checkout (`/Users/roshan/Projects/applypilot-ai`, branch
      `applypilot-development`) rather than a newly created separate repository.
      Flag for the user to confirm this branch is the intended "downstream
      repository," or whether an actual new repo should be created.

**Blockers / open questions carried from Phase 1 (status after Phase 2):**
1. Working on `applypilot-development` branch in place, not a literal separate
   repo — still open; unresolved, carried forward, not a Phase 2 blocker.
2. zod v3→v4 upgrade — **resolved in Phase 2** (see Week 2 below).
3. SBOM — **resolved in Phase 2** (see above).
4. `video/` (Remotion demo project) — still explicitly out of scope; untouched
   in Phase 2; confirm treatment before any release.

## Week 2 — Remove discovery/autoSubmit, add manual import ledger — **complete (Phase 2)**

Plan text: *"Remove automatic job discovery and auto-submission. Build manual job
URL ingestion (single/multi/CSV) with validation, dedup, ATS detection and an
audit ledger. Harden the approval gate."*
Exit evidence required: *"Changed files, architectural decisions, removed
functionality, test results, remaining security issues, Phase 3 readiness."*
See `docs/PHASE_2_REPORT.md` for the full writeup.

Date: 2026-12-23.

- [x] Automatic job discovery removed entirely: `lib/jobs/search.ts`,
      `lib/jobs/web.ts` (OpenAI web-search discovery), `lib/jobs/linkedin.ts`
      (LinkedIn scraping, search and detail-fetch both), `lib/agent/autopilot.ts`,
      `app/api/autopilot/route.ts`, `app/api/jobs/search/route.ts`,
      `AutopilotPanel.tsx`/`SearchPanel.tsx` all deleted. `lib/ai.ts`'s
      `webSearch()` helper removed (its only caller was deleted).
      **Decision:** LinkedIn dropped entirely as a job source, not kept for
      manual-URL import — see `CLAUDE.md`'s "Phase 2 — scope violations
      resolved" section for the rationale.
- [x] `autoSubmit` removed entirely (not flagged off): no type, API parameter,
      UI control or runner branch named `autoSubmit` remains.
      `app/api/applications/route.ts` now rejects `autoSubmit: true` with a 400
      before any job lookup (`tests/approval-gate.spec.ts`). `runner.ts` always
      waits for `waitForUser` before a submit click.
- [x] Approval invalidation on mid-run edits: if `fill_fields` changes the form
      after approval but before the submit click, `ctl.approved` resets to
      `false` and the agent must ask again.
- [x] S3 (click classification) improved: approval gate now requires either
      `isSubmitLike()` (label-text regex) **or** the new `isFormSubmitControl()`
      (DOM-structural: native submit control inside a `<form>`) —
      `tests/agent-engine.spec.ts` covers a mislabeled native submit button and
      a button outside any form. Not yet the full verified-receipt model
      (`docs/DATABASE_DESIGN.md`'s `attempts`/reconciliation design) — that's
      Phase 5/6 work; this narrows the gap, it doesn't close it.
- [x] Manual job URL ingestion built: `lib/jobs/url.ts` (normalize/validate),
      `lib/jobs/csv.ts` (CSV preview parsing), `lib/jobs/ingest.ts`
      (orchestration: dedup within-batch and against the store, concurrency-
      limited, serialized via an in-process lock, append-only `import_rows`
      ledger). Routes: `app/api/jobs/import/route.ts` (batch import),
      `app/api/jobs/import/preview/route.ts` (CSV preview, no network, nothing
      persisted). ATS detection narrowed to Greenhouse/Lever/Ashby/generic
      (`detectAtsPlatform` in `lib/jobs/ats.ts`).
- [x] UI replaced: `AddJobsPanel.tsx` (paste/CSV tabs, per-row processing
      status) replaces `SearchPanel.tsx`/`AutopilotPanel.tsx`; `app/app/page.tsx`
      rewritten around "Add jobs" → "Job queue" → "History" flow; no visual
      redesign beyond swapping the removed panels.
- [x] zod `3.24.1` → `4.6.7`: closes the last Phase 1 finding
      (GHSA-mrhx-c7xc-m3w5). Verified statically (typecheck/build/lint) and at
      runtime (`openai/helpers/zod`'s `zodTextFormat` JSON-schema shape and
      `schema.parse()`/rejection behavior both confirmed unchanged for this
      codebase's schema shapes). `npm audit --json` → zero vulnerabilities at
      every severity (`docs/sbom/npm-audit-2026-12-23.json`).
- [x] Tests added: `tests/job-import.spec.ts` (URL normalization, CSV parsing,
      dedup, >10-row rejection, concurrent-import race), `tests/approval-gate.spec.ts`
      (`autoSubmit` rejection), two new cases in `tests/agent-engine.spec.ts`
      (`isFormSubmitControl`). `tests/global-setup.ts` isolates every test run
      into a fresh temp `ROLEFLOW_DATA_DIR`, never the real `data/` directory.
- [x] Verification: `npm run lint` / `npm run typecheck` / `npm run build` /
      `npm test` (26/26 passing) / `npm audit --json` (0 vulnerabilities) all
      run clean on this checkout as of 2026-12-23.
- [ ] Not done in Phase 2 (explicitly out of scope): PostgreSQL migration
      (Phase 3), verified-receipt submission model (Phase 5/6), `public/landing/`
      marketing page update, demo video reshoot — all flagged as follow-ups in
      `README.md`/`docs/PHASE_2_REPORT.md`.

## Week 3 — PostgreSQL migrations, outbox, preparation leases, profile intake — not started

## Week 4 — Evidence-linked matching/tailoring/review snapshots — not started

## Week 5 — Greenhouse inspector + restricted browser worker — not started

## Week 6 — Owner review UI, single-use grants, dispatch ledger, reconciliation — not started

## Week 7 — Lever adapter, history, telemetry, cost budgets, deletion, incident controls — not started

## Week 8 — Packaging, recovery rehearsal, synthetic demo, release notes — not started
