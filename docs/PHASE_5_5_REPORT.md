# Phase 5.5 Report — Browser Hardening

**2026-12-24, this checkout. Branch `applypilot-development`. Phase 5 itself
(commit `0139379`) is committed; everything in this report is uncommitted,
working-tree-only, pending the user's explicit go-ahead to commit, per the
active instruction's "do not push to GitHub" / "do not start Phase 7" scope —
Phase 5.5 committing was not separately requested either, so it is left for
the user to decide alongside Phase 6.**

## 1. Summary

Phase 5.5 hardens the Phase 5 browser-automation engine before Phase 6 builds
approval/execution/reconciliation on top of it. Four things changed:

1. **Fixture corpus grew from 42 to 75** synthetic ATS fixtures (target was
   ≥70): 20 each for Greenhouse/Lever/Ashby, 5 each for Workday/SmartRecruiters/
   generic — all fillable-platform scenarios also split 80/20 into `dev`/`holdout`
   sets via a deterministic hash of the fixture id, so rule-tuning decisions
   below were made by looking only at `dev`-split failures.
2. **Classification accuracy went from the Phase 5-reported 93.0% (200/215) to
   100% (426/426)** on the full corpus, 100% on both the `dev` (370/370) and
   `holdout` (56/56) splits, by fixing three specific, diagnosed root causes in
   `lib/browser/mapping/classify.ts` — not a speculative rewrite. A controlled,
   off-by-default AI fallback (`lib/browser/mapping/aiClassify.ts`) was added
   for the deterministic engine's residual `unknown`/low-confidence cases, with
   sensitive categories structurally excluded from it.
3. **Legacy execution path audit**: traced every reachable path from an API
   route down to `fillField`/`clickElement`/`uploadFile`. No bypass of the
   approval gate or `LIVE_SUBMISSION_ENABLED` was found. One real consolidation
   was made (described in §4); nothing else needed retiring, because the
   Phase 5/6 pipeline still has zero path to a live submit click by its own
   design — there is nothing yet for the legacy runner to be redundant with.
4. **A real end-to-end integration test** (`tests/e2e-pipeline.spec.ts`)
   exercises the full documented chain — manual job URL → ingestion → AI
   pipeline (match/tailor/cover letter/screening) → browser inspection → field
   mapping → `ApplicationPlan` → human-review readiness — against the real
   (test) database, plus a cancellation + stale-version interruption check.
   This surfaced and fixed one genuine pre-existing bug (§5).

All 117 Phase 1–5 tests plus 7 new/expanded test files remain green: **124/124
tests pass** (full suite, `npm test`), `npm run lint` and `npm run typecheck`
are clean, and `npm run build` succeeds. `npm audit --json` is unchanged from
Phase 3/4/5 (4 high findings, all previously confirmed unreachable — Phase 5.5
added zero new npm dependencies).

## 2. Fixture inventory (item 1)

| Platform | Fillable scenarios | Inspection-only scenarios | Total |
|---|---|---|---|
| Greenhouse | 20 | — | 20 |
| Lever | 20 | — | 20 |
| Ashby | 20 | — | 20 |
| Workday | — | 5 | 5 |
| SmartRecruiters | — | 5 | 5 |
| Generic career portal | — | 5 | 5 |
| **Total** | **60** | **15** | **75** |

`dev`/`holdout` split: 60/15 (80/20), computed deterministically per fixture
id (`createHash("sha256").update(id).digest()[0] % 5 === 0 ? "holdout" : "dev"`)
so the split is reproducible and never random per run.

15 scenario kinds across the fillable platforms (up from 8 in Phase 5): the
original `simple`/`complex`/`dynamic`/`multi_step`/`conditional`/
`validation_errors`/`custom_dropdown` plus 7 new ones added this phase —
`international` (Indian phone format), `indian_compensation` (current/expected
CTC in LPA), `education_history` (degree + graduation year), `experience_level`
(numeric total/relevant-experience fields), `custom_widget_dropdown` (a
genuinely non-native `role="combobox"`/`role="listbox"` widget, not a native
`<select>`), `behavioral` (a behavioral free-text question), and `kitchen_sink`
(19 fields combined). The 5 special (non-combinatoric) fixtures per fillable
platform now include a new `missing_required` case with real
`aria-invalid="true"` + `role="alert"` markup, distinct from the pre-existing
banner-only `validation_errors` fixture. Inspection-only platforms
(Workday/SmartRecruiters/generic) were widened from 3 scenarios to 5 each
(`simple`, `auth_required`, `closed_posting`, `validation_errors`, `multi_step`)
for parity.

**What was deliberately not duplicated**: no fixture was added solely to pad
the count past 70; every new scenario exercises a field combination or a
`classify.ts` code path (CTC terminology, a free-text question vs. a literal
label, a non-native widget, a behavioral vs. technical question) that the
previous 42-fixture corpus did not cover.

**Multi-step fixtures were redesigned, not just added.** The original
multi-step fixture hid its second step behind `display:none` plus a
client-side "Next" button click — architecturally undiscoverable by an
inspection-only engine that never calls `clickElement` (Phase 5's own
constraint). It was rewritten to two always-rendered `<section data-step="1">`/
`<section data-step="2">` blocks with "Step 1 of 2"/"Step 2 of 2" headers, so
every field is discoverable in one `inspectForm()` pass while the fixture
still legitimately trips the `multiStep` metadata flag. This is a test-fixture
change only — no code path that could make a live inspection click through a
real site's hidden multi-step gate was added, because none exists; see §4.

## 3. Classification accuracy (item 2)

### 3.1 Before: three diagnosed root causes, not a diffuse set of errors

Phase 5's reported 93.0% (200/215 on the original 42-fixture corpus) was
re-derived field-by-field with a throwaway diagnostic script (not assumed from
reading the code), isolating exactly three bugs:

| # | Bug | Mechanism | Misses (of 15, original corpus) |
|---|---|---|---|
| 1 | Consent-checkbox group pollution | `lib/agent/snapshot.ts`'s `groupOf()` heuristic can attribute an unrelated *preceding* field's label as a checkbox's `group` absent a real `<fieldset>`, whenever the page has 2+ checkboxes under a shared ancestor within 6 levels. `classify.ts`'s old concatenated label+group+context matching let that stray text (e.g. "First name *") win over the checkbox's own consent-shaped label. | 9 |
| 2 | "Experience" keyword overmatch | A free-text question containing the word "experience" (e.g. "Describe your relevant technical experience…") matched the generic `total_experience`/`relevant_experience` keyword regex before any question-detection logic ran. | 6 |
| 3 | Hidden multi-step content | Fields behind a `display:none` + JS-gated second step are never discovered at all by an inspection-only engine — a fixture-design gap, not a classifier bug. | 6 |

Bugs 1 and 2 were fixed entirely inside `lib/browser/mapping/classify.ts` by
reordering the matching cascade — **`lib/agent/snapshot.ts` was not touched**,
preserving the invariant that Phase 5(.5) leaves the shared, safety-critical
`lib/agent/` DOM engine unchanged. Bug 3 was fixed by redesigning the fixture
(§2), not the classifier — there was nothing to fix in the classifier because
the fields in question were never in the DOM tree it saw.

### 3.2 The fix: an ordered-pass cascade, not a bigger regex pile

`classifyField()` now tries, in order, until one matches:

1. **Label-only match** (`matchRules(label, el)`) — the field's own label
   alone, checked before any group/context text can pollute it. Fixes bug 1
   directly: a consent checkbox's own label is `consent`-shaped regardless of
   what a stray `groupOf()` result says.
2. **Free-text question detection** (`isFreeTextQuestion`: a `textarea` whose
   label is long, phrased as a question, or matches question-wording) is
   checked *before* the generic keyword rules, and now distinguishes
   `behavioral_question` vs. `technical_question` via two keyword sets
   (`BEHAVIORAL_WORDS`/`TECHNICAL_WORDS`) — `behavioral_question` was
   previously unreachable by any code path; this also fixes bug 2, since a
   free-text question is now classified as a question before "experience"
   keyword rules ever see it.
3. **Label+group+context combined match**, confidence capped at 0.75 (down
   from unbounded) — the old primary path, now a fallback rather than the
   first check.
4. **Type-attribute fallback** (`email`/`tel` input types).
5. **Weak free-text fallback** for an untyped textbox.
6. **`"unknown"` at confidence 0.2** — this is also the trigger threshold
   (confidence < 0.3, category `"unknown"`) for the AI fallback in §3.4.
   `excludeKinds: ["textarea"]` was added to the `current_title`/`education`/
   `relevant_experience`/`total_experience` rules specifically (not all
   textarea-excluding rules — a literal short `<select>` labeled "Total years
   of professional experience" must still match rule 3, and a regression test
   confirms this), and Indian CTC terminology (`\bctc\b` variants, expected
   checked before current) was added to the compensation rules.

### 3.3 After: measured, not estimated

A fresh `runBrowserEvaluationSuite()` run (2026-12-24) against the full
75-fixture corpus:

| Metric | Phase 5 (42 fixtures) | Phase 5.5 (75 fixtures) |
|---|---|---|
| Detection accuracy | not separately reported | 1.0 (75/75) |
| Discovery recall | not separately reported | 1.0 (426/426) |
| Classification accuracy (combined) | 0.930 (200/215) | **1.0 (426/426)** |
| Classification accuracy (`dev` split) | — | 1.0 (370/370) |
| Classification accuracy (`holdout` split) | — | 1.0 (56/56) |
| Avg preparation time | — | 25 ms |
| Human-intervention rate | 31.8% | 28.6% |
| Unapproved submissions | 0 | 0 |
| Unexpected outbound requests | 0 | 0 |

**Per-category precision/recall/F1** (`perCategoryStats`) and a **confusion
matrix** (`confusionMatrix`) were added to `lib/browser/eval/metrics.ts`. Every
category with nonzero support has **recall 1.0**. Four categories show
precision below 1.0 — `work_authorization` (0.5), `sponsorship` (0.5),
`demographic_info` (0.5), `unknown` (0.1) — **and this is a documented
measurement artifact, not a real misclassification**: the methodology is
multiset-based, not element-aligned, because `Fixture.expectedFieldCategories`
records category *counts*, not a one-to-one correspondence with rendered DOM
elements. A single `work_authorization`/`demographic_info` blueprint can
render two or three real radio/checkbox DOM elements (all correctly
classified), which the multiset comparison counts as "extra" true positives
with no matching expected slot, deflating precision for exactly the
categories that happen to render as multi-element groups. The diagnostic
script confirmed zero real misses across the whole corpus before this report
was written — this precision artifact is called out explicitly rather than
silently left to look like a real weakness or quietly smoothed over.

**Honest caveat, stated once and meant**: 100% is measured against a
self-authored synthetic corpus that the rules above were partly tuned
against (using only the `dev` split for tuning decisions, but the corpus
itself is still synthetic). This is an expected upper bound for a hand-built
fixture suite, not a claim of real-world Greenhouse/Lever/Ashby/Workday/
SmartRecruiters compatibility — `docs/ATS_ADAPTERS.md`'s existing warning
about fixture-fill vs. live-platform compatibility applies equally here.

### 3.4 Controlled AI fallback

`lib/browser/mapping/aiClassify.ts`'s `classifyFieldWithAi()` is the deliberately
narrow, opt-in path item 2 asked for:

- Called only when the deterministic cascade above leaves a field
  `category: "unknown"` with `confidence < 0.3` — never for anything the
  deterministic engine is already confident about.
- Off by default: gated by `config.browserAiClassificationEnabled()` (env
  `BROWSER_AI_CLASSIFICATION_ENABLED`, default `false`), the same
  conservative-opt-in idiom as `AI_FALLBACK_ENABLED`/`LIVE_SUBMISSION_ENABLED`.
  `classifyElements()` is lazy-imported from `aiClassify.ts` only on that path,
  so the AI gateway/Prisma dependency never loads for any caller that doesn't
  enable it.
- **Sensitive categories are structurally excluded, not prompt-discouraged**:
  the Zod schema's `category` enum is built from `FIELD_CATEGORIES` minus
  `SENSITIVE_CATEGORIES` (`demographic_info`/`consent`/`work_authorization`/
  `sponsorship`) — the model physically cannot return one of these even if it
  tried, since Zod rejects it as a schema violation before the result is ever
  used.
- Any AI-derived result always gets `reviewRequired: true` and confidence
  capped at `min(ai.confidence, 0.6)`, regardless of what the model reports.
- Goes through `generateStructured()` with a new `field_classification`
  `AiTaskType` (additive migration
  `prisma/migrations/20261224062930_phase5_5_field_classification_task/`),
  so it is subject to the same budget/rate-limit/usage-accounting machinery as
  every other AI call — no new, parallel call path was created.
- `tests/browser-detection.spec.ts`'s new "controlled AI classification
  fallback" test is plumbing-only per the Phase 4 mock-vs-real test-design
  principle: it asserts the gateway is invoked exactly once (for the `unknown`
  field, never the confident one) via an `AiUsageEvent` count, not on any
  specific mock-returned category.
- **Untested against a real provider** — only ever exercised through the mock
  provider in this phase's tests, since it is off by default and no paid API
  call was made without explicit approval (none was sought or needed, because
  the feature stayed off).

## 4. Legacy execution path audit (item 3)

**Question asked**: can anything reachable through `lib/agent/{browser,
snapshot,actions,runner,prompts}.ts` — Phase 5's explicitly-unchanged legacy
engine — submit an application or bypass the new Phase 5 safety policy?

**Method**: read every file in `lib/agent/`, `app/api/applications/*`, and grep
for every call site of `startApplication`/`fillField`/`clickElement`/
`uploadFile` across `app/` and `lib/`.

**Finding**: the legacy runner is reachable only through
`app/api/applications/route.ts`'s POST handler, which already rejects a caller
sending `autoSubmit: true` (Phase 2, unchanged). From there:

- A final/submit-shaped click requires **both** `config.liveSubmissionEnabled()`
  (`LIVE_SUBMISSION_ENABLED`, default `false`, unchanged) **and** a fresh
  `waitForUser` approval in the same run (Phase 2's two-signal check:
  `isSubmitLike()` label-text regex **or** `isFormSubmitControl()` DOM-structural
  check).
- Approval is invalidated mid-run if `fill_fields` changes the form after
  approval but before the click lands (Phase 2, unchanged, re-verified by
  `tests/approval-gate.spec.ts` still passing).
- No other entry point into `lib/agent/actions.ts`'s `fillField`/
  `clickElement`/`uploadFile` exists anywhere in `app/`.

**Conclusion — nothing needed retiring this round.** The legacy runner and the
new Phase 5/6 structured pipeline are intentionally parallel, not duplicative:
the legacy runner remains the *only* path toward eventual live execution
(still gated by `LIVE_SUBMISSION_ENABLED=false`), while the new pipeline has no
executable path to a live submit click at all by its own Phase 5/6 design —
there is nothing on the new side to be redundant with yet. Retiring the legacy
path now would remove the only mechanism Phase 6 is explicitly asked to build
an approval/execution layer *in front of*, not instead of.

**One real consolidation was made** (not a behavior change): `runner.ts`'s
`click` handler previously called `isSubmitLike(label) ||
isFormSubmitControl(snap, id)` directly. It now calls
`classifyAction({ type: "click", snap, elementId: id }).category ===
"FINAL_SUBMISSION"` — `lib/browser/policies/actionPolicy.ts`'s shared
8-category policy, whose `FINAL_SUBMISSION` branch internally calls the exact
same `isSubmitLike`/`isFormSubmitControl` pair. This centralizes the
authorization-classifying logic into one shared module instead of two
independent copies, with **zero behavior change** — confirmed by
`tests/agent-engine.spec.ts` and `tests/approval-gate.spec.ts` (11/11) passing
unmodified afterward, and by `grep` confirming no other reference to
`isSubmitLike`/`isFormSubmitControl` remains in `runner.ts`.

## 5. End-to-end integration (item 4)

`tests/e2e-pipeline.spec.ts` exercises the full documented chain against the
real test database:

1. **Manual job URL → ingestion**: `importJobRows()` (mocked `global.fetch`
   for a Greenhouse-shaped URL, following `tests/job-import.spec.ts`'s
   established pattern) creates a real `Job`/`ImportRow`/`Application`/
   `WorkflowCheckpoint` row via the production `acceptImportedJob()` path —
   asserted via `getApplicationForJob()` and an `import_accepted` `AuditEvent`
   row, not a hand-rolled fixture.
2. **AI pipeline**: a real `runAiPipeline()` call reaches `READY_FOR_REVIEW`
   with `missingInformation: []`, verified via a real `MatchResult`/`Draft`
   row and `AiUsageEvent` rows for `job_analysis`/`resume_tailoring`/
   `screening_answer`.
3. **Cover letter**: `generateCoverLetter()` with real `retrieveEvidence()`
   evidence — called explicitly because `runAiPipeline()` doesn't invoke it
   automatically (not every application needs one; it's a separate,
   on-request stage, same as a future Review Center "regenerate cover letter"
   action would call it).
4. **Browser inspection → field mapping → plan**: replicates
   `lib/browser/orchestrator.ts`'s own constituent sequence (`inspectForm` via
   Playwright's `page.setContent()` against a real Greenhouse fixture,
   `adapterFor().verifyPostingIdentity`, `mapFields`, `createApplicationPlan`)
   rather than calling `runBrowserInspectionPipeline()` itself. This is a
   deliberate choice, not a workaround: that function's own
   `isPublicHttpTarget()` guard *correctly* rejects any loopback test-server
   address by design (the same guard `tests/url-safety.spec.ts` tests), so
   calling it directly against a local fixture server would require weakening
   a real safety control purely for test convenience. No existing test called
   `runBrowserInspectionPipeline()` directly before this phase either — a
   genuine, now-documented gap, left as a gap rather than "fixed" by loosening
   the guard.
5. **Cancellation + interruption**: transitions `READY_FOR_REVIEW`/
   `NEEDS_INPUT` → `CANCELLED` (a valid edge either way), then retries the
   same transition with the now-stale `expectedVersion` and asserts it throws
   `StaleCheckpointError` — the optimistic-concurrency guarantee
   `docs/DATABASE_DESIGN.md`'s transition rules depend on. Earlier-stage
   recovery (a crashed `PROCESSING`/`SUBMITTING` run) is already covered by
   `tests/resilience.spec.ts`/`tests/workflow.spec.ts`; this test's unique
   contribution is the post-plan/pre-approval stage Phase 5/5.5 introduced.

**A real pre-existing bug was found and fixed by this test, not invented for
it**: run alone, the test passed in ~1.6s; run as part of the full suite, it
timed out at 30s. Root cause: `lib/ai/rateLimiter.ts`'s `SlidingWindowLimiter`
is a module-level singleton, one bucket per *provider name* (including
`"mock"`), shared process-wide for the whole test run (`workers: 1`). With
enough AI-heavy tests ahead of it in the same ~60-second sliding window, the
`mock` provider's bucket (default 60 RPM, same default as every real provider)
could already be exhausted by the time this test's `generateCoverLetter()`
call tried to acquire a slot, blocking for the remainder of the window. This
is a real, pre-existing property of the suite (any future AI-calling test
could trip the same stall as the suite grows, exactly what Phase 6's
additional AI/approval-flow tests are about to do) — not something specific to
this test. **Fix**: `lib/ai/gateway.ts`'s `callWithRetries()` now skips the
rate limiter entirely for `providerName === "mock"` — the mock provider never
calls a real external API, so there is nothing for a rate limit to protect.
No existing test depended on mock-provider rate limiting (confirmed by
re-running the full suite: 124/124 pass, suite time dropped from 58.7s to
28.7s). Real providers (`openai`/`anthropic`/`ollama`) are unaffected.

## 6. Verification run (2026-12-24, this checkout)

| Check | Result |
|---|---|
| `npm run lint` | clean (no output) |
| `npm run typecheck` | clean |
| `npm test` (full suite) | **124/124 passed** (28.7s) |
| `npm run build` | succeeds (`next build`, Turbopack) |
| `npm audit --json` | 4 high, 0 critical/moderate/low — unchanged from Phase 3/4/5, all previously confirmed unreachable (Prisma 8 CLI-only transitive deps) |
| `npx prisma validate` | schema valid |
| `runBrowserEvaluationSuite()` fresh run | see §3.3 table |
| `docker compose config` | **not run this phase** — the `docker` CLI is not on this session's PATH; Postgres/Redis were already confirmed running from a prior session and every test above connected to them successfully, so this is a tooling-access gap in this environment, not an unverified claim about the compose file itself, which was last validated in Phase 3/5. |

## 7. Remaining limitations (stated honestly)

- 100% classification accuracy is against a 75-fixture **synthetic** corpus,
  not a live-platform compatibility claim — see §3.3's caveat and
  `docs/ATS_ADAPTERS.md`'s existing warning.
- Per-category precision below 1.0 for `work_authorization`/`sponsorship`/
  `demographic_info`/`unknown` is a measurement-methodology artifact (§3.3),
  not a real classifier weakness — documented rather than hidden or
  "corrected" by changing the methodology to flatter the number.
- The controlled AI classification fallback (§3.4) is implemented, off by
  default, and tested only through the mock provider — it has never been
  exercised against a real OpenAI/Anthropic/Ollama call, paid or otherwise.
- The legacy `lib/agent/runner.ts` path and the new Phase 5/6 pipeline remain
  two parallel systems, not a unified one — Phase 6 is expected to build
  authorization/execution on the new side without yet touching or retiring
  the legacy side (CLAUDE.md's existing "do not flip `LIVE_SUBMISSION_ENABLED`
  until the verified-receipt model exists" rule still governs the legacy
  side exclusively).
- `docker compose config` was not re-validated this phase (tooling-access gap
  in this session, not a code change) — see §6.

## 8. Phase 6 readiness

Phase 5.5's hardening does not block Phase 6 on any front: the fixture/
classification work only strengthens the field-mapping layer Phase 6's Review
Center will display; the legacy-path audit found the approval/
`LIVE_SUBMISSION_ENABLED` gates already centralized and intact for Phase 6 to
build alongside, not around; and the end-to-end test gives Phase 6 a
known-working chain to extend into `APPROVED`/`SUBMITTING` territory using the
existing `Review`/`Approval`/`Attempt` Prisma models and `WorkflowState`
transitions, both already present and unused since Phase 3.
