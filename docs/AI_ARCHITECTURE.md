# ApplyPilot AI | AI intelligence engine architecture

**Phase 4 • 24 December 2026**

This document describes `lib/ai/*` — the AI intelligence engine added in Phase 4. It
sits entirely inside the "Model gateway" box of `docs/ARCHITECTURE.md`'s proposed
runtime diagram; nothing here changes how work enters the system (still only
`lib/jobs/ingest.ts`) or how a submission is approved (still only
`lib/agent/runner.ts`'s `waitForUser` gate, untouched since Phase 2).

## Why this shape

Phase 4's instructions asked for: a provider-independent gateway; deterministic,
explainable scoring (never an LLM-assigned final score); hard separation between
"what the model generated" and "what is actually true," enforced by an independent
validation layer; and persistence/caching/cost accounting wired into the existing
Postgres/BullMQ infrastructure rather than a new service. Every module below exists
to satisfy one of those constraints directly — see the file-by-file list for which.

## Module map

```
lib/ai/
  config.ts          env-driven AI settings (lib/config.ts's idiom, mirrored)
  gateway.ts          generateStructured() — the one entry point every agent calls
  providers/
    types.ts           AiProvider interface, StructuredCallParams/Result, ProviderError
    openai.ts           wraps the existing openai npm package (responses.parse + zodTextFormat)
    anthropic.ts        plain fetch, forced tool-use structured output — no @anthropic-ai/sdk dependency
    ollama.ts            plain fetch, /api/chat's `format` JSON-schema parameter — no SDK
    mock.ts               deterministic, schema-driven synthetic provider — every test uses only this
  rateLimiter.ts      per-provider in-process sliding-window limiter
  budget.ts            cost estimation, daily/per-application budget enforcement, cost reporting
  prompts.ts           PROMPT_VERSIONS registry — threaded through every call and cache key
  skills.ts             deterministic skill alias/canonicalization table (no model call)
  embeddings.ts        Embedder interface; HashingEmbedder (default) + OpenAiEmbedder (optional)
  jobAnalysis.ts       JobAnalysisAgent — structured extraction, cached per job
  retrieval.ts          candidate evidence retrieval over Fact, hybrid lexical+semantic
  matching.ts           computeMatch() — the deterministic, explainable scoring engine
  resumeTailoring.ts  wraps lib/resume/tailor.ts with evidence + validation + Draft/Document persistence
  coverLetter.ts        grounded cover-letter generation
  screening.ts           ApplicationAnswerAgent — field-backed vs. generated answers
  answerMemory.ts       ApprovedAnswer CRUD + similarity retrieval
  validate.ts            independent factual-validation layer
  orchestrator.ts       runAiPipeline() — ties all of the above into the workflow state machine
  eval/
    fixtures.ts          synthetic job/candidate/question/scenario fixtures
    metrics.ts            per-dimension evaluation functions
    run.ts                 runEvaluationSuite() — see docs/AI_EVALUATION.md
```

## The gateway: one entry point, every call accounted for

`generateStructured()` (`lib/ai/gateway.ts`) is the only way any agent in `lib/ai/*`
talks to a model. No agent module imports a provider class directly. For one call it:

1. **Checks budget** (`lib/ai/budget.ts`'s `assertWithinBudget`) — both a daily cap
   and a per-application cap, both optional (unset = unlimited). A rejected call still
   logs a zero-cost `budget_blocked` `AiUsageEvent` before throwing, so budget
   exhaustion is itself observable.
2. **Resolves provider/model** per task (`aiConfig.provider(task)`/`aiConfig.model(...)`),
   with an optional, explicitly-configured fallback list
   (`AI_FALLBACK_ENABLED=true` **and** `AI_FALLBACK_PROVIDERS=...` — neither alone
   activates it, per "allow fallback providers only when explicitly configured and
   authorized").
3. **Rate-limits** per provider (`lib/ai/rateLimiter.ts`, in-process — honest about
   being process-local given this app's single-worker, single-candidate scope; a
   real multi-instance deployment would need a shared limiter).
4. **Retries** transient failures with bounded exponential backoff
   (`aiConfig.maxRetries()`, distinguishing `ProviderError.transient` from a hard
   failure); an already-aborted or mid-flight-cancelled `AbortSignal` short-circuits
   immediately without charging a retry.
5. **Records usage** (`AiUsageEvent`: provider, model, task, prompt version, input/
   output tokens, estimated cost, duration, retry count, cache-hit flag, status) —
   wrapped in its own try/catch so a logging failure can never take down an
   otherwise-successful call.

Every agent module (`jobAnalysis.ts`, `matching.ts`, `resumeTailoring.ts` via
`lib/resume/tailor.ts`, `coverLetter.ts`, `screening.ts`, `validate.ts`'s secondary
reviewer) calls through this one function — including the two Phase 1/2 call sites
that used to call OpenAI directly (`lib/jobs/match.ts`, `lib/resume/tailor.ts`),
migrated during Phase 4 specifically so the test-environment mock-provider default
(`tests/global-setup.ts`'s `AI_PROVIDER_DEFAULT=mock`) actually covers them — see
`docs/PHASE_4_REPORT.md`'s "a paid-call gap found and closed" note.

## The scoring engine is a pure function, not a model call

`computeMatch()` (`lib/ai/matching.ts`) takes a `JobAnalysisResult` (already
extracted, structured, cached), a `Profile`, and a pre-retrieved evidence map, and
returns a score with **zero model calls**. Six independently-explainable, weighted
components (required skills 30%, experience 25%, title relevance 15%, education
10%, project relevance 10%, location 10% — all env-overridable via
`MATCH_WEIGHT_*`, re-normalized to sum to 1) are combined with fixed arithmetic.
Mandatory eligibility (`eligibilityConcerns`/`eligibilityStatus`) is computed
**separately** and never folded into `score`. Confidence reflects how much the
posting actually stated (five "stated signal" checks), not the score itself — so a
posting that says nothing never looks like a confirmed mismatch, and never looks
like a confirmed match either.

This is why `tests/ai-matching.spec.ts`'s content-correctness tests call
`computeMatch()` directly with a hand-authored `JobAnalysisResult`, never through
`analyzeJob()`'s mock-provider path — see "Mock vs. real" in
`docs/AI_EVALUATION.md` for why that distinction matters everywhere in this codebase.

## The validation layer is deterministic-first by design

`validateDraft()` (`lib/ai/validate.ts`) runs five deterministic checks before any
model is involved: employment dates/titles must exactly match the base resume
(defense in depth alongside `lib/resume/tailor.ts`'s own code-level restoration);
every listed skill must appear, normalized, in the candidate's own resume text; a
numeric claim in generated prose must trace back to a digit sequence actually
present in the original resume; a cited fact ID must exist, belong to this
candidate, **and** actually support the claim it's attached to (Jaccard overlap, not
just existence — "a valid fact ID alone is insufficient"); and a profile edited
after the draft was generated is flagged `NEEDS_REVIEW`, never silently ignored.

An optional secondary LLM reviewer (`runSecondaryReview: true`, off by default) can
only ever **escalate** severity — a worst-of merge (`VERIFIED < NEEDS_REVIEW <
UNSUPPORTED < CONTRADICTORY`) means it can surface something subtle the
deterministic checks missed, but can never clear something they already flagged.
This literally is "use a secondary LLM evaluator only as an additional review
mechanism" from Phase 4's instructions, not a design choice layered on top of it.

**A guardrail added after the orchestrator end-to-end test exposed a gap:** both
`lib/ai/screening.ts`'s `answerScreeningQuestion()` and `lib/ai/coverLetter.ts`'s
`generateCoverLetter()` filter the model's `citedFactIds` down to the fact IDs
*actually offered* in the evidence list before returning them — a model (the mock,
or in principle a real one) can claim to have cited a fact ID it was never given,
and the validation layer must never trust that claim blindly. This is the same
"never trust a model-cited ID" principle `lib/resume/tailor.ts`'s own
skill-list-filtering guardrail already applied to resume skills.

## Orchestration reuses the existing workflow engine verbatim

`runAiPipeline()` (`lib/ai/orchestrator.ts`) advances an `Application` through
*only* edges `lib/workflow/engine.ts`'s `TRANSITIONS` table already allowed before
Phase 4 — no schema or state-graph change was needed:

```
IMPORTED/QUEUED/NEEDS_INPUT/FAILED/CANCELLED/SKIPPED/READY_FOR_REVIEW (re-run)
  → PROCESSING → ANALYZED → DOCUMENTS_READY → READY_FOR_REVIEW | NEEDS_INPUT
```

Steps: analyze the job (cached) + compute the match → evidence-grounded resume
tailoring (persists a `Draft`/`Document`/`DraftFact` revision) → standard screening
answers, generated concurrently (`aiConfig.maxConcurrentTasks()`) → one combined
`validateDraft()` pass over the resume, cover letter and answers together → if
validation is `UNSUPPORTED`/`CONTRADICTORY`, or any field-backed answer is missing,
the application lands in `NEEDS_INPUT` (PRD R4: "unsupported claims block
readiness"); otherwise `READY_FOR_REVIEW`. It never reaches `APPROVED`,
`SUBMITTING` or `SUBMITTED` — the approval gate in `lib/agent/runner.ts` is
untouched, and `LIVE_SUBMISSION_ENABLED` still gates the actual submit click
strictly after it, exactly as Phase 3 left it.

A new `ai_pipeline` BullMQ queue (`lib/queue/queues.ts`, `lib/queue/handlers.ts`,
`lib/queue/worker.ts`) runs this the same idempotent/retry/dead-letter way as the
four Phase 3 queues. **No retry/backoff exists for the submission step itself** —
unchanged from Phase 2/3, and this queue is not that step.

## Caching and idempotency

`JobAnalysis` and `MatchResult` rows are keyed by `(jobId, promptVersion,
descriptionDigest)` / `(applicationId, profileVersionId, jobAnalysisId)` —
re-running match or tailoring against an unchanged job/profile never re-spends an
LLM call; a cache hit logs a zero-cost `AiUsageEvent` with `cacheHit: true` so
"cache effectiveness" (Phase 4 item 11/12) is directly queryable from usage data,
not inferred.

## What is explicitly deferred

- A shared (cross-process) rate limiter — documented as a gap in
  `lib/ai/rateLimiter.ts`'s own comment, not relevant at this app's single-worker scale.
- pgvector — evaluated and rejected for the current dataset size (tens–hundreds of
  `Fact` rows per single local candidate); see `lib/ai/embeddings.ts`'s doc comment
  for the explicit trigger condition to revisit this.
- A verified-receipt dispatch model for `Approval`/`Attempt` — still Phase 5/6, as
  it was before Phase 4; nothing here changes that.
