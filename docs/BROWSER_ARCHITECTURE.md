# ApplyPilot AI | Browser automation architecture (Phase 5)

Module map for `lib/browser/`, the intelligent browser automation engine added in
Phase 5. Read `docs/BROWSER_AUTOMATION_AUDIT.md` first — it explains what Phase 5
reused from the existing `lib/agent/` engine versus built new, and why.

## Module map

```
lib/browser/
  types.ts                 Shared types: AtsPlatform, FieldCategory (~30 categories),
                            ClassifiedField, FormSnapshot, ProposedAnswer,
                            ActionPolicyCategory, MissingInformationItem. Zero
                            Prisma/DB dependency — pure data shapes.
  detection/index.ts        detectPlatformFromUrl (wraps lib/jobs/ats.ts's existing
                            detectAtsPlatform, adds workday/smartrecruiters),
                            detectPlatformFromDom (inert-marker DOM scan fallback),
                            detectPlatform (combines both).
  inspection/formSnapshot.ts  inspectForm(page, url) -> FormSnapshot: wraps
                            lib/agent/snapshot.ts's takeSnapshot() with platform
                            detection, field classification and a stable digest.
  mapping/classify.ts        classifyField/classifyElements: deterministic,
                            keyword-driven ~30-category field classifier.
  mapping/answers.ts         mapField/mapFields: the intelligent answer-mapping
                            priority cascade (profile preferences -> profile facts
                            -> approved-answer memory/AI generation -> missing info).
  policies/actionPolicy.ts   classifyAction: the 8-way BrowserActionPolicy
                            (READ_ONLY/LOCAL_PREVIEW/FIELD_MUTATION/FILE_UPLOAD/
                            NAVIGATION/CONSENT/FINAL_SUBMISSION/UNKNOWN).
  validation/requiredFields.ts  collectMissingInformation/collectValidationErrors/
                            collectRequiredHumanDecisions/formIsReady — pure
                            functions over a FormSnapshot + ProposedAnswer[].
  adapters/{base,greenhouse,lever,ashby,workday,smartrecruiters,generic}.ts
                            Thin per-platform adapters: capability reporting +
                            posting-identity verification. Field discovery/
                            classification/form-change-detection are NOT
                            per-adapter — they're the shared, generic engine above.
  sessions/manager.ts        Isolated, per-application Playwright sessions:
                            concurrency limit, timeout, crash handling,
                            cancellation, cookie isolation. Separate from
                            lib/agent/browser.ts's shared persistent profile.
  plan.ts                    createApplicationPlan/getCurrentApplicationPlan/
                            listApplicationPlanVersions — the immutable, versioned
                            ApplicationPlan (new Prisma model).
  telemetry.ts                recordBrowserEvent/browserTelemetrySummary — sanitized
                            observability (new BrowserTelemetryEvent Prisma model).
  orchestrator.ts             runBrowserInspectionPipeline — the end-to-end,
                            inspection-only pipeline a candidate triggers explicitly.
  eval/{fixtures,fixtureFill,metrics,run}.ts
                            Synthetic ATS fixture generator, the fixture-mode
                            filling engine, evaluation metrics and the runnable
                            evaluation suite (docs/BROWSER_EVALUATION.md).
```

## Data flow

```
candidate clicks "Inspect application" (BrowserInspectionPanel.tsx)
  -> POST /api/jobs/[id]/inspect
  -> runBrowserInspectionPipeline(applicationId, ownerId)
       1. load Application + Job + latest Draft (profileVersionId, tailored resume/cover letter)
       2. isPublicHttpTarget(job.applyUrl)                [lib/url-safety.ts, unchanged]
       3. openSession(applicationId)                      [lib/browser/sessions/manager.ts]
       4. page.goto(job.applyUrl)                         (read-only navigation)
       5. inspectForm(page, url)                          [typed FormSnapshot]
       6. adapterFor(platform).verifyPostingIdentity(...)  [posting-identity check]
       7. mapFields(...)                                  [ProposedAnswer[] per field]
       8. createApplicationPlan(...)                       [new ApplicationPlan version]
       9. formIsReady(...) -> transitionWorkflow(... "NEEDS_INPUT") if not ready
      10. closeSession(...)                                 (always, in `finally`)
  -> GET /api/jobs/[id]/inspect returns the current ApplicationPlan for preview
```

Nothing in this flow fills a field, clicks a button, or uploads a file against the
real posting — see `docs/BROWSER_SAFETY.md`. Fixture-mode filling (item 8) is a
separate code path (`lib/browser/eval/fixtureFill.ts`) exercised only by
`lib/browser/eval/run.ts` and tests, never by `runBrowserInspectionPipeline`.

## Design decisions carried over from the audit

- **New `ApplicationPlan` model, not a repurposing of `Review`/`Approval`/`Attempt`.**
  Those three remain reserved for the still-open "verified receipt" dispatch model
  (Phase 6) that will eventually wire into `lib/agent/runner.ts`'s actual submit click.
  See `docs/BROWSER_AUTOMATION_AUDIT.md` §3 and `docs/DATABASE_DESIGN.md`'s Phase 5
  addendum.
- **A new `browser_automation` BullMQ queue**, separate from Phase 4's `ai_pipeline`,
  so a slow/stuck browser session never blocks text-only AI pipeline work and vice
  versa. The live frontend route (`app/api/jobs/[id]/inspect/route.ts`) calls
  `runBrowserInspectionPipeline` directly, synchronously — the same pattern Phase 4's
  match/tailor/screening routes already use — while the BullMQ handler
  (`handleBrowserAutomation`) exists as tested, standalone infrastructure a later
  phase can route through a queue, exactly mirroring `ai_pipeline`'s own current
  status (wired into the worker, not yet triggered by any live route either).
- **One shared headless `Browser` process, many isolated `BrowserContext`s.** Cookie/
  storage isolation (the actual safety requirement) comes from a fresh
  `browser.newContext()` per application, not from launching a new OS process per
  session — cheaper, and still satisfies "never share cookies across unrelated
  applications."
