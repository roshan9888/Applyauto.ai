# Phase 5 Report — Intelligent Browser Automation Engine

**2026-12-24, this checkout. Branch `applypilot-development`. Nothing in this phase
has been committed or pushed — per the Phase 5 instruction's own "do not commit or
push without permission," that remains a separate, explicit decision for the user.**

## 1. Summary

Phase 5 adds a new `lib/browser/` module: isolated per-application browser sessions,
ATS platform detection (Greenhouse/Lever/Ashby/Workday/SmartRecruiters/generic),
a typed form-inspection layer on top of the existing DOM engine, a ~30-category field
classifier, an intelligent answer-mapping engine that generalizes Phase 4's screening
cascade to arbitrary discovered fields, a centralized 8-way browser action policy, an
immutable/versioned `ApplicationPlan`, a sanitized telemetry layer, worker/queue
integration, a minimal dashboard panel, and a synthetic ATS fixture + evaluation
framework. 92 pre-existing tests and all Phase 1–4 safety controls remain unchanged
and passing; 25 new tests were added (117/117 total).

**The single most important architectural decision**: the new pipeline
(`runBrowserInspectionPipeline`) is **inspection-only against real postings**. It
opens a real job's apply page, detects its platform, discovers and classifies its
fields, and proposes answers for a human preview — it never fills a field, clicks a
button, or uploads a file against a live site, for any platform. Fixture-mode filling
(item 8) is a separate, clearly-scoped capability that only ever runs against
`lib/browser/eval/fixtures.ts`'s local synthetic HTML, exercised by the evaluation
suite and tests, never by the live pipeline. This single property is what makes "no
live application submission," "no real candidate data in external forms," and "live
third-party forms must remain inspection-only during Phase 5" true by construction
rather than by hoping every call site remembers the rule — see
`docs/BROWSER_SAFETY.md` for the independently-verifiable grep checks.

## 2. Changed files

**New — `lib/browser/`** (23 files): `types.ts`; `detection/index.ts`;
`inspection/formSnapshot.ts`; `mapping/{classify,answers}.ts`;
`policies/actionPolicy.ts`; `validation/requiredFields.ts`;
`adapters/{base,greenhouse,lever,ashby,workday,smartrecruiters,generic,index}.ts`;
`sessions/manager.ts`; `plan.ts`; `telemetry.ts`; `orchestrator.ts`;
`eval/{fixtures,fixtureFill,metrics,run}.ts`.

**New — routes/UI**: `app/api/jobs/[id]/inspect/route.ts`,
`app/app/_components/BrowserInspectionPanel.tsx`.

**New — tests** (7 files, 25 tests): `tests/browser-{detection,inspection,sessions,
mapping,plan,eval,fixture-fill}.spec.ts`.

**New — docs** (6 files): `docs/BROWSER_AUTOMATION_AUDIT.md`,
`docs/BROWSER_ARCHITECTURE.md`, `docs/ATS_ADAPTERS.md`, `docs/FORM_MAPPING.md`,
`docs/BROWSER_SAFETY.md`, `docs/BROWSER_EVALUATION.md`, plus this report.

**New — database**: `prisma/migrations/20261224054614_phase5_browser_automation_engine/`
(additive: `ApplicationPlan`, `BrowserTelemetryEvent` models, `AtsPlatform`/
`BrowserEventKind` enums, `browser_automation` added to `QueueName` — no existing
table/enum value altered or removed).

**Edited**: `prisma/schema.prisma` (the above additions + back-relations on
`User`/`Application`/`Draft`); `lib/config.ts` (`browserSessionTimeoutMs`/
`browserMaxConcurrentSessions`); `lib/queue/queues.ts` (`browser_automation` added to
`QUEUE_NAMES`); `lib/queue/handlers.ts` (`handleBrowserAutomation`); `lib/queue/worker.ts`
(wired into `HANDLERS`); `app/app/_components/JobPanel.tsx` (one import + one
`<BrowserInspectionPanel>` insertion); `.env.example` (two new optional vars).

**Unchanged** (verified, not just assumed): `lib/agent/{browser,snapshot,actions,
runner,prompts}.ts`, `lib/url-safety.ts`, `lib/request-guard.ts`,
`lib/workflow/engine.ts`'s `TRANSITIONS` table, `lib/ai/orchestrator.ts`, every
Phase 1–4 Prisma model and enum value.

## 3. Milestones (5A–5F)

| Milestone | Status |
|---|---|
| 5A — audit existing browser implementation | Done — `docs/BROWSER_AUTOMATION_AUDIT.md` |
| 5B — ATS detection and DOM inspection | Done — `lib/browser/detection/`, `lib/browser/inspection/` |
| 5C — field classification and AI answer mapping | Done — `lib/browser/mapping/` |
| 5D — application planning and fixture-based filling | Done — `lib/browser/plan.ts`, `lib/browser/eval/fixtureFill.ts` |
| 5E — safety, workers and recovery | Done — `lib/browser/policies/`, `lib/browser/sessions/`, queue/worker wiring |
| 5F — frontend integration and evaluation | Done, partially (see §7) — `BrowserInspectionPanel.tsx`, `lib/browser/eval/` |

## 4. Problems found and fixed during this phase

- **TypeScript narrowing on a globalThis-cached module-state object** —
  `lib/browser/sessions/manager.ts`'s `ManagerState` has one required field
  (`sessions`) and one optional (`browser`); the `??=` initialization idiom
  `lib/agent/browser.ts` uses (all-optional fields) didn't type-check as-is. Fixed
  with an explicit `as ManagerState` cast on the initializer, verified by
  `npm run typecheck`.
- **Implicit-`any` route-handler parameters** in the same file — Playwright's
  `context.route()` overload resolution didn't infer parameter types in this call
  shape the way it does in `lib/agent/browser.ts`'s equivalent code; fixed with
  explicit `(url: URL)`/`(route: Route)` annotations.
- **A real outbound network risk in the CAPTCHA evaluation fixture**: the fixture's
  `<iframe src="https://www.google.com/recaptcha/api2/bframe?...">` would have made a
  genuine external request during `npm test` if loaded directly. Fixed by having
  `lib/browser/eval/run.ts`'s evaluation harness route-intercept and **locally
  fulfill** every request (rather than abort it) — this keeps `frame.url()` resolving
  to the intended CAPTCHA URL (so `lib/agent/snapshot.ts`'s existing CAPTCHA detection
  is genuinely exercised) while guaranteeing zero real network traffic, verified by
  the structural `unexpectedOutboundRequests: 0` in every evaluation run.
- **A test assertion checked the wrong signal**: `tests/browser-fixture-fill.spec.ts`
  originally asserted a specific skip-reason substring for the consent field, but
  `fillPlanAgainstFixture`'s original check order put the generic
  `missing_information` branch before the consent-specific one, producing a different
  (still-correct) message. Fixed by reordering the category-specific checks first in
  `lib/browser/eval/fixtureFill.ts` — this is also a genuine defense-in-depth
  improvement (consent is now refused by category, independent of how the upstream
  mapper resolved its `source`), not just a test fix.
- **The Docker worker image was stale**: `docker compose restart worker` initially
  kept reporting the pre-Phase-5 queue list, because `docker-compose.yml`'s `worker`
  service builds a baked image (`Dockerfile.worker`), not a live bind-mount — a
  restart alone doesn't pick up new source. Fixed by rebuilding
  (`docker compose build worker`) before restarting; confirmed the rebuilt worker logs
  `browser_automation` in its queue list and survives a graceful `SIGTERM` restart
  cleanly.

## 5. Constraint verification

| Constraint | Status |
|---|---|
| Only manually provided job URLs | Unaffected — `lib/browser/` never discovers or searches; `runBrowserInspectionPipeline` only ever reads `Job.applyUrl`, already set by the existing manual-import path. |
| No job discovery | Unaffected — nothing new in `lib/browser/` creates a `Job` row. |
| No automatic submission / no live application submission | Held — `runBrowserInspectionPipeline` never calls `fillField`/`clickElement`/`uploadFile` (verified by grep, see `docs/BROWSER_SAFETY.md`). |
| No real candidate data in external forms | Held — nothing is ever typed into a live form; the plan is a read-only proposal. |
| No CAPTCHA bypass or anti-bot evasion | Held — `grep -rn "stealth\|fingerprint\|anti.bot" lib/browser/` matches only the declarative doc comment, no implementation. |
| No fabricated candidate information | Held — `lib/browser/mapping/answers.ts`'s cascade only ever returns a candidate-backed value or `missing_information`; free-text generation reuses Phase 4's existing evidence-grounded/cited-fact-filtered path unchanged. |
| No unauthorized paid API calls | Held — tests run with `AI_PROVIDER_DEFAULT=mock` (`tests/global-setup.ts`, unchanged); the new answer-mapping free-text path reuses the existing `generateStructured()`-gated call site, adding no new one. |
| `LIVE_SUBMISSION_ENABLED` stays `false` | Untouched — not read anywhere in `lib/browser/`; `.env.local`'s value unchanged. |
| Preserve MIT attribution | Untouched — no license/attribution files touched. |
| No destructive database changes | Held — the Phase 5 migration is purely additive (two new models, two new enums, one new enum value); `npx prisma migrate dev` applied cleanly against the running dev database with zero data loss. |
| Do not commit or push without permission | Held — `git status` at the time of writing this report shows only working-tree changes, no commits made this phase. |
| Do not start Phase 6 | Held — no verified-receipt/dispatch work, no `Review`/`Approval`/`Attempt` wiring, nothing beyond `READY_FOR_REVIEW`/`NEEDS_INPUT`. |

## 6. Verification results (2026-12-24, this checkout)

- `npm run lint` — clean, zero warnings/errors.
- `npm run typecheck` — clean.
- `npm test` — **117/117 passed** (92 pre-existing + 25 new), including against a
  real disposable Postgres/Redis (not mocked), real Playwright Chromium.
- `npm run build` — succeeds, including a second build with `.env.local` moved aside
  (no `DATABASE_URL`/`REDIS_URL`/API keys present), confirming the lazy
  `Proxy`-cached `prisma`/`redisConnection` pattern still holds for every new module
  that touches them.
- `npm audit --json` — unchanged from the Phase 3/4 baseline: 4 high-severity
  findings, all still confirmed reachable only through the `prisma` devDependency's
  own transitive tree, never `app/`/`lib/` — Phase 5 added **zero new npm
  dependencies**.
- `npx prisma validate` / `npx prisma migrate dev` — schema valid, migration applied
  cleanly.
- `docker compose config` — valid.
- Worker restart/recovery — rebuilt the `worker` Docker image, restarted it, confirmed
  it reports `browser_automation` in its active queue list and shuts down/restarts
  gracefully (`SIGTERM` → "finishing active jobs" → "shut down cleanly" → clean
  restart), exactly matching the existing Phase 3 graceful-shutdown contract.
- Browser fixture evaluation — `docs/BROWSER_EVALUATION.md`: 100% ATS detection
  accuracy, 97.2% field discovery recall, 93.0% field classification accuracy (2
  points short of the suggested 95% target — reported honestly, not adjusted), 0
  unapproved submissions, 0 unexpected outbound requests, across 42 synthetic fixtures
  (short of the suggested 70 — also reported honestly, see §7).

## 7. What was not done (explicitly out of scope or deferred)

- **Fixture count**: 42 of the suggested 70 (12 each for Greenhouse/Lever/Ashby
  against a suggested ≥20; 3 each for Workday/generic against a suggested ≥5). The
  generator (`lib/browser/eval/fixtures.ts`) is built so extending this is mechanical
  — adding entries to its `COMBINATIONS` array or more special-case presets — but
  doing so with the same individually-verified care this pass used was judged out of
  this session's time budget. Named Phase 6-readiness work.
- **Field-classification accuracy is 93.0%, short of the suggested 95% target** — see
  `docs/BROWSER_EVALUATION.md`'s root-cause breakdown. Not adjusted to hit the number.
- **No AI-assisted classification fallback for low-confidence/`unknown` fields**
  (item 5's "use AI classification only for unresolved fields"). The deterministic
  classifier alone is shipped; unresolved fields flow into `missing_information`
  instead, which is always safe but more conservative than the spec's full ask.
  Adding this means a new, explicit cost/latency/prompt-design decision for a
  `generateStructured()` call site — deferred rather than added hastily under this
  session's scope.
- **`BaseAdapter.verifyPostingIdentity`'s default check is a simple body-text
  containment heuristic**, not platform-specific identity verification. No adapter
  currently overrides it with something stronger. Documented as a known limitation
  in `docs/ATS_ADAPTERS.md` and `docs/BROWSER_SAFETY.md`, not hidden.
- **No live-site manual click-through of `BrowserInspectionPanel.tsx`** in a running
  browser against a real job posting. The component was typechecked, linted and
  included in a successful production build, but exercising it end-to-end would
  require importing a real job, running the AI pipeline, and pointing the inspection
  pipeline at a real employer's apply page — which intersects with the standing rule
  against pointing any part of this system at a real employer site during
  development. Automated coverage (117 tests, including the full inspect→map→plan
  pipeline against fixtures) substitutes for this but is not the same as a manual
  click-through.
- **No BullMQ-queued trigger for the live "Inspect application" button** — it calls
  `runBrowserInspectionPipeline` directly and synchronously
  (`app/api/jobs/[id]/inspect/route.ts`), matching the exact pattern Phase 4's
  match/tailor/screening routes already use. The `browser_automation` queue +
  `handleBrowserAutomation` handler exist as tested, standalone infrastructure (same
  status as Phase 4's `ai_pipeline` queue, which is likewise wired into the worker but
  not yet triggered by any live route) for a later phase to route through if/when
  background processing of this step becomes necessary.
- **Phase 6 (verified-receipt dispatch, `Review`/`Approval`/`Attempt` wiring into
  `lib/agent/runner.ts`, live submission) was not started**, per the explicit
  instruction.

## 8. Recommendation

The core safety property — inspection-only against real postings, fixture-only
filling — is sound and independently verifiable by grep, not just by reading this
report's prose. Before Phase 6 (verified-receipt dispatch) begins, two Phase 5
follow-ups are worth prioritizing over fixture-count padding: (1) a real
`verifyPostingIdentity` per fixture-fillable adapter (today's shared heuristic is the
weakest link in the plan's "ready" signal), and (2) deciding, explicitly and with a
cost budget, whether the AI-assisted classification fallback for unresolved fields is
worth adding before or after Phase 6, since it's the one item-5/6 requirement this
pass left unimplemented rather than merely scaled down.
