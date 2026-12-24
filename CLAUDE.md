# CLAUDE.md — ApplyPilot AI

Context and rules for anyone (human or Claude) working in this repository.

## What this is

ApplyPilot AI is a downstream rework of [Roleflow](https://github.com/Deveshu04/roleflow)
(forked at `efa5757`, upstream remote, branch `applypilot-development`), a single-user
Next.js app that parses a resume, finds/matches jobs and drives a real Chrome profile
through Playwright to fill out job applications.

The product requirement for ApplyPilot is narrower and stricter than upstream Roleflow:
**a review tool that fills forms for a human to approve, never an autonomous job-search
or auto-submit bot.** See `docs/` for the full review packet:

- `docs/PRODUCT_REQUIREMENTS.md` — binding rules + acceptance criteria (R1–R8)
- `docs/ARCHITECTURE.md` — what upstream does vs. the proposed ApplyPilot architecture
- `docs/DATABASE_DESIGN.md` — proposed Postgres/Prisma schema and state machine
- `docs/SECURITY.md` — findings S1–S5 + dependency audit
- `docs/TESTING_STRATEGY.md` — required test gates T1–T9
- `docs/IMPLEMENTATION_PLAN.md` — proposed 8-week sequence (Weeks 1–4 complete; see
  `docs/PHASE_2_REPORT.md`, `docs/PHASE_3_REPORT.md`, `docs/PHASE_4_REPORT.md` and
  `docs/PHASE_5_REPORT.md`)
- `docs/AI_ARCHITECTURE.md` — the Phase 4 AI intelligence engine's module map and design
- `docs/LLM_PROVIDERS.md` — the four LLM providers (openai/anthropic/ollama/mock), config, health
- `docs/AI_EVALUATION.md` — the AI evaluation framework; read before citing any of its numbers
- `docs/PROMPT_MANAGEMENT.md` — prompt versioning and where each agent's instructions live
- `docs/BROWSER_AUTOMATION_AUDIT.md` — the Phase 5 audit of the existing `lib/agent/`
  browser engine: what was reused vs. built new, and why
- `docs/BROWSER_ARCHITECTURE.md` — the Phase 5 browser automation engine's module map
- `docs/ATS_ADAPTERS.md` — the six ATS adapters' capability matrix (fixture-fill vs.
  detection-only) — never cite fixture results as live-platform compatibility
- `docs/FORM_MAPPING.md` — the ~30-category field classifier and the intelligent
  answer-mapping priority cascade
- `docs/BROWSER_SAFETY.md` — the Phase 5 safety reference: inspection-only guarantee,
  the centralized action policy, session isolation, independently-verifiable grep checks
- `docs/BROWSER_EVALUATION.md` — the browser evaluation framework; read before citing
  any of its numbers, and note the documented fixture-count and classification-accuracy
  shortfalls before treating it as "done"
- `docs/PHASE_5_5_REPORT.md` — browser-hardening: fixture corpus, classification-accuracy
  fixes, legacy-path audit, end-to-end integration test
- `docs/APPROVAL_ARCHITECTURE.md` — the Phase 6 immutable review-snapshot + one-time
  approval service (`lib/review/`, `lib/approval/`)
- `docs/SUBMISSION_ENGINE.md` — the Phase 6 execution engine (`lib/execution/`):
  simulated/synthetic-employer/disabled-live executors, dispatch transition rules
- `docs/RECONCILIATION.md` — Phase 6 confirmation classification, crash recovery and
  the human-only reconciliation workflow for `UNKNOWN` outcomes
- `docs/APPLICATION_TRACKER.md` — the Phase 6 owner-facing application tracker
  (`lib/tracker.ts`)
- `docs/PHASE_6_REPORT.md` — the full Phase 6 implementation report: architecture,
  security regression tests, measured performance, verification, limitations
- `docs/DESIGN_SYSTEM.md` — the Phase 7 design tokens + 33-component library
  (`components/ui/`), the `-text` color-token split and why it exists
- `docs/FRONTEND_ARCHITECTURE.md` — the Phase 7 app shell's module map: the
  12 `app/(shell)/` pages, navigation, command palette, polling
- `docs/DEMO_MODE.md` — the Phase 7 fully-synthetic, client-side-only
  demonstration mode (`lib/demo/`, `components/demo/`) — how it's isolated
  from the real backend and two real isolation bugs found and fixed
- `docs/ACCESSIBILITY.md` — the Phase 7 axe-core WCAG 2A/2AA audit: method,
  every finding and fix, what's automated vs. manually spot-checked
- `docs/VISUAL_QA.md` — the Phase 7 screenshot-based visual verification:
  real defects found and fixed, investigated-and-ruled-out false alarms
- `docs/PHASE_7_REPORT.md` — the full Phase 7 implementation report

## Mandatory rules (non-negotiable, not configurable)

1. **Only process manually supplied job URLs.** No automatic job discovery, no job
   board search, no "suggested jobs," no model-chosen destinations.
2. **Every final submission requires explicit human approval** for that exact
   application and version. Starting a batch, answering a question, resuming a
   session, or a previous approval grants no submission authority.
3. Never fabricate resume/profile information. Unsupported claims must block
   readiness, not get silently filled in.
4. Preserve the original MIT license and upstream attribution (`LICENSE`,
   copyright Deveshu Pathak).
5. Never submit a real job application during development — simulated/fixture
   employers only, even in manual testing.
6. Never expose API keys or personal data (don't log them, don't commit `.env.local`,
   don't widen `data/`'s gitignore).
7. Do not push to GitHub, open PRs, or otherwise publish without the user's
   explicit, per-action permission.

**As of Phase 2 (2026-12-23), the upstream code that violated rules 1 and 2 has been
removed**, not flagged off: job discovery, Autopilot and `autoSubmit` no longer exist
anywhere in the codebase (see "Phase 2 — scope violations resolved" below). The only
way a job enters the system is through the manual import ingestion service
(`lib/jobs/ingest.ts`), and every submission still requires a fresh, in-run approval
from `lib/agent/runner.ts`.

**As of Phase 3 (2026-12-23), persistence moved from JSON files to PostgreSQL**
(see "Phase 3 — production backend infrastructure" below). Every Phase 2 safety
control above is unchanged and still enforced by its original tests. A second,
independent kill switch now also holds back the actual final submit click
regardless of approval: `config.liveSubmissionEnabled()` (env
`LIVE_SUBMISSION_ENABLED`, default `false`), checked in `lib/agent/runner.ts`
strictly after the approval gate, pending the verified-receipt dispatch model
(Phase 5/6 scope).

**As of Phase 4 (2026-12-24), an AI intelligence engine (`lib/ai/`) adds**
job-description analysis, deterministic/explainable job matching, evidence-grounded
resume tailoring, cover-letter generation, screening-answer intelligence with an
approved-answer memory, an independent factual-validation layer, and orchestration
of all of the above through the existing Postgres/BullMQ/workflow infrastructure —
see "Phase 4 — AI intelligence engine" below and `docs/AI_ARCHITECTURE.md`. Every
Phase 2/3 safety control above is unchanged and still enforced by its original
tests. `runAiPipeline()` never reaches `APPROVED`/`SUBMITTING`/`SUBMITTED` — it only
ever lands an application at `READY_FOR_REVIEW` or `NEEDS_INPUT`, and
`LIVE_SUBMISSION_ENABLED` still gates the actual submit click exactly as before.

**As of Phase 6 (2026-12-24), `lib/review/`/`lib/approval/`/`lib/execution/` finally
wire the Phase 3 `Review`/`Approval`/`Attempt` tables into a working approval →
execution → reconciliation pipeline** — see "Phase 6 — human approval and submission
architecture" below and `docs/APPROVAL_ARCHITECTURE.md`/`docs/SUBMISSION_ENGINE.md`/
`docs/RECONCILIATION.md`/`docs/APPLICATION_TRACKER.md`/`docs/PHASE_6_REPORT.md`. This
reaches `APPROVED`/`SUBMITTING`/`SUBMITTED` for the first time anywhere in the new
pipeline, but **only ever for `simulated` or `synthetic_employer` execution — `live`
is a reserved `ExecutionMode` value that is rejected at four independent layers
(`docs/PHASE_6_REPORT.md` §4) and has no working implementation at all.** The legacy
`lib/agent/runner.ts` path, `LIVE_SUBMISSION_ENABLED`, and every Phase 2/3 safety
control above remain completely untouched by this phase.

**As of Phase 7 (2026-12-24), a new `app/(shell)/` frontend (12 pages, a
33-component design system, a command palette, and a fully client-side Demo
Mode) was added alongside the unchanged Phase 2–6 `/app` workspace** — see
"Phase 7 — frontend redesign" below and `docs/FRONTEND_ARCHITECTURE.md`/
`docs/DESIGN_SYSTEM.md`/`docs/DEMO_MODE.md`/`docs/ACCESSIBILITY.md`/
`docs/VISUAL_QA.md`/`docs/PHASE_7_REPORT.md`. **This is a presentation-layer
addition** — no Prisma model/schema, workflow transition, or
approval/execution/reconciliation rule from any phase above changed. Nearly
every page calls an API route a prior phase already built; 5 new, thin,
read-only (or revoke-only) routes were added only where no read surface
existed yet (AI analytics, browser telemetry, profile versions,
approved-answer memory), each wrapping existing or newly-added pure query
functions with no new mutation path or safety check (`docs/PHASE_7_REPORT.md`
§2). `LIVE_SUBMISSION_ENABLED` remains `false`; Demo Mode never reaches the
real backend at all (verified by a regression test), so it cannot be used
to bypass anything either.

## Repo layout

```
app/
  api/            route handlers (see below)
  app/             legacy Phase 2–6 workspace UI (React client), polls the API — unchanged by Phase 7
  (shell)/         Phase 7 app shell — layout.tsx + 12 pages (overview, jobs, jobs/add,
                   jobs/[id], applications, review, review/[id], resume, browser,
                   analytics, profile, settings) — see docs/FRONTEND_ARCHITECTURE.md
components/
  ui/              Phase 7 design-system primitives (33 components) — see docs/DESIGN_SYSTEM.md
  shell/           sidebar, topbar, command palette, mobile nav, breadcrumbs, page header,
                   nav-config.ts (single source of truth for the 10 primary nav items),
                   use-system-status.ts (sidebar badge/health poll — routes through useApiFetch())
  demo/            Phase 7 Demo Mode — demo-mode-provider.tsx, use-api-fetch.ts (every page's
                   only data-access path), demo-banner.tsx — see docs/DEMO_MODE.md
  jobs/, resume/, tracker/, review/, browser/, profile/   feature-specific Phase 7 components
lib/
  demo/            Phase 7 Demo Mode's synthetic data layer — dataset.ts (seeded PRNG, 20 jobs,
                   14-workflow-state STATE_PLAN), store.ts (mutable overlay + the only
                   overlay-aware findDemoApplication()), details.ts, system.ts, router.ts
                   (demoFetch() — pattern-matches every real API route; never issues real
                   network I/O) — see docs/DEMO_MODE.md
  ai.ts            OpenAI client + structured() helper (no web-search tool — see below)
  config.ts        env-driven settings (model, data dir, browser channel, caps, live-submission flag)
  db.ts            runtime PrismaClient (@prisma/adapter-pg driver adapter)
  owner.ts         getCurrentOwnerId() — single bootstrapped local user, schema-ready for real auth
  log.ts           redacted structured pino logger
  health.ts        readiness checks (DB/Redis connectivity, queue depth, worker health)
  store.ts         Postgres-backed persistence (same function names/signatures as Phase 1/2)
  url-safety.ts    public-address guard (blocks private/loopback/metadata targets)
  request-guard.ts localhost + same-origin check used by proxy.ts
  repo/            applications.ts (acceptImportedJob, crash recovery), profile.ts (versioning/facts)
  review/          Phase 6 immutable review snapshots — snapshot.ts (createOrRefreshReview),
                   digest.ts (canonicalDigest) — see docs/APPROVAL_ARCHITECTURE.md
  approval/        Phase 6 one-time approval service — service.ts (grantApproval/
                   revokeApproval; the only place an Approval row is ever created)
  execution/       Phase 6 submission execution engine — types.ts, dispatch.ts,
                   simulationExecutor.ts, liveExecutor.ts (throws unconditionally,
                   zero I/O), syntheticEmployer/ (executor.ts, fixtures.ts — local
                   page.setContent() only, never page.goto()), confirmation.ts
                   (pattern-matched outcome classification), recovery.ts (narrow
                   SUBMITTING-crash recovery) — see docs/SUBMISSION_ENGINE.md
  reconciliation.ts  Phase 6 human-only UNKNOWN-outcome resolution — see docs/RECONCILIATION.md
  tracker.ts       Phase 6 paginated application tracker read model — see
                   docs/APPLICATION_TRACKER.md
  workflow/        engine.ts — typed DB-backed state machine, optimistic concurrency, audit trail
  queue/           connection.ts, queues.ts, outbox.ts, handlers.ts, worker.ts, cancel.ts (BullMQ)
  jobs/            ats.ts (Greenhouse/Lever/Ashby + generic-page extraction), ingest.ts
                   (manual import orchestration + dedup + ledger), url.ts (normalize/validate),
                   csv.ts (CSV preview parser), match.ts, details.ts, http.ts
  resume/          parse.ts (mammoth/unpdf), tailor.ts, render.ts, service.ts, schema.ts
  agent/           browser.ts, snapshot.ts, actions.ts, prompts.ts, runner.ts
  ai/              Phase 4 AI intelligence engine — gateway.ts, providers/ (openai/anthropic/
                   ollama/mock), config.ts, budget.ts, rateLimiter.ts, prompts.ts, skills.ts,
                   embeddings.ts, jobAnalysis.ts, retrieval.ts, matching.ts, resumeTailoring.ts,
                   coverLetter.ts, screening.ts, answerMemory.ts, validate.ts, orchestrator.ts,
                   eval/ (fixtures.ts, metrics.ts, run.ts) — see docs/AI_ARCHITECTURE.md
  browser/         Phase 5 browser automation engine — types.ts, detection/, inspection/
                   (typed FormSnapshot wrapping lib/agent/snapshot.ts), mapping/ (field
                   classification + answer mapping), policies/ (8-way action policy),
                   validation/ (missing-information grouping), adapters/ (greenhouse, lever,
                   ashby, workday, smartrecruiters, generic), sessions/ (isolated per-
                   application Playwright contexts), plan.ts (ApplicationPlan), telemetry.ts,
                   orchestrator.ts (inspection-only pipeline), eval/ (synthetic ATS fixtures,
                   fixture-mode filling, evaluation suite) — see docs/BROWSER_ARCHITECTURE.md.
                   lib/agent/ is unchanged by Phase 5 — see docs/BROWSER_AUTOMATION_AUDIT.md
prisma/            schema.prisma, migrations/, prisma.config.ts, seed.ts
scripts/           migrate-json-to-postgres.ts — one-time JSON→Postgres migration
public/landing/    static marketing page (not yet updated for Phase 2/3 — see
                   docs/PHASE_2_REPORT.md's follow-ups)
tests/             Playwright tests (backend, isolated Postgres/Redis): form-filling engine,
                   url-safety, manual import, approval gate, database, workflow, queue,
                   resilience, migration, ai-gateway, ai-matching, ai-retrieval, ai-validate,
                   ai-screening, ai-orchestrator, ai-eval, browser-detection, browser-inspection,
                   browser-sessions, browser-mapping, browser-plan, browser-eval,
                   browser-fixture-fill, e2e-pipeline, review-approval-execution,
                   approval-security, review-approval-api, phase6-performance
  frontend/        Phase 7 real-browser Playwright tests (no DB — playwright.frontend.config.ts,
                   `npm run test:frontend`, never `npm test`): shell-navigation.spec.ts,
                   accessibility.spec.ts — see docs/TESTING_STRATEGY.md's Phase 7 section
video/             separate Remotion project (demo video), own package.json/lockfile — not
                   part of the main app's dependency graph or CI; out of scope for this audit
docs/              the six review documents, SBOM/audit snapshots, docs/PHASE_2_REPORT.md,
                   docs/PHASE_3_REPORT.md, docs/PHASE_4_REPORT.md, docs/PHASE_5_REPORT.md,
                   docs/PHASE_5_5_REPORT.md, docs/PHASE_6_REPORT.md, docs/PHASE_7_REPORT.md,
                   docs/AI_ARCHITECTURE.md, docs/LLM_PROVIDERS.md, docs/AI_EVALUATION.md,
                   docs/PROMPT_MANAGEMENT.md, docs/BROWSER_AUTOMATION_AUDIT.md,
                   docs/BROWSER_ARCHITECTURE.md, docs/ATS_ADAPTERS.md, docs/FORM_MAPPING.md,
                   docs/BROWSER_SAFETY.md, docs/BROWSER_EVALUATION.md,
                   docs/APPROVAL_ARCHITECTURE.md, docs/SUBMISSION_ENGINE.md,
                   docs/RECONCILIATION.md, docs/APPLICATION_TRACKER.md,
                   docs/LOCAL_DEVELOPMENT.md, docs/DATABASE_MIGRATION.md,
                   docs/DESIGN_SYSTEM.md, docs/FRONTEND_ARCHITECTURE.md, docs/DEMO_MODE.md,
                   docs/ACCESSIBILITY.md, docs/VISUAL_QA.md, docs/UI_AUDIT.md, screenshots/
docker-compose.yml, Dockerfile.worker   PostgreSQL, Redis and an opt-in worker container
```

Route handlers: `applications/*` (start/poll/reply to a browser-agent run, approval-gated),
`jobs/import` (batch manual URL ingestion), `jobs/import/preview` (CSV preview, no network),
`jobs/[id]`, `jobs/[id]/match` (Phase 4 deterministic match engine), `jobs/[id]/tailor`
(Phase 4 evidence-grounded tailoring + validation), `jobs/[id]/screening` (Phase 4 screening-
answer preview), `jobs/[id]/inspect` (Phase 5 browser inspection — POST runs it,
GET returns the current `ApplicationPlan`; inspection-only, never fills or submits a
live form), `jobs/[id]/review` (Phase 6 — prepare/read the current `Review` snapshot),
`jobs/[id]/approve` (Phase 6 — POST grants, DELETE revokes an `Approval`; `mode` must be
`simulated` or `synthetic_employer`, never `live`), `jobs/[id]/execute` (Phase 6 —
dispatches an attempt against an approved review), `jobs/[id]/cancel` (Phase 6 — revokes
any unconsumed approval then cancels), `reconciliation`/`reconciliation/[attemptId]`
(Phase 6 — list/resolve `UNKNOWN` attempts, always a human decision), `tracker`/
`tracker/[applicationId]` (Phase 6 — paginated application listing + full timeline),
`profile/*`, `resume/*`, `browser` (screenshot/status), `health` (liveness),
`ready` (readiness, now includes AI provider health), `ai/health` (Phase 4 provider/model
status), `ai/cost-summary` (Phase 4 cost reporting). There is no `autopilot` or `jobs/search`
route — removed.

## Phase 2 — scope violations resolved (2026-12-23)

`docs/SECURITY.md` findings S1 and S2 (both blockers) are fixed, not flagged off:

- **S1 — `autoSubmit` removed entirely.** No type, API parameter, UI control or runner
  branch named `autoSubmit` exists anywhere in the codebase. `app/api/applications/route.ts`
  explicitly rejects a caller that still sends `autoSubmit: true` (400, not silently ignored).
  `lib/agent/runner.ts`'s `ready_to_submit` handler always waits for `waitForUser` before a
  submit click. Approval is also invalidated mid-run: if `fill_fields` changes the form after
  approval but before the submit click lands, `ctl.approved` resets to `false` and the agent
  must ask again (see the `fill_fields` case in `runner.ts`).
- **S2 — job discovery removed entirely.** `lib/agent/autopilot.ts`, `lib/jobs/search.ts`,
  `lib/jobs/web.ts` (OpenAI web-search discovery), `lib/jobs/linkedin.ts` (LinkedIn scraping,
  both search and detail-fetch), the `/api/autopilot` and `/api/jobs/search` routes, and the
  `AutopilotPanel`/`SearchPanel` UI are all deleted. `lib/ai.ts`'s `webSearch()` helper is
  gone — nothing in the codebase gives the model a web-search or navigation tool. The only
  way a `Job` record is created is `lib/jobs/ingest.ts`'s `importJobRows()`, driven by
  URLs a candidate pasted or confirmed from a CSV preview, each one recorded in the
  `import_rows` ledger (`lib/store.ts`'s `appendImportRows`/`listImportRows`) with a
  decision of `accepted`, `duplicate` or `rejected` — the audit trail `docs/DATABASE_DESIGN.md`
  specifies for its `import_rows` table, built on the existing JSON-file store rather than
  Postgres (that migration is still Phase 3).
  **Decision:** LinkedIn was dropped as a job source entirely (not kept for manual-URL
  import), since the PRD's proposed adapters are Greenhouse, Lever and Ashby only, and
  LinkedIn's manual-detail fetch used the same signed-out scraping endpoint as its search —
  keeping half of it contradicted "remove LinkedIn job scraping." The "Connect LinkedIn"
  browser UI, `linkedInSignedIn()` and the LinkedIn-specific agent instructions were removed
  with it.

S3 (high — click classification) is **improved but still open**: the approval gate in
`runner.ts`'s `click` handler now requires either of two independent signals — `isSubmitLike()`
(label-text regex) **or** `isFormSubmitControl()` (a new DOM-structural check in
`lib/agent/snapshot.ts`/`lib/agent/actions.ts`: a native submit control, explicit or
implicit, inside a `<form>`) — so a mislabeled submit button no longer bypasses approval on
wording alone. This is not yet the verified-receipt model `docs/DATABASE_DESIGN.md`'s
`attempts`/reconciliation design calls for (Phase 5/6 work) — it narrows the gap, it doesn't
close it.

Things that are **already reasonably solid** and should be reused, not rewritten:
- `lib/url-safety.ts` / `lib/request-guard.ts` — resolve-DNS-before-fetch public-address
  checks, loopback+origin enforcement in the proxy. Matches S4's "local deployment is a
  reasonable assumption" conclusion.
- `lib/agent/actions.ts`'s form-filling engine (combobox/select/checkbox handling,
  constraint-validation-based `invalidFields`) — the Testing Strategy's T3/T4 fixtures
  exercise exactly this and it's unit-tested today (`tests/agent-engine.spec.ts`).
- The demographic-question block (`demographicBlock` in `actions.ts`) — enforces
  "decline to self-identify" in code, not just a prompt.

## Phase 3 — production backend infrastructure (2026-12-23)

Persistence moved from JSON files under `data/` to PostgreSQL (Prisma 7, a
`@prisma/adapter-pg` driver adapter), with Redis/BullMQ background processing
behind a transactional outbox, a typed DB-backed workflow state machine, and
Docker Compose for local infrastructure. Full detail in `docs/PHASE_3_REPORT.md`;
setup in `docs/LOCAL_DEVELOPMENT.md`; the JSON→Postgres migration path in
`docs/DATABASE_MIGRATION.md`.

- **`lib/store.ts`'s public API is unchanged** — every exported function keeps
  its Phase 1/2 name and signature, now backed by Prisma. No route handler or
  UI code needed to change.
- **The cross-process duplicate-import race is now a real database guarantee**
  (`lib/repo/applications.ts`'s `acceptImportedJob`, one transaction, catches
  the Postgres unique-constraint violation), replacing Phase 2's in-process
  `importLock`, which `docs/PHASE_2_REPORT.md` explicitly flagged as
  insufficient for this.
- **`Job.id` is still the deterministic Phase 1/2 string id**, not a
  surrogate UUID — a known, documented, tested limitation
  (`tests/database.spec.ts`): two different owners cannot both hold a `Job`
  row for the identical external posting today. Out of scope for this app's
  single-local-candidate target; would need a surrogate-key migration for
  real multi-tenancy.
- **A typed, DB-backed workflow state machine** (`lib/workflow/engine.ts`)
  now tracks every application through 14 states with optimistic concurrency
  and an append-only audit trail, and recovers from a worker crash or app
  restart (`recoverIfOrphaned` — an orphaned active state becomes `FAILED`;
  an orphaned `SUBMITTING` becomes `UNKNOWN`, never silently replayed).
- **`CandidateProfile` is the live, editable master profile** (unchanged
  behavior, same shape as the old JSON `Profile`); `ProfileVersion` + `Fact`
  are immutable, evidenced snapshots taken from it on demand
  (`lib/repo/profile.ts`). As of Phase 4, wired into matching/tailoring/
  screening via `ensureCurrentProfileVersion()` and `lib/ai/retrieval.ts`.
- **No automatic retry of application submissions.** BullMQ's retry/backoff/
  dead-letter machinery applies only to the 4 background queues (ingestion,
  extraction, resume parsing, document preparation) — there is no queue or
  retry policy for the browser agent's submission step, which remains a
  foreground, approval-gated, one-shot run exactly as in Phase 2.
- **A second, independent kill switch holds back live submission regardless
  of approval**: `config.liveSubmissionEnabled()` (env
  `LIVE_SUBMISSION_ENABLED`, default `false`), checked in both of
  `lib/agent/runner.ts`'s final-click paths, strictly after the existing
  approval mechanics. Do not flip this on, and do not make it default `true`,
  until the verified-receipt dispatch model (Phase 5/6) exists.
- `npm audit --json` reports 4 high-severity findings, all confirmed
  unreachable (solely inside the `prisma` devDependency CLI tool's own
  transitive tree — `effect`/`mysql2`, both fixed only by a Prisma 8 major
  bump that breaks this app's self-hosted migration workflow; see
  `docs/PHASE_3_REPORT.md` §5–6 and the Phase 3 dependency note below).

## Phase 4 — AI intelligence engine (2026-12-24)

A multi-provider LLM gateway and seven AI agents were added entirely inside
`lib/ai/`, with zero new npm dependencies. Full detail in
`docs/AI_ARCHITECTURE.md`; providers in `docs/LLM_PROVIDERS.md`; the
evaluation framework in `docs/AI_EVALUATION.md`; prompt versioning in
`docs/PROMPT_MANAGEMENT.md`; the full implementation report in
`docs/PHASE_4_REPORT.md`.

- **`generateStructured()` (`lib/ai/gateway.ts`) is the only way any agent
  calls a model.** It owns provider/model selection per task, budget
  enforcement, rate limiting, bounded retries, an optional explicitly-opted-in
  fallback provider, usage accounting (`AiUsageEvent`) and cancellation. Four
  providers: `openai` (reuses the existing `openai` package), `anthropic` and
  `ollama` (both plain `fetch`, no new SDK dependency — a deliberate
  dependency-minimalism decision), and `mock` (deterministic, schema-driven,
  used by every automated test).
- **`tests/global-setup.ts` sets `AI_PROVIDER_DEFAULT=mock` globally** — this
  is what makes "no paid API calls without explicit approval" true of the
  whole test suite. Two Phase 1/2 call sites (`lib/jobs/match.ts`,
  `lib/resume/tailor.ts`) called the real OpenAI client directly, bypassing
  this; both were migrated onto the gateway during Phase 4 specifically to
  close that gap before any test could exercise it. **Never add a new AI call
  site that doesn't go through `generateStructured()`** — doing so silently
  reopens this exact gap.
- **The match score is a pure function, never an LLM judgment call.**
  `lib/ai/matching.ts`'s `computeMatch()` combines six independently-explainable,
  weighted, deterministic components with fixed arithmetic; eligibility
  concerns are computed and returned separately from `score`. Do not let an
  agent assign a final numeric score directly — if you need a new scoring
  signal, add it as a new weighted component in `computeMatch()`, not as
  something a model outputs and the system trusts.
- **`lib/ai/validate.ts`'s `validateDraft()` is deterministic-first and
  blocks readiness.** `runAiPipeline()` only reaches `READY_FOR_REVIEW` if
  validation is `VERIFIED`/`NEEDS_REVIEW` and no field-backed screening
  question is missing; `UNSUPPORTED`/`CONTRADICTORY` or missing information
  routes to `NEEDS_INPUT` instead. An optional secondary LLM reviewer can only
  escalate severity, never clear a deterministic finding.
- **A model's cited fact ID is never trusted without checking it was actually
  offered.** `lib/ai/screening.ts` and `lib/ai/coverLetter.ts` both filter
  `citedFactIds` down to IDs present in the evidence list given to the model
  before returning them — found necessary when the mock provider's generic
  citation fabrication exposed that nothing else was checking this. Any new
  generation function that accepts model-cited evidence IDs must apply the
  same filter.
- **Mock vs. real is a standing test-design principle, not a one-off fix.**
  The mock provider synthesizes schema-valid but semantically arbitrary
  content — it never reads its input. Any test asserting *specific extracted
  or generated content* must call a pure/deterministic function directly
  (e.g. `computeMatch()`, `classifyQuestion()`, `validateDraft()`'s
  deterministic checks) with a hand-authored fixture, never through a
  mock-backed `generateStructured()` call. Tests going through the mock may
  only assert plumbing (caching, persistence, workflow transitions,
  ownership, usage-event recording). See `docs/AI_EVALUATION.md`.
- **`runAiPipeline()` (`lib/ai/orchestrator.ts`) never reaches
  `APPROVED`/`SUBMITTING`/`SUBMITTED`.** It only drives an application to
  `READY_FOR_REVIEW` or `NEEDS_INPUT`, using only workflow edges
  `lib/workflow/engine.ts`'s `TRANSITIONS` table already allowed before
  Phase 4 — no state-graph change was made. The approval gate in
  `lib/agent/runner.ts` and `LIVE_SUBMISSION_ENABLED` are both untouched.
- **Never hardcode model pricing.** Cost estimation (`lib/ai/budget.ts`)
  reads `AI_PRICING_JSON`; an unconfigured model costs `$0` and is flagged
  `costUnknown: true` rather than an invented figure.
- `npm audit --json` is unchanged from the Phase 3 finding above — Phase 4
  added zero new npm dependencies.

## Phase 5 — intelligent browser automation engine (2026-12-24)

A new `lib/browser/` module adds isolated per-application browser sessions, ATS
platform detection, a typed form-inspection layer, field classification, intelligent
answer mapping, a centralized browser action policy, an immutable/versioned
`ApplicationPlan`, sanitized telemetry, worker/queue integration, a minimal dashboard
panel and a synthetic ATS fixture + evaluation framework — see
`docs/BROWSER_AUTOMATION_AUDIT.md`, `docs/BROWSER_ARCHITECTURE.md`,
`docs/ATS_ADAPTERS.md`, `docs/FORM_MAPPING.md`, `docs/BROWSER_SAFETY.md`,
`docs/BROWSER_EVALUATION.md` and `docs/PHASE_5_REPORT.md`.

- **`lib/agent/{browser,snapshot,actions,runner,prompts}.ts` are completely
  unchanged by Phase 5.** `lib/browser/` is new, additive code alongside them, not a
  refactor of them. The live runner's approval gate, `LIVE_SUBMISSION_ENABLED` check
  and `autoSubmit`-removal are exactly as Phase 2/3 left them.
- **`runBrowserInspectionPipeline()` (`lib/browser/orchestrator.ts`) is
  inspection-only against a real posting — it never calls `fillField`/
  `clickElement`/`uploadFile`.** It only detects the ATS platform, discovers and
  classifies the form's fields, maps proposed answers, and writes an immutable
  `ApplicationPlan` version. Like `runAiPipeline()`, it only ever reaches
  `READY_FOR_REVIEW`/`NEEDS_INPUT`, never `APPROVED`/`SUBMITTING`/`SUBMITTED`, using
  only workflow edges that already existed before Phase 5.
- **Fixture-mode form filling (`lib/browser/eval/fixtureFill.ts`) only ever runs
  against `lib/browser/eval/fixtures.ts`'s local synthetic HTML** — exercised by the
  evaluation suite and tests, never by the live pipeline above, and never against a
  real employer site of any kind.
- **A new, separate `ApplicationPlan` Prisma model, not a repurposing of
  `Review`/`Approval`/`Attempt`.** Those three remain reserved for the still-open
  "verified receipt" dispatch model (Phase 6) that will eventually wire into
  `lib/agent/runner.ts`'s actual submit click — Phase 5 does not touch that wiring.
- **A new, separate `browser_automation` BullMQ queue**, not `ai_pipeline` — a slow
  or stuck browser session never blocks the text-only AI pipeline and vice versa.
  The live "Inspect application" button calls `runBrowserInspectionPipeline`
  synchronously (same pattern as Phase 4's match/tailor/screening routes); the queue
  handler exists as tested, standalone infrastructure for a later phase, mirroring
  `ai_pipeline`'s own current status.
- **Field classification is deterministic (keyword/regex), never a model call.**
  Demographic/consent categories require an explicit keyword match — never inferred
  from weak signal — and are never auto-selected by the answer-mapping cascade
  regardless of what value might be available.
- **The evaluation framework's numbers describe synthetic fixtures, not real
  platforms.** `docs/BROWSER_EVALUATION.md` documents a fixture-count shortfall (42 of
  a suggested 70) and a classification-accuracy shortfall (93.0% vs. a suggested 95%)
  honestly, not adjusted to hit either target. Never cite these numbers as live
  Greenhouse/Lever/Ashby/Workday/SmartRecruiters compatibility.
- `npm audit --json` is unchanged from the Phase 3/4 finding above — Phase 5 added
  zero new npm dependencies.

## Phase 5.5 — browser hardening (2026-12-24)

Hardened the Phase 5 browser-automation engine before Phase 6 built on top of it —
full detail in `docs/PHASE_5_5_REPORT.md`:

- **Fixture corpus grew from 42 to 75** synthetic ATS fixtures, with an 80/20
  `dev`/`holdout` split so rule-tuning was judged only against `dev`-split failures.
- **Classification accuracy went from 93.0% to 100%** (both splits) by fixing three
  diagnosed root causes in `lib/browser/mapping/classify.ts` — consent-checkbox group
  pollution, "experience" keyword overmatch, and a multi-step-fixture discoverability
  gap. **This is measured against a self-authored synthetic corpus, not a live-platform
  compatibility claim** — `docs/ATS_ADAPTERS.md`'s existing warning applies equally here.
- **A controlled, off-by-default AI fallback** (`lib/browser/mapping/aiClassify.ts`,
  env `BROWSER_AI_CLASSIFICATION_ENABLED`) only runs for fields the deterministic
  cascade leaves `unknown`/low-confidence; sensitive categories (demographic/consent/
  work-authorization/sponsorship) are structurally excluded from its output schema,
  not merely prompt-discouraged, and any result is capped at confidence 0.6 with
  `reviewRequired: true`.
- **Legacy execution path audit**: traced every reachable path from an API route down
  to `fillField`/`clickElement`/`uploadFile` — no bypass of the approval gate or
  `LIVE_SUBMISSION_ENABLED` was found. One safety-classification check was
  consolidated into the shared `lib/browser/policies/actionPolicy.ts` with zero
  behavior change.
- **`tests/e2e-pipeline.spec.ts`** exercises the full chain (manual URL → ingestion →
  AI pipeline → browser inspection → field mapping → plan → review-readiness) against
  the real test database, and surfaced a real pre-existing bug — `lib/ai/gateway.ts`'s
  rate limiter now skips the `mock` provider (it never calls a real API, so there's
  nothing to rate-limit), fixing a full-suite-only test timeout.
- 124/124 tests passed (117 inherited + 7 new/expanded test files); lint/typecheck/
  build clean; `npm audit --json` unchanged, zero new dependencies.

## Phase 6 — human approval and submission architecture (2026-12-24)

Wires the Phase 3 `Review`/`Approval`/`Attempt` tables — modeled since Phase 3, never
previously read or written by any code — into a complete, working approval →
execution → reconciliation pipeline. Full detail in `docs/PHASE_6_REPORT.md`;
sub-documents in `docs/APPROVAL_ARCHITECTURE.md`, `docs/SUBMISSION_ENGINE.md`,
`docs/RECONCILIATION.md`, `docs/APPLICATION_TRACKER.md`.

- **`lib/review/snapshot.ts`'s `createOrRefreshReview()` is the only place a `Review`
  row is ever created** — an immutable snapshot (exact answers, consent selections,
  document digests, a canonical `payloadDigest`) of exactly what's being approved,
  tied to one `ApplicationPlan` version. Any later edit (reinspection, a changed
  answer) mints a fresh `Review` and explicitly revokes any unconsumed prior approval
  — it can never retroactively change what was already approved.
- **`lib/approval/service.ts`'s `grantApproval()` is the only place an `Approval` row
  is ever created**, and it unconditionally refuses `mode: "live"`. `Approval.reviewId`
  is `@unique`, so concurrent double-grant protection is free from the schema — no
  application-level locking was needed. A ten-minute default lifetime
  (`APPROVAL_EXPIRY_SECONDS`), expiry/revocation/consumption kept as three distinct,
  auditable reasons, never one boolean.
- **`lib/execution/`'s `dispatchAttempt()` implements `docs/DATABASE_DESIGN.md`'s
  transition rules 4–5**: revalidates ownership, review-currency, plan-currency and
  validity; consumes the approval and opens an `Attempt` in one short transaction;
  commits *before* any browser I/O; only then runs the selected executor.
  `SimulationExecutor` performs zero I/O. `SyntheticEmployerExecutor` drives a real,
  isolated Playwright session against a **local, in-memory-only fixture**
  (`page.setContent()`, never `page.goto()`) — a deliberately separate fixture set
  from Phase 5's `lib/browser/eval/fixtureFill.ts`, which stays exactly as Phase 5
  left it. `LiveExecutor` throws unconditionally with zero I/O of any kind.
- **`live` is a reserved `ExecutionMode` value with no working implementation,
  rejected at four independent layers**: `grantApproval()`, the `/approve` route's
  own allow-list, `dispatchAttempt()`'s independent re-check, and `LiveExecutor`
  itself. `docs/PHASE_6_REPORT.md` §4 is the canonical statement of this — do not
  weaken or remove any of the four without first building the verified-receipt
  dispatch model `docs/DATABASE_DESIGN.md`'s transition rules 4–6 describe.
- **A confirmed outcome always requires positive pattern-matched evidence**
  (`lib/execution/confirmation.ts`) — never "the click didn't throw." An ambiguous
  or missing result, or a validation-error banner, is classified `unknown`/`rejected`,
  never `confirmed`.
- **Crash recovery is narrowly scoped, not a reuse of Phase 3's
  `recoverIfOrphaned`**: only a `dispatching` `Attempt` whose application is still
  `SUBMITTING` after a restart is treated as orphaned (→ `UNKNOWN`, never
  auto-retried) — Phase 6's `READY_FOR_REVIEW`/`APPROVED` are meant to sit
  indefinitely, unlike the legacy runner's in-memory-run model.
- **Reconciliation is always a deliberate human verdict**
  (`lib/reconciliation.ts`'s `reconcileAttempt()`) — no automatic process ever reads
  the pending-attempt queue. A verified non-delivery returns to `READY_FOR_REVIEW`
  for a fresh review+approval cycle, never a direct retry of the same attempt.
- **The application tracker (`lib/tracker.ts`) is a derived read model, no new
  table** — `executionMode` on every row is always `simulated`/`synthetic_employer`,
  never conflating a real and a simulated outcome.
- **Two genuine, previously-latent concurrency bugs in Phase 3/4 code were found and
  fixed** by this phase's real load test (not fabricated numbers): `lib/owner.ts`'s
  `getCurrentOwnerId()` now memoizes the in-flight bootstrap promise itself (not just
  its resolved value); `lib/repo/profile.ts`'s `createProfileVersionSnapshot()` now
  takes a `SELECT ... FOR UPDATE` row lock on the owner's `CandidateProfile` before
  computing the next revision, with a bounded retry as defense-in-depth. See
  `docs/PHASE_6_REPORT.md` §5.
- **30 new tests** (`tests/review-approval-execution.spec.ts`,
  `tests/approval-security.spec.ts`, `tests/review-approval-api.spec.ts`,
  `tests/phase6-performance.spec.ts`) — **154/154 tests pass** total. A grep-based
  test asserts `lib/execution`/`lib/approval`/`lib/review` never import
  `lib/agent/runner`/`lib/agent/actions`, and vice versa — the legacy live-submission
  path remains completely untouched. `npm audit --json` unchanged, zero new
  dependencies.
- **Not committed or pushed** — both Phase 5.5 and Phase 6 remain working-tree-only
  pending the user's explicit go-ahead, per standing instructions.

## Phase 7 — frontend redesign (2026-12-24)

A presentation-layer-only addition: a new `app/(shell)/` route tree (12
pages), a 33-component design system (`components/ui/`), a command palette,
and a fully client-side Demo Mode — see `docs/FRONTEND_ARCHITECTURE.md`,
`docs/DESIGN_SYSTEM.md`, `docs/DEMO_MODE.md`, `docs/ACCESSIBILITY.md`,
`docs/VISUAL_QA.md` and `docs/PHASE_7_REPORT.md` for full detail.

- **Additive, not a rewrite.** The legacy Phase 2–6 workspace (`app/app/`)
  is completely unchanged and still reachable at `/app`; the new shell lives
  at `/overview` and 11 sibling routes. No Prisma model, workflow
  transition, queue, approval/execution/reconciliation rule, or safety check
  from any prior phase changed — every new page calls the exact same API
  routes those phases already built. Known gap: the landing page's CTAs
  still link to `/app`, not `/overview`.
- **An original design-token set and component library**, not copied from
  any existing product — semantic HSL tokens (`app/globals.css`), a
  `-text`/base split for colors that serve as both solid-fill-button text
  and literal inline text (`docs/DESIGN_SYSTEM.md`), built on unstyled Radix
  UI primitives in the shadcn/ui compose-your-own pattern but with its own
  palette and component surface.
- **Demo Mode (`lib/demo/`, `components/demo/`) is fully synthetic and
  client-side-only** — `useApiFetch()` is the single data-access path every
  page uses; when enabled it routes through `demoFetch()`, which never
  issues a real network request at all, serving a seeded 20-job dataset
  instead. No API key, no Postgres/Redis, no real employer or LLM contact
  of any kind. **Two real isolation bugs were found and fixed this phase**:
  `findDemoApplication()` originally bypassed the mutable demo-data overlay
  entirely (granting approval never visibly took effect); two shell hooks
  (`use-system-status.ts`, `topbar.tsx`) called `fetch()` directly instead
  of `useApiFetch()`, silently leaking real-backend reads into a Demo Mode
  session. Both are now also covered by a regression test asserting zero
  real `/api/*` requests occur anywhere in Demo Mode.
- **WCAG 2A/2AA verified with axe-core**, not eyeballed — `docs/ACCESSIBILITY.md`
  documents the method, every real finding (a Radix-`Tabs`-as-segmented-
  control `aria-controls` bug, three distinct color-contrast root causes, two
  missing `aria-label`s) and its fix. Zero violations across all 12 pages ×
  both themes, desktop (24 automated tests, `npm run test:frontend`) and
  mobile (manually verified clean, not yet in the automated suite).
- **A real, separate Playwright config and command** (`playwright.frontend.config.ts`,
  `npm run test:frontend`, 29 tests) — deliberately not part of `npm run
  check`/`npm test`, since Demo Mode needs no database at all and folding a
  real-browser suite into the fast backend feedback loop would slow it down
  for no benefit. The main `playwright.config.ts` gained `testIgnore:
  "**/frontend/**"` after this new suite was briefly auto-discovered and run
  against the wrong config — a real regression caught and fixed before being
  reported as done.
- **Visual verification against real renders**, not just passing tests —
  48 screenshots (`docs/screenshots/{desktop,mobile}/{light,dark}/`) and a
  full scripted product walkthrough found and fixed real defects (two chart-
  rendering bugs, a demo-data date-clustering bug, a Review Center panel
  stuck showing "Grant approval" for an already-submitted application, a
  mobile banner overflow) — see `docs/VISUAL_QA.md`, including what was
  investigated and correctly ruled out as a false alarm.
- **Not committed or pushed** — Phase 7 remains working-tree-only pending
  the user's explicit go-ahead, per standing instructions.

## Dependency / security status (Phase 2, 2026-12-23)

- Node `v24.17.0`, npm `12.0.1` — satisfies the `engines.node >=20.9.0` constraint.
- `npm ci --ignore-scripts` → `npm audit fix` (no `--force`) applied: all 17 of 18
  advisories resolved within existing semver ranges, including the **critical** Next.js
  RCE pair (GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr, fixed by the in-range bump to
  `next@16.5.3`) and the high-severity `domutils`/`css-select` ReDoS/CPU-exhaustion chain
  reachable through `node-html-parser`, which is on the untrusted-HTML path for
  candidate-supplied job postings (`lib/jobs/ats.ts`).
- **Resolved in Phase 2:** `zod` was bumped `3.25.76 → 4.6.7`, closing GHSA-mrhx-c7xc-m3w5
  (memory exhaustion on oversized constrained collections) — the last open finding from
  Phase 1. Verified both statically (`npm run typecheck`/`build`/`test` all pass) and at
  runtime (`openai/helpers/zod`'s `zodTextFormat` produces an identical JSON-schema shape
  under v4, and `schema.parse()`/validation-rejection behavior is unchanged) before
  trusting it — all current schemas (`lib/resume/schema.ts`, `lib/jobs/match.ts`,
  `lib/jobs/ats.ts`) use only `z.object/string/array/number().int().min().max()/.describe()`,
  none of the APIs that actually changed between v3 and v4. `npm audit --json` now
  reports **zero vulnerabilities at every severity** (`docs/sbom/npm-audit-2026-12-23.json`).
  An SBOM was generated with `npm sbom --sbom-format cyclonedx`
  (`docs/sbom/sbom-2026-12-23.cyclonedx.json`, 420 components, full tree).
- Two packages needed install-script approval (`npm install-scripts approve`), both
  reviewed and legitimate: `fsevents` (native macOS file-watcher binding, via
  `tailwindcss → chokidar`) and `unrs-resolver` (native resolver binary, via
  `eslint-config-next → eslint-import-resolver-typescript`). Both are dev-only.
  Recorded in `package.json`'s `allowScripts` block — review any future addition here.
- `mammoth`'s nested `argparse@1.0.10 → sprintf-js@1.0.3` CLI-path advisory
  (moderate DoS) is present but unreachable: this app only calls
  `mammoth.extractRawText()` (`lib/resume/parse.ts`), never mammoth's CLI.
- Lockfile metadata drift noted in `docs/SECURITY.md` (`roleflow-demo`/`0.1.0` vs.
  `roleflow`/`1.0.0`) self-corrected once `npm ci` regenerated the lockfile against
  the current `package.json` — no longer an issue.
- `cross-spawn@7.0.6` critical advisory is Windows-only command injection, dev-only
  (ESLint toolchain transitive dep), irrelevant to this app's loopback-only deployment
  target, but was fixed anyway by `npm audit fix` (now `7.1.2`).

Re-run `npm audit --json` before any release decision — this snapshot is dated
2026-12-23 and will drift. Regenerate the SBOM (`npm sbom --sbom-format cyclonedx`) at the
same time; `docs/sbom/` holds dated snapshots, not a continuously-updated file.

### Phase 3 dependency note (2026-12-23)

`prisma`/`@prisma/client` are deliberately pinned to `^7`, not the current major
(`8`) — Prisma 8's CLI is restructured around Prisma Platform/cloud Postgres
deployment and drops the classic `migrate dev`/`validate`/`generate` workflow
this app's self-hosted, Docker-Compose-Postgres architecture needs. This is the
direct cause of `npm audit --json` now reporting 4 high-severity findings
(`effect` via `@prisma/config`, `mysql2`, and `prisma`/`@prisma/config` wrapping
both) — confirmed via `npm explain` to be reachable only through the `prisma`
devDependency CLI tool itself, never imported by `app/`/`lib/`; `fixAvailable`
for all 4 is the Prisma 8 major bump. Accepted and documented
(`docs/PHASE_3_REPORT.md` §5–6), not silently ignored. Re-check this the next
time Prisma ships a 7.x release addressing either advisory, or if Prisma 8
regains a compatible self-hosted workflow.

## Commands

```
npm run dev        # next dev -H 127.0.0.1 (loopback only)
npm run lint        # eslint .
npm run typecheck   # next typegen && tsc --noEmit
npm run build       # next build
npm test            # playwright test (needs Postgres+Redis running — see below)
npm run check       # lint && typecheck && test
npm run test:frontend   # playwright test --config=playwright.frontend.config.ts — Phase 7
                        # real-browser/accessibility tests (tests/frontend/), no DB needed,
                        # deliberately NOT part of `npm run check`/`npm test` — see
                        # docs/TESTING_STRATEGY.md's Phase 7 section
npm audit --json    # dependency scan — re-run before any release decision
npm sbom --sbom-format cyclonedx   # regenerate the SBOM

docker compose up -d postgres redis          # local Postgres (127.0.0.1:5433) + Redis (127.0.0.1:6380)
docker compose --profile workers up -d worker  # optional: the background-queue worker container
npx prisma migrate deploy                    # apply migrations to DATABASE_URL
npx prisma studio                             # inspect the database
npx tsx lib/queue/worker.ts                   # run the worker directly (no Docker)
npx tsx scripts/migrate-json-to-postgres.ts --dry-run   # preview a JSON→Postgres migration
```

All of lint/typecheck/build/test pass clean on this checkout as of Phase 6 (154/154
tests: 54 Phase 1–3 + 38 Phase 4 AI-engine tests + 25 Phase 5 browser-automation tests
+ 7 Phase 5.5 browser-hardening tests + 30 Phase 6 approval/execution/reconciliation/
tracker tests), including the AI gateway, matching, retrieval, validation, screening,
orchestrator and evaluation specs, the ATS detection, form inspection, session
isolation, field mapping, plan versioning, fixture-mode filling and browser evaluation
specs, the end-to-end pipeline integration test, and the Phase 6 review/approval/
execution, security-regression and performance specs.
`npx playwright install chromium` is required once before `npm test` works locally.
**Tests now require `docker compose up -d postgres redis` to already be running** —
`tests/global-setup.ts` creates its own isolated `applypilot_test` database and
Redis logical DB on that running Postgres/Redis, never the real dev database or
`data/` directory, mocks `global.fetch` for ATS calls, and sets
`AI_PROVIDER_DEFAULT=mock` so every test exercises only the deterministic mock LLM
provider — never a real, paid OpenAI/Anthropic/Ollama call. Full setup walkthrough:
`docs/LOCAL_DEVELOPMENT.md`.

`npm run test:frontend` (29 tests: 5 shell-navigation + 24 accessibility, both
`tests/frontend/`) runs against a real `npm run dev` server
(`playwright.frontend.config.ts` starts it automatically if not already
running) with Demo Mode pre-enabled — **no database required at all**, since
Demo Mode is pure client-side synthetic data. `npm test`'s own
`playwright.config.ts` has `testIgnore: "**/frontend/**"` so the two suites
never collide.

## Environment

Copy `.env.example` to `.env.local`. `OPENAI_API_KEY` is required for anything that
touches resume parsing, matching, tailoring, or the browser agent. `DATABASE_URL`
and `REDIS_URL` are required as of Phase 3 — the app no longer runs without a
reachable Postgres and Redis (see `docs/LOCAL_DEVELOPMENT.md`). As of Phase 4,
`AI_PROVIDER_DEFAULT`/`AI_PROVIDER_<TASK>` select which of `openai`/`anthropic`/
`ollama`/`mock` each AI task uses (default `openai`); `ANTHROPIC_API_KEY`/
`OLLAMA_BASE_URL` are only needed if a task is configured to use that provider;
`AI_PRICING_JSON`/`AI_DAILY_BUDGET_USD`/`AI_MAX_COST_PER_APPLICATION_USD` are all
optional — see `.env.example` and `docs/LLM_PROVIDERS.md` for the full list. As of
Phase 5, `BROWSER_SESSION_TIMEOUT_MS`/`BROWSER_MAX_CONCURRENT_SESSIONS` are optional
bounds on the new isolated inspection sessions (`lib/browser/sessions/manager.ts`),
distinct from `AGENT_MAX_STEPS` above. As of Phase 5.5, `BROWSER_AI_CLASSIFICATION_ENABLED`
(default `false`) gates the controlled AI field-classification fallback. As of Phase 6,
`APPROVAL_EXPIRY_SECONDS` (default `600`) controls how long a granted `Approval`
stays valid before dispatch must be re-authorized. Never commit `.env.local`; never
print its contents in logs, commit messages, or chat.

## Working rules for Claude in this repo

- Treat `docs/*.md` as the spec. If code and docs disagree, that's a finding to
  surface, not something to silently "fix" by editing the docs.
- `autoSubmit` is gone, not merely off. Never reintroduce a parameter, flag or UI
  control that lets a submission proceed without a fresh, in-run `waitForUser` approval.
- Never add a job source, search, discovery, "suggested jobs" or model-chosen
  destination. The only path into `lib/jobs/ingest.ts` is a URL a candidate pasted or
  confirmed from a CSV preview — never one the model or a scraper found.
- Never point the browser agent, or `importJobFromUrl`/`importJobRows`, at a real
  employer site during development — use the fixtures described in
  `docs/TESTING_STRATEGY.md`, or mock `global.fetch` as `tests/job-import.spec.ts` does.
- Don't add fallback/guessing behavior for missing resume facts — the product
  requirement is to ask the candidate, not infer.
- Keep `data/` and `.env.local` out of git (already gitignored — don't change that).
- Any `git push`, PR, or other publish action needs the user's explicit go-ahead
  for that specific action, every time.
- Do not flip `LIVE_SUBMISSION_ENABLED` to `true`, make it default `true`, or remove
  the check in `runner.ts`, until the verified-receipt dispatch model
  (`docs/DATABASE_DESIGN.md`'s transition rules 4–6, Phase 6) exists.
- Do not add automatic retry, backoff or a queue for the submission step itself —
  that machinery exists only for the 6 background queues (ingestion, extraction,
  resume parsing, document preparation, the Phase 4 AI pipeline, the Phase 5 browser
  automation pipeline), never for a submit click.
- `lib/browser/orchestrator.ts`'s `runBrowserInspectionPipeline` is inspection-only
  against a real posting by construction — never add a call to `fillField`/
  `clickElement`/`uploadFile` from it or from any new code path that touches a real
  job's `applyUrl`. Fixture-mode filling (`lib/browser/eval/fixtureFill.ts`) must stay
  reachable only from `lib/browser/eval/` and tests, never from the live pipeline. See
  `docs/BROWSER_SAFETY.md`'s grep-verifiable checks before changing either.
- Do not repurpose the `Review`/`Approval`/`Attempt` Prisma models for anything
  Phase 5's `ApplicationPlan` needs — Phase 6 is their intended consumer
  (`lib/review/`, `lib/approval/`, `lib/execution/`); add a new model instead, as
  Phase 5 did for `ApplicationPlan`.
- `ExecutionMode.live` has no working implementation and is rejected at four
  independent layers (`docs/PHASE_6_REPORT.md` §4; `docs/SUBMISSION_ENGINE.md` §1).
  Do not remove, weaken, or route around any of the four checks, and do not wire
  `LiveExecutor` to real browser/network I/O, until the verified-receipt dispatch
  model (`docs/DATABASE_DESIGN.md`'s transition rules 4–6) exists and is explicitly
  requested.
- `lib/execution/syntheticEmployer/fixtures.ts` is a separate, Phase-6-owned fixture
  set — do not merge it with or route it through `lib/browser/eval/fixtureFill.ts`,
  which must stay reachable only from `lib/browser/eval/` and tests per the existing
  rule above. Its executor must keep using `page.setContent()` only — never add a
  `page.goto()` call to it.
- A script that imports `lib/db.ts` (directly or transitively) and also calls
  `loadEnvConfig` itself must load that import dynamically, after the
  `loadEnvConfig()` call — see `docs/LOCAL_DEVELOPMENT.md`'s troubleshooting note.
  A static top-level import can be hoisted ahead of `loadEnvConfig()` and will
  throw "DATABASE_URL is not set" even though the file looks correctly ordered.
- `lib/db.ts`'s `prisma` and `lib/queue/connection.ts`'s `redisConnection` are
  lazy `Proxy` exports on purpose, caching the real client/connection
  unconditionally on `globalThis` (not gated by `NODE_ENV`). Do not change
  either back to an eager module-scope instance: `next build` imports every
  route module (even fully dynamic ones) to collect its route-segment
  config, and an eager client that reads `DATABASE_URL`/`REDIS_URL` at import
  time breaks the build whenever those aren't set in the build environment —
  this actually happened mid-Phase-3 and is documented in
  `docs/PHASE_3_REPORT.md` §3. If you add another module that constructs a
  database/Redis/external-service client at module scope, use the same lazy,
  unconditionally-cached pattern, and verify it by running `npm run build`
  with the relevant env var unset, not just by reading the code.
- Every `app/(shell)/**` page or `components/**` client component must call
  `useApiFetch()` (`components/demo/use-api-fetch.ts`), never `fetch()`
  directly, for any call to a real `/api/*` route — a raw `fetch()` silently
  bypasses Demo Mode and leaks a real-backend read/write into what should be
  an isolated synthetic session (two real instances of exactly this were
  found and fixed in Phase 7; see `docs/DEMO_MODE.md`). A new background
  poll or one-off data fetch is not an exception.
- Any new `lib/demo/*.ts` lookup over `DemoApplication` state must read
  through `lib/demo/store.ts`'s overlay-aware accessors
  (`getDemoApplications()`/`findDemoApplication()`), never index directly
  into `lib/demo/dataset.ts`'s static `DEMO_APPLICATIONS` array — doing so
  silently un-does any mutation `patchDemoApplication()` made (this exact
  bug shipped once this phase and was fixed; see `docs/DEMO_MODE.md`).
- `tests/frontend/**` stays on `playwright.frontend.config.ts`
  (`npm run test:frontend`), never `npm test`/`playwright.config.ts` — the
  latter's `testIgnore: "**/frontend/**"` exists specifically to prevent
  this suite from being auto-discovered and run against the wrong config
  (no `baseURL`/`webServer`, no isolated test database). Do not remove that
  `testIgnore` line, and do not add `npm run test:frontend` to `npm run
  check` — see `docs/TESTING_STRATEGY.md`'s Phase 7 section for why they're
  deliberately kept apart.
- Any new color usage must follow `docs/DESIGN_SYSTEM.md`'s `-text`/base
  token split (a solid-fill button/badge background uses the base token; a
  literal inline-text or text-on-tint-background usage uses the `-text`
  variant) — verify a new or changed color value with the same WCAG
  luminance/contrast-ratio method `docs/ACCESSIBILITY.md` documents, not by
  eye. Run `npm run test:frontend` (includes the 24 axe-core accessibility
  tests) before considering any visual change to a shell page done.
