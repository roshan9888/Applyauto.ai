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

## Week 3 — PostgreSQL migrations, outbox, preparation leases, profile intake — **complete (Phase 3)**

Plan text: *"Migrate state to PostgreSQL with migrations. Add the transactional
outbox and preparation leases. Build structured candidate profile intake with
versioning and evidence."*
Exit evidence required: *"Schema, migrations, outbox design, profile intake
flow, test results, remaining risks."*
See `docs/PHASE_3_REPORT.md` for the full writeup.

Date: 2026-12-23.

- [x] PostgreSQL + Prisma 7 (a `@prisma/adapter-pg` driver adapter, Prisma 8's
      CLI is incompatible with this app's self-hosted migration workflow —
      see `CLAUDE.md`'s Phase 3 dependency note): 25 models, 10 enums, 4
      migrations, `lib/store.ts`'s public API unchanged.
- [x] Repository/service layers: `lib/repo/applications.ts` (`acceptImportedJob`
      — one transaction replaces Phase 2's in-process `importLock` with a real
      database unique-constraint guarantee; `recoverIfOrphaned` crash
      recovery), `lib/repo/profile.ts` (versioning/evidence snapshots).
- [x] Transactional outbox + Redis/BullMQ: 4 queues (job ingestion, job
      extraction, resume parsing, document preparation), idempotent workers,
      exponential backoff, dead-lettering, cooperative cancellation, progress
      tracking, graceful shutdown. No automatic retry of the submission step
      itself — only these 4 background queues.
- [x] Typed, DB-backed workflow state machine (`lib/workflow/engine.ts`): 14
      states, validated transitions, optimistic concurrency, append-only audit
      trail, crash recovery (`recoverIfOrphaned`: orphaned active states →
      `FAILED`; orphaned `SUBMITTING` → `UNKNOWN`, never silently replayed).
- [x] Structured candidate profile: `CandidateProfile` (live, editable — same
      shape as the old JSON `Profile`) + `ProfileVersion`/`Fact` (immutable,
      evidenced snapshots via `createProfileVersionSnapshot`). Not yet wired
      into matching/tailoring — Phase 4.
- [x] A second, independent live-submission kill switch
      (`LIVE_SUBMISSION_ENABLED`, default `false`), on top of Phase 2's
      approval gate, which is otherwise completely unchanged.
- [x] Idempotent JSON→Postgres migration script
      (`scripts/migrate-json-to-postgres.ts`): backup-first, dry-run, never
      reactivates an orphaned (undiscovered-provenance) job or a mid-flight
      run as an active state, never invents an `Approval` row, validates
      record counts.
- [x] Docker Compose: Postgres, Redis, an opt-in `worker` service built from
      `Dockerfile.worker` — built, started, gracefully stopped (SIGTERM) and
      restarted successfully on this checkout.
- [x] Structured, redacted logging (`lib/log.ts`, `pino`) and `/api/health`
      (liveness) + `/api/ready` (readiness: DB/Redis connectivity, queue
      depth, worker health, retry counts, failure reasons, workflow
      transitions).
- [x] Tests added: `tests/database.spec.ts` (8), `tests/workflow.spec.ts`
      (10), `tests/queue.spec.ts` (5), `tests/resilience.spec.ts` (2),
      `tests/migration.spec.ts` (3) — 28 new, all 26 Phase 1/2 tests still
      pass unmodified (54 total).
- [x] Verification: `npm run lint` / `npm run typecheck` / `npm run build` /
      `npm test` (54/54) / `npm audit --json` (4 high, documented unreachable)
      / `npx prisma validate` / `docker compose config` (+ `--profile workers`)
      / a real build+run+stop+restart of the `worker` container — all run
      clean on this checkout as of 2026-12-23.
- [ ] Not done in Phase 3 (explicitly out of scope): evidence-linked
      matching/tailoring/review snapshots (Phase 4), the verified-receipt
      dispatch model (Phase 5/6), `Job.id` surrogate-key migration for true
      multi-tenancy, `public/landing/` and demo-media updates.

## Week 4 — Evidence-linked matching/tailoring/review snapshots — **complete (Phase 4)**

Plan text: *"Evidence-linked matching/tailoring/review snapshots."*
See `docs/PHASE_4_REPORT.md` for the full writeup; `docs/AI_ARCHITECTURE.md`,
`docs/LLM_PROVIDERS.md`, `docs/AI_EVALUATION.md` and `docs/PROMPT_MANAGEMENT.md`
for design detail.

Date: 2026-12-24.

- [x] Multi-LLM provider gateway (`lib/ai/gateway.ts`): openai/anthropic/ollama/
      mock behind one `generateStructured()` entry point, with budget enforcement,
      per-provider rate limiting, bounded retries, optional explicitly-opted-in
      fallback, usage accounting (`AiUsageEvent`), prompt versioning and
      cancellation. No new npm dependency for Anthropic/Ollama (plain `fetch`).
- [x] Job-description intelligence: `JobAnalysisAgent` (`lib/ai/jobAnalysis.ts`)
      extracts a strongly-typed `JobAnalysisResult`, cached per
      `(jobId, promptVersion, descriptionDigest)`, every requirement carrying a
      `sourceExcerpt`, unknown fields left unspecified/zero rather than guessed.
- [x] Semantic job matching: `computeMatch()` (`lib/ai/matching.ts`) — a pure,
      deterministic, reproducible function (six weighted components, configurable
      weights, eligibility evaluated separately from `score`), never an
      LLM-assigned final score. pgvector evaluated and explicitly rejected for
      this app's dataset size (`lib/ai/embeddings.ts`).
- [x] Candidate evidence retrieval (`lib/ai/retrieval.ts`): hybrid
      lexical+embedding retrieval over `Fact`, ownership enforced by query shape,
      never returns another candidate's facts.
- [x] AI resume tailoring (`lib/ai/resumeTailoring.ts` wrapping the existing,
      unchanged `lib/resume/tailor.ts` guardrails): evidence-grounded, persists
      an immutable `Draft`/`Document`/`DraftFact` revision per run.
- [x] Evidence and factual validation (`lib/ai/validate.ts`): deterministic-first
      checks (employment dates/titles, skills-in-source, numeric-metric
      anchoring, fact-ID existence+support, stale-profile-version), an optional
      secondary LLM reviewer that can only escalate severity, never clear a
      deterministic finding.
- [x] Personalized cover-letter generation (`lib/ai/coverLetter.ts`):
      short/standard/custom variants, grounded only in offered evidence.
- [x] Screening-answer intelligence (`lib/ai/screening.ts`): field-backed
      categories (salary, work authorization, sponsorship, demographics, notice
      period, availability, relocation) always come verbatim from the candidate's
      own saved preferences or report `missing_information` — never generated,
      never guessed.
- [x] Approved-answer memory (`lib/ai/answerMemory.ts`): similarity retrieval,
      company-specific scoping and adaptation-review flagging, full edit/revoke/
      delete lifecycle.
- [x] AI workflow orchestration (`lib/ai/orchestrator.ts`'s `runAiPipeline()` +
      a new `ai_pipeline` BullMQ queue): reuses the existing workflow state graph
      verbatim, only ever lands at `READY_FOR_REVIEW` or `NEEDS_INPUT`, never
      `APPROVED`/`SUBMITTING`/`SUBMITTED`.
- [x] AI cost and performance monitoring (`lib/ai/budget.ts`): per-call
      provider/model/task/tokens/cost/duration/retries/cache-hit tracking,
      USD+INR reporting, configurable daily/per-application budget caps, pricing
      never hardcoded (`AI_PRICING_JSON`).
- [x] AI evaluation framework (`lib/ai/eval/`): 20 synthetic job descriptions, 10
      synthetic candidate profiles, 50 screening-question phrasings, missing-
      information/contradictory/unsupported-claim/prompt-injection/skill-alias
      scenarios — strictly mock-provider-only, documented as such, never
      presented as a real-model benchmark (`docs/AI_EVALUATION.md`).
- [x] Minimal frontend integration: `JobPanel.tsx`'s match/tailor sections
      updated for the new engine's output, a new screening-answer editor
      section, a new `AiStatusPanel` (provider health, model config, rolling
      cost summary) — no full redesign (deferred to Phase 7 per plan).
- [x] Tests: 38 new (`tests/ai-gateway.spec.ts`, `ai-matching.spec.ts`,
      `ai-retrieval.spec.ts`, `ai-validate.spec.ts`, `ai-screening.spec.ts`,
      `ai-orchestrator.spec.ts`, `ai-eval.spec.ts`); all 54 Phase 1–3 tests still
      pass (92 total).
- [x] A real paid-API-call gap (two Phase 1/2 call sites bypassing the new
      gateway/mock-provider test default) found and closed before any test
      exercised it — see `docs/PHASE_4_REPORT.md` §4.
- [x] Verification: `npm run lint` / `npm run typecheck` / `npm run build`
      (including with `.env.local` absent) / `npm test` (92/92) /
      `npx prisma validate` / `npm audit --json` (unchanged from Phase 3, zero
      new dependencies) / SBOM regenerated / a real Docker worker rebuild+
      restart (confirmed the new `ai_pipeline` queue registers) — all run clean
      on this checkout as of 2026-12-24.
- [ ] Not done in Phase 4 (explicitly out of scope): a real-provider evaluation
      run, the verified-receipt dispatch model (Phase 5/6), a full SaaS
      dashboard redesign (Phase 7), `public/landing/` and demo-media updates.

## Week 5 — Greenhouse inspector + restricted browser worker — not started

## Week 6 — Owner review UI, single-use grants, dispatch ledger, reconciliation — not started

## Week 7 — Lever adapter, history, telemetry, cost budgets, deletion, incident controls — not started

## Week 8 — Packaging, recovery rehearsal, synthetic demo, release notes — not started
