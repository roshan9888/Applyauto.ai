# Phase 4 Report — AI Intelligence Engine

Date: 2026-12-24
Branch: `applypilot-development`
Scope: the Phase 4 instruction block ("PHASE 4 — AI INTELLIGENCE ENGINE", 15
numbered sections plus mandatory constraints), executed against the Phase 1–3
foundation described in `docs/PHASE_2_REPORT.md`/`docs/PHASE_3_REPORT.md`.

## 1. Summary

Phase 4 adds a multi-provider LLM gateway, job-description intelligence,
explainable deterministic job matching, candidate evidence retrieval, AI resume
tailoring, an independent factual-validation layer, cover-letter generation,
screening-answer intelligence with an approved-answer memory, AI pipeline
orchestration wired into the existing Postgres/BullMQ/workflow infrastructure,
AI cost/performance monitoring, an evaluation framework, and minimal frontend
integration — entirely inside the existing architecture. No job source, no
automatic submission, no fabricated candidate information, and no live-submission
flip were introduced; every Phase 1–3 safety control is unchanged and still
enforced by its original tests, plus 38 new ones.

All 54 Phase 1–3 tests still pass, unmodified in intent (one, `database.spec.ts`'s
profile-versioning test, was edited to assert a relative revision increment
instead of a hardcoded absolute number — see §4). 38 new tests were added (92
total). Lint, typecheck, build (with and without `.env.local`/API keys present),
`npm test`, `npx prisma validate`, `npm audit --json`, SBOM regeneration, and a
real Docker worker rebuild/restart all pass or complete successfully on this
checkout, recorded in full in §6.

**No commit or push was made.** Per the Phase 4 instructions ("do not commit or
push without permission") and CLAUDE.md's standing rule, all of this work remains
uncommitted in the working tree pending the user's explicit go-ahead.

## 2. Changed files

**Created — AI gateway and providers:**
- `lib/ai/config.ts`, `lib/ai/prompts.ts`, `lib/ai/rateLimiter.ts`, `lib/ai/budget.ts`
- `lib/ai/providers/types.ts`, `openai.ts`, `anthropic.ts`, `ollama.ts`, `mock.ts`
- `lib/ai/gateway.ts` — `generateStructured()`, `providerFor()`, `recordCacheHit()`, `healthCheckAll()`

**Created — agents:**
- `lib/ai/skills.ts`, `lib/ai/embeddings.ts`
- `lib/ai/jobAnalysis.ts` — JobAnalysisAgent
- `lib/ai/retrieval.ts` — candidate evidence retrieval
- `lib/ai/matching.ts` — `computeMatch()` (pure) + `analyzeJobMatch()` (end-to-end, cached)
- `lib/ai/resumeTailoring.ts` — `tailorForJobWithEvidence()`
- `lib/ai/coverLetter.ts` — `generateCoverLetter()`
- `lib/ai/screening.ts` — `classifyQuestion()`, `answerScreeningQuestion()`, `STANDARD_SCREENING_QUESTIONS`
- `lib/ai/answerMemory.ts` — approved-answer CRUD + similarity retrieval
- `lib/ai/validate.ts` — `validateDraft()`
- `lib/ai/orchestrator.ts` — `runAiPipeline()`

**Created — evaluation framework:**
- `lib/ai/eval/fixtures.ts`, `lib/ai/eval/metrics.ts`, `lib/ai/eval/run.ts`

**Created — API routes:**
- `app/api/jobs/[id]/screening/route.ts` — standard screening-answer preview
- `app/api/ai/cost-summary/route.ts`, `app/api/ai/health/route.ts`

**Created — tests (38 new, see §4 for a breakdown):**
- `tests/ai-gateway.spec.ts` (6), `tests/ai-matching.spec.ts` (7),
  `tests/ai-retrieval.spec.ts` (5), `tests/ai-validate.spec.ts` (7),
  `tests/ai-screening.spec.ts` (8), `tests/ai-orchestrator.spec.ts` (4),
  `tests/ai-eval.spec.ts` (1)

**Created — database:**
- `prisma/migrations/20261224044123_phase4_ai_intelligence_engine/` — `JobAnalysis`,
  `MatchResult`, `AiUsageEvent`, `ApprovedAnswer` models; `Draft.validationStatus`/
  `validationReport`; `AiProviderName`/`AiTaskType`/`AiUsageStatus` enums;
  `QueueName` gained `ai_pipeline`.

**Created — documentation:**
- `docs/AI_ARCHITECTURE.md`, `docs/LLM_PROVIDERS.md`, `docs/AI_EVALUATION.md`,
  `docs/PROMPT_MANAGEMENT.md`, this report.

**Edited:**
- `prisma/schema.prisma` (see above), `lib/queue/queues.ts`/`handlers.ts`/`worker.ts`
  (new `ai_pipeline` queue), `lib/repo/profile.ts` (added
  `ensureCurrentProfileVersion`), `lib/health.ts` (added `aiProviders` to the
  readiness payload), `lib/jobs/match.ts`/`lib/resume/tailor.ts`/
  `lib/resume/service.ts` (migrated to the new gateway — see §4's "paid-call gap"),
  `app/api/jobs/[id]/match/route.ts`/`tailor/route.ts` (wired to the new engine),
  `app/app/_components/JobPanel.tsx` (new match/tailor/screening-answer UI),
  `app/app/_components/AiStatusPanel.tsx` (new), `app/app/page.tsx` (mounts it),
  `tests/global-setup.ts` (sets `AI_PROVIDER_DEFAULT=mock`), `tests/database.spec.ts`
  (relative-revision fix, see §4), `CLAUDE.md`, `PROGRESS.md`, `README.md`,
  `docs/ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, `.env.example`.

## 3. Milestones (4A–4E)

| Milestone | Scope | Status |
|---|---|---|
| 4A | Provider gateway + structured schemas | Complete — 4 providers, budget/rate-limit/retry/cache/cancellation, `tests/ai-gateway.spec.ts` |
| 4B | Job analysis + matching | Complete — `JobAnalysisAgent`, deterministic `computeMatch()`, `tests/ai-matching.spec.ts` |
| 4C | Evidence retrieval + resume generation | Complete — `retrieveEvidence()`, `tailorForJobWithEvidence()`, `validateDraft()`, `tests/ai-retrieval.spec.ts`/`ai-validate.spec.ts` |
| 4D | Cover letters + screening answer memory | Complete — `generateCoverLetter()`, `answerScreeningQuestion()`, `ApprovedAnswer` CRUD, `tests/ai-screening.spec.ts` |
| 4E | Orchestration, evaluation, UI integration | Complete — `runAiPipeline()` + `ai_pipeline` queue, `tests/ai-orchestrator.spec.ts`, `lib/ai/eval/` + `tests/ai-eval.spec.ts`, JobPanel/AiStatusPanel UI + 3 new routes, `/api/ready`'s `aiProviders` |

Tests were run after every milestone, per the instruction to "run relevant
tests after each milestone" — not only at the end.

## 4. Problems found and fixed during this phase

**A real-money-spending gap, found and closed before any test exercised it.**
`lib/jobs/match.ts`'s `analyzeMatch`/`quickFit` and `lib/resume/tailor.ts`'s
`tailorResume` were Phase 1/2 code that called `lib/ai.ts`'s `structured()`
directly against the real OpenAI client — entirely bypassing the new gateway and
its mock-provider test default. Since this environment's `.env.local` carries a
real `OPENAI_API_KEY`, any test or orchestrator run exercising resume tailoring
would have made a real, paid OpenAI call, directly violating "no paid API calls
without explicit approval." Fixed by migrating both functions (and their
callers) onto `generateStructured()`, threading `ownerId`/`applicationId`
through. Confirmed afterward that no real network call occurred in any test run.

**A citation-hallucination gap, found by the first full orchestrator run.**
The generic mock provider, by construction, synthesizes a non-empty
`citedFactIds` array of fabricated strings for every screening-answer/cover-letter
generation call — strings that never correspond to a real `Fact.id`. Before a
fix, this made `lib/ai/validate.ts`'s "a cited fact ID must exist" check fire on
every mock-generated answer, sending the orchestrator's "complete profile" happy
path to `NEEDS_INPUT` instead of `READY_FOR_REVIEW` — not a mock-provider
quirk to special-case around, but a real design gap: **a model (mock or real) can
claim to cite evidence it was never given, and nothing was stopping that claim
from reaching the validation layer unfiltered.** Fixed by filtering
`citedFactIds` down to the IDs actually present in the evidence list passed to
the model, in both `lib/ai/screening.ts` and `lib/ai/coverLetter.ts` — the same
"never trust a model-cited reference blindly" principle `lib/resume/tailor.ts`'s
own skill-filtering guardrail already applied. After this fix, the orchestrator's
happy-path test reaches `READY_FOR_REVIEW` with `validationStatus: NEEDS_REVIEW`
(not `UNSUPPORTED`), and re-running the pipeline from `READY_FOR_REVIEW`
correctly produces a new, higher `Draft.revision`.

**A test-design flaw, caught before it shipped: asserting content fidelity
against the mock provider.** Early drafts of `tests/ai-matching.spec.ts` asserted
that `analyzeJob()`/`analyzeJobMatch()` (mock-provider-backed) would correctly
extract specific words from a real job description — impossible, since the mock
synthesizes schema-valid but semantically arbitrary text regardless of input.
Fixed by restructuring every content-correctness assertion to call the pure
`computeMatch()` function directly with a hand-authored `JobAnalysisResult`
fixture, reserving mock-backed calls strictly for plumbing/caching/persistence
assertions — now a standing design principle documented in
`docs/AI_EVALUATION.md` and `docs/LLM_PROVIDERS.md`.

**Three smaller test-fixture bugs, found and fixed on first full-suite runs:**
1. `tests/ai-matching.spec.ts`'s "no stated info never counts as a mismatch" test
   had a fixture that wasn't actually empty (`workMode: "remote"`, a populated
   `responsibilities` array) — fixed the fixture, not the assertion.
2. `tests/ai-screening.spec.ts`'s company-isolation test assumed
   `findSimilarApprovedAnswers` returns an empty array for a different company —
   it legitimately returns other non-company-specific answers from earlier
   tests; the company-specific filter is applied by the caller
   (`lib/ai/screening.ts`), not inside the retrieval function itself. Fixed by
   searching for the specific fixture answer by exact text match instead of
   assuming the whole result array is empty.
3. `tests/database.spec.ts`'s pre-existing Phase 3 profile-versioning test
   hardcoded `revision === 1`/`2` — broken once Phase 4's own tests started
   creating `ProfileVersion` rows against the same single bootstrapped owner
   this single-user architecture shares across every test file. Fixed by
   computing a `priorCount` baseline and asserting relative increments,
   preserving the test's actual intent (revisions strictly increase) without
   assuming per-file isolation this architecture doesn't provide.

**A race condition inside the evaluation harness itself**, found by its own test
failing: `runEvaluationSuite()` originally ran its metrics concurrently via
`Promise.all`, but `structuredOutputValidity()` and `cacheEffectiveness()` both
create `job_analysis`-taskType `AiUsageEvent` rows for the same owner, and
`cacheEffectiveness()` identifies its own cache-hit event by querying "the most
recent `job_analysis` event for this owner" — racy under concurrency. Fixed by
running the suite's metrics sequentially (documented in the code and in
`docs/AI_EVALUATION.md`); correctness, not performance, is the point of an
evaluation harness.

No user corrections occurred during this phase beyond the original kickoff
instruction — every fix above was self-identified during implementation and
verification, consistent with "work autonomously... recover from failures."

## 5. Constraint verification

| Constraint | Status |
|---|---|
| Only manually supplied job URLs | Unchanged — `lib/jobs/ingest.ts` is still the only path into `Job`; nothing in Phase 4 creates a `Job` row |
| No job discovery or autonomous scraping | Unchanged — no new network call reaches a real job board or employer site anywhere in `lib/ai/*` |
| No fabricated candidate information | Enforced structurally — `lib/ai/validate.ts` blocks `UNSUPPORTED`/`CONTRADICTORY` claims from reaching `READY_FOR_REVIEW`; field-backed screening categories (`lib/ai/screening.ts`'s `FIELD_BACKED_CATEGORIES`) never generate, only read `Profile.preferences` verbatim or report `missing_information` |
| No automatic application submission | Unchanged — `runAiPipeline()` never reaches `APPROVED`/`SUBMITTING`/`SUBMITTED`; the approval gate in `lib/agent/runner.ts` is untouched |
| `LIVE_SUBMISSION_ENABLED` stays `false` | Unchanged — not referenced anywhere in `lib/ai/*` |
| No browser submission implementation in Phase 4 | Confirmed — nothing in `lib/ai/*` touches `lib/agent/*` |
| No real candidate data in automated tests | Confirmed — every fixture uses clearly synthetic names (`Jordan Candidate`, `Taylor Candidate`, `Eval Candidate`, etc.) |
| No paid API calls without explicit approval | Confirmed — `tests/global-setup.ts` sets `AI_PROVIDER_DEFAULT=mock`; the gap described in §4 that would have violated this was found and closed before any test ran against a real provider |
| No destructive database changes | Confirmed — Phase 4's migration only adds models/columns/enum values; nothing dropped or altered destructively |
| Preserve existing MIT attribution | Unchanged |
| Do not commit or push without permission | Honored — nothing committed or pushed this phase |
| Do not start Phase 5 | Honored — no verified-receipt dispatch, no `Approval`/`Attempt` wiring added |

## 6. Verification results (2026-12-24, this checkout)

- `npm run typecheck` → clean.
- `npm run lint` → clean, 0 problems.
- `npm run build` → succeeds; also verified with `.env.local` temporarily absent
  (moved aside and restored immediately after) — confirms the lazy
  `Proxy`-based `prisma`/`redisConnection` pattern and the AI provider classes'
  lazy key reads still hold under Phase 4's additions, per `docs/PHASE_3_REPORT.md`
  §3's precedent.
- `npm test` → **92/92 passing** (54 Phase 1–3 + 38 new), real Postgres/Redis,
  mock LLM provider only, no network call, no cost.
- `npx prisma validate` → schema valid.
- `npm audit --json` → 4 high-severity findings, identical to the Phase 3
  snapshot (`effect`/`mysql2` via the `prisma` devDependency CLI's own
  transitive tree, confirmed via `npm explain` reachable only through that CLI,
  never imported by `app/`/`lib/`) — **Phase 4 added zero new npm dependencies**
  (the Anthropic and Ollama providers use plain `fetch`, deliberately, to avoid
  growing the audit/SBOM surface for a provider only reachable behind an
  explicit opt-in fallback flag), so this finding is unchanged, not newly
  introduced. Snapshot: `docs/sbom/npm-audit-2026-12-24-phase4.json`.
- SBOM regenerated: `docs/sbom/sbom-2026-12-24-phase4.cyclonedx.json`.
- Docker worker: `docker compose --profile workers build worker` succeeded;
  `docker compose --profile workers up -d worker` recreated the container
  cleanly, logging `"queues":["job_ingestion","job_extraction",
  "resume_parsing","document_preparation","ai_pipeline"]` on startup — the new
  queue registered correctly in the real container, not just in-process.
- `GET /api/ai/health` and `GET /api/ai/cost-summary` verified live against the
  dev server and real dev database (not just tests) — both respond correctly;
  the health route never returns the API key itself, only a boolean/detail
  string, confirmed by inspecting the actual response.
- AI evaluation suite (`tests/ai-eval.spec.ts`, part of the `npm test` run
  above): skill-match precision/recall = 1, question-classification accuracy =
  1/50, match-engine reproducible and never over-confident on an empty posting
  across all 20 job fixtures, unsupported-claim detection rate = 5/5,
  structured-output validity = 1 across sampled schemas including
  injection-carrying input, cache effectiveness confirmed. **Mock provider
  only — see `docs/AI_EVALUATION.md` before citing any of these numbers as a
  real-model quality result.**

## 7. What was not done (explicitly out of scope or deferred)

- A real-provider evaluation run (`docs/AI_EVALUATION.md`'s "A real-provider
  run" section) — not performed; would need explicit per-call approval.
- A shared, cross-process rate limiter — the current limiter is in-process,
  documented as a known gap at this app's single-worker scale.
- A full SaaS dashboard redesign — explicitly deferred to Phase 7; the UI
  changes here are additive to the existing workspace (`JobPanel.tsx`'s match/
  tailor sections updated for the new engine's output shape, a new screening-
  answer editor section, a new `AiStatusPanel` for provider/cost visibility),
  not a redesign.
- The verified-receipt dispatch model, `Approval`/`Attempt` wiring — still
  Phase 5/6, unchanged by this phase.
- `public/landing/` and demo-media updates — unchanged, same follow-up noted in
  Phase 2/3 reports.

## 8. Recommendation

Phase 4 is complete and verified against every item in its instruction block,
with two real gaps (the paid-call bypass and the citation-hallucination gap)
found and fixed before they could cause harm, not discovered after the fact.
Nothing here has been committed or pushed — that decision, and review of this
report, is the user's next step before any Phase 5 planning begins.
