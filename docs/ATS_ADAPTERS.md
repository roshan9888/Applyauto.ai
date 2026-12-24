# ApplyPilot AI | ATS adapters (Phase 5, item 3)

## Capability matrix

| Platform | Detection | Live read-only inspection | Fixture-mode filling | Notes |
|---|---|---|---|---|
| Greenhouse | Yes (URL + DOM marker) | Yes | **Yes** (12 synthetic fixtures) | `lib/browser/adapters/greenhouse.ts` |
| Lever | Yes | Yes | **Yes** (12 synthetic fixtures, including the type-ahead location field) | `lib/browser/adapters/lever.ts` |
| Ashby | Yes | Yes | **Yes** (12 synthetic fixtures) | `lib/browser/adapters/ashby.ts` |
| Workday | Yes | Yes | No — detection/inspection only | `lib/browser/adapters/workday.ts`. Workday applications typically require account creation before the form itself is reachable; Phase 5 does not create accounts. |
| SmartRecruiters | Yes | Yes | No — detection/inspection only | `lib/browser/adapters/smartrecruiters.ts` |
| Generic/unrecognized portal | Falls back here | Yes (fully generic, no platform assumptions) | No | `lib/browser/adapters/generic.ts` |

**"Live read-only inspection" means `runBrowserInspectionPipeline` can open the real
posting, detect its platform, take a FormSnapshot and propose answers for a human
preview — it never fills or submits anything on a live site, for any platform,
including Greenhouse/Lever/Ashby.** Fixture-mode filling is a separate capability,
exercised only against `lib/browser/eval/fixtures.ts`'s local synthetic HTML, never a
live posting of any platform. See `docs/BROWSER_SAFETY.md`.

**Never claim live-platform compatibility from fixture results alone** —
`docs/BROWSER_EVALUATION.md`'s detection/classification numbers describe this fixture
set, not the real Greenhouse/Lever/Ashby sites. Each adapter's `capabilities()` method
returns a `capabilityNote` string stating this explicitly; the frontend and any report
generated from this code should surface that note, not imply more.

## Why field discovery/classification aren't per-adapter

`docs/BROWSER_AUTOMATION_AUDIT.md` found that `lib/agent/snapshot.ts`'s existing DOM
engine is already platform-independent: it classifies elements by accessible role,
associated `<label>`, `fieldset`/`legend` grouping and ARIA attributes — never by a
platform's CSS class names. Phase 5's typed `FormSnapshot`
(`lib/browser/inspection/formSnapshot.ts`) and field classifier
(`lib/browser/mapping/classify.ts`) inherit that property unchanged: the same
~30-category classifier runs over every platform's discovered fields, including
Workday/SmartRecruiters/generic ones. An adapter only supplies:

1. **Platform identity** (`platform: string`) and **capability reporting**
   (`capabilities()`).
2. **Posting-identity verification** (`verifyPostingIdentity`) — confirms the loaded
   page is actually the expected job (not a login wall, a closed-posting page, or an
   unrelated redirect) before any field work begins. `BaseAdapter`'s default
   implementation does a simple case-insensitive body-text containment check against
   the job's title/company; no adapter currently overrides this with something more
   sophisticated — a documented limitation, not a silent gap (see
   `docs/PHASE_5_REPORT.md`'s "deferred" section).
3. **Pre-inspection preparation** (`prepareForInspection`) — a hook for
   platform-specific setup (dismissing a platform's own cookie banner, waiting for an
   SPA shell) before the generic engine runs. No adapter currently needs this; all six
   use the no-op default.
4. **Submit-control location** (`locateSubmitControl`) — an optional platform-specific
   override of the generic `isSubmitLike`/`isFormSubmitControl` signals. No adapter
   currently overrides this either; all six defer entirely to the generic signals,
   which `tests/agent-engine.spec.ts` and `tests/browser-detection.spec.ts` both
   already exercise.

This is a smaller adapter surface than the originally suggested `detection/`,
`mapping/`, `validation/` subdirectories *per adapter* — those are implemented once,
generically, under `lib/browser/{detection,mapping,validation}/` rather than
duplicated per platform, per `docs/BROWSER_AUTOMATION_AUDIT.md`'s "do not
unnecessarily rebuild working components" and avoiding the deliberately-discouraged
premature per-platform abstraction.
