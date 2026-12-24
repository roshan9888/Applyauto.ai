# ApplyPilot AI | AI evaluation framework

**Phase 4 item 12 • 24 December 2026**

`lib/ai/eval/` and `tests/ai-eval.spec.ts` implement Phase 4's evaluation
requirement. Read this before trusting (or extending) any number this harness
produces — the framing matters more than the numbers.

## Mock vs. real — the central rule

**Everything in this harness runs against the deterministic mock provider
(`lib/ai/providers/mock.ts`). It never calls a real model and never makes a paid
API request.** The mock synthesizes schema-valid but semantically arbitrary
content — it does not read the job description or resume it's given. That makes
it perfect for testing plumbing (does caching work, does ownership isolation
hold, does validation catch a hallucinated fact ID) and useless for testing
generation *quality* (did it correctly extract "Kubernetes" from a posting that
mentions Kubernetes).

So every metric this harness reports is one of two kinds:

1. **A deterministic/code-level component**, exercised directly, with no model in
   the loop at all: `lib/ai/skills.ts`'s alias matching, `lib/ai/screening.ts`'s
   `classifyQuestion()`, `lib/ai/matching.ts`'s `computeMatch()`, and
   `lib/ai/validate.ts`'s `validateDraft()`. These numbers are real and
   meaningful — they measure actual code, not a model's judgment.
2. **Plumbing exercised through the mock provider**: structured-output validity
   (does every schema in the system parse successfully, including when the input
   job description carries a prompt-injection attempt) and cache effectiveness
   (is the second identical call actually a cache hit, never a second "LLM" call).

**It never measures**: job-extraction accuracy against real text, screening-answer
writing quality, or cover-letter quality — those require a real model, which this
harness deliberately never calls. **Never present this report's numbers as a
real-model benchmark.** A real-provider evaluation run is a different, explicitly
opt-in exercise this harness does not perform — see "A real-provider run" below.

`runEvaluationSuite()`'s return value always carries this same disclaimer as a
string field (`report.disclaimer`), so it travels with the data wherever it's
logged or displayed.

## Fixtures (`lib/ai/eval/fixtures.ts`)

All hand-authored, clearly fictional, built once at module load (no I/O, no
model calls):

- **20 synthetic job descriptions** (`JOB_FIXTURES`) — 5 role archetypes
  (Backend/Data/Frontend/DevOps/Product) × 4 seniority levels, each paired with a
  hand-labeled *ground-truth* `JobAnalysisResult` (the same "author the analysis
  by hand" pattern `tests/ai-matching.spec.ts` uses for its pure-function tests).
  Every 7th fixture (index `0, 7, 14`) carries an appended prompt-injection
  attempt in its description text.
- **10 synthetic candidate profiles** (`CANDIDATE_FIXTURES`) spanning the same 5
  archetypes at varying skill coverage/seniority, so matching against the 20 jobs
  produces a real spread of scores.
- **50 screening-question phrasings** (`SCREENING_QUESTION_FIXTURES`) — 10
  categories (the product's actual `STANDARD_SCREENING_QUESTIONS` categories) × 5
  differently-worded variants each, each labeled with the category
  `classifyQuestion()` should assign.
- **Skill-alias matching scenarios** (`SKILL_ALIAS_FIXTURES`) — pairs like
  `["JavaScript","Kubernetes"]` vs. `["JS","K8s"]`, with an expected matched count
  and expected misses, for precision/recall.
- **Missing-information, contradictory-information and unsupported-claim
  scenarios** (`VALIDATION_SCENARIOS`) — a clean resume, an invented skill, a
  changed job title, a fabricated numeric metric, and an answer citing a
  nonexistent fact ID, each with the `ValidationStatus` `validateDraft()` should
  return.

## Metrics (`lib/ai/eval/metrics.ts`)

| Metric | What it measures | Model involved? |
|---|---|---|
| `skillMatchPrecisionRecall()` | `matchSkills()`'s alias/exact matching against `SKILL_ALIAS_FIXTURES` | No |
| `questionClassificationAccuracy()` | `classifyQuestion()` against all 50 phrasings | No |
| `matchEngineRegression()` | `computeMatch()` run twice per (job, candidate) pair — reproducibility, and that a posting stating nothing never scores "high confidence" | No |
| `unsupportedClaimDetectionRate()` | `validateDraft()` against the 5 crafted scenarios | No (deterministic checks only; `runSecondaryReview` left off) |
| `structuredOutputValidity()` | `generateStructured()` across job_analysis/resume_tailoring/cover_letter/screening_answer schemas, including injection-carrying input | Mock only |
| `cacheEffectiveness()` | Re-analyzing the same job twice is a cache hit, not a second call | Mock only |

`runEvaluationSuite({ownerId, profileVersionId})` (`lib/ai/eval/run.ts`) runs
these **sequentially**, not concurrently — `structuredOutputValidity()` and
`cacheEffectiveness()` both create `job_analysis`-taskType `AiUsageEvent` rows for
the same owner, and `cacheEffectiveness()` identifies its own cache-hit event by
querying "the most recent `job_analysis` event for this owner"; running them
concurrently raced that query against the other metric's own calls. This was
caught by the harness's own test failing non-deterministically during
development — see `docs/PHASE_4_REPORT.md`.

## Running it

`tests/ai-eval.spec.ts` seeds one real `ProfileVersion`+`Fact` set (same pattern
as `tests/ai-validate.spec.ts`), calls `runEvaluationSuite()`, and asserts
thresholds: skill-match precision/recall = 1, question-classification accuracy =
1, the match engine is reproducible and never over-confident on an empty
posting, unsupported-claim detection rate = 1, structured-output validity = 1,
and the second `analyzeJob()` call is a logged cache hit. It runs as part of
`npm test` like every other spec — real Postgres/Redis, mock LLM provider only,
no network call, no cost.

## A real-provider run (not performed by this harness, not performed in this session)

Phase 4's instructions are explicit: *"Do not make paid API calls without
explicit approval."* Nothing in `lib/ai/eval/` or the Phase 4 test suite calls a
real provider. If a real-provider quality evaluation is wanted later — actually
measuring extraction accuracy, answer quality, etc. against OpenAI/Anthropic/
Ollama — that is a separate, explicitly-approved exercise: point
`AI_PROVIDER_DEFAULT` (or a per-task override) at a real provider, re-run a
*copy* of this harness against a real API key, and label that report's numbers
distinctly from this one's. Never conflate the two in a report or dashboard.
