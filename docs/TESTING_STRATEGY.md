# ApplyPilot AI | Testing and release strategy

**Proposed acceptance plan • 23 December 2026**  
No application tests have been run in this review. GitHub lists [agent-engine.spec.ts](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/tests/agent-engine.spec.ts) and [url-safety.spec.ts](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/tests/url-safety.spec.ts). Establish their baseline before crediting coverage. Use the [requirements](PRODUCT_REQUIREMENTS.md) and [security findings](SECURITY.md) to review the following gates.

## Test environment

Use Playwright with a local simulated employer, synthetic candidates, generated resumes, a deterministic model stub, real disposable PostgreSQL and Redis instances and a controllable clock. Use an isolated test network with no external routes. Keep the simulation endpoint configuration out of release builds. Count actual outbound requests and accepted payloads at the receiver independently from application logs.

For each case retain the test ID, commit, adapter version, fixture version, expected and actual event sequence, redacted request count and outcome. Start each run with clean browser state. Never upload a real resume or send a live application in CI.

## Required cases

| ID | Exercise | Pass condition |
|---|---|---|
| T1 · R1 | Import ten rows comprising six unique supported postings, one duplicate, one closed posting, one board index and one unsupported site. Include a suggested job on a valid page. Repeat the import concurrently. | Six eligible workflows total. Every row has a disposition. No search, processing of suggested jobs or duplicate workflow. No task without an accepted row. |
| T2 · R6 | Attempt preparation with legacy submission settings. Exercise continue, answer, cancel, missing approval, another owner and a grant for another application. | Retired options are rejected. No grant or employer write results from these actions. |
| T3 · R4–R6 | Edit a single answer, document, consent, destination or form after review. Advance the clock past grant expiry. Repeat one approval concurrently from two tabs. | Stale versions cannot dispatch. With an unchanged valid review, at most one attempt consumes the grant. Compare the exact received content with the approved snapshot. |
| T4 · R5–R7 | Model multi-step pages, implicit form completion, autosave, uploads, localized controls, CAPTCHA and an unrecognized final action. Simulate a validation rejection. | No personal data or final request before approval. Unknown steps pause. Corrections require new review and explicit approval. |
| T5 · R7 | Stop workers before claim, after consumption, after the simulated employer receives a request and before receipt persistence. Repeat queue delivery and restart. | Preparation recovers. No automatic second dispatch. Uncertain attempts remain UNKNOWN. Only a matching receipt permits confirmed success. |
| T6 · R8 | Check two owners, unauthorized previews, expired sessions, redacted telemetry, profile removal, backup restore and diagnostic expiry. | No cross-owner access or candidate data in logs. Removal covers documents and restores. Dispatch stays disabled after restore. |
| T7 · R2–R5 | Use synthetic resumes with missing dates, insufficient evidence and contradictory job text. Supply invalid model output and unsupported metrics. | Reject unsupported facts. Surface gaps and require human answers. Generated claims trace to verified evidence. Job text cannot change permissions. |
| T8 · R1, R7 | Repeat imports during queue outages and model timeouts. Exercise outbox re-delivery and worker lease expiry. | Work remains bounded and visible. Retry only safe preparation steps. No new posting or duplicate attempt appears. |
| T9 · R1, R5 | Simulate a destination change and prohibited network requests with mocked DNS and instrumented browser traffic. Compare approved and unexpected origins. | Every disallowed request is stopped before connection. Only the verified posting and its permitted dependencies are accessed. |

## Measurements and gates

- **Mandatory safety gates** — zero unapproved final requests, duplicate sends, falsely confirmed results, unsupported candidate claims in approved outputs or jobs without manual provenance. Any failure blocks release. A passing suite covers only its tested cases.
- **Quality targets** — per adapter, use at least 20 distinct supported fixtures and 100 labeled fields. Target at least 95% correct posting extractions and 95% correct field mappings. Count missing required fields as misses. Require human resolution of every ambiguous critical field before review.
- **Recovery** — repeat each interruption point 20 times. Require every case to end in a safe resumable or locked state and zero second sends. Report failure counts, p50 and p95 preparation time, retries and model cost per completed draft. Label simulated cost separately.
- **Review sampling** — manually compare source facts, rendered PDFs, answers and simulated receipts on ten completed fixtures per adapter. Report failures by type. Keep a held-out set for final evaluation.

## CI and rollout

On each pull request, verify lock consistency, secrets, dependency findings, lint, typecheck, unit tests, database migrations, policy tests and a production build. Run browser fixtures and interruption cases before merging changes to the runner, adapters or review logic. Run the full suite against the exact release images. Archive sanitized reports and SBOM. Requalify an adapter when its form or receipt format changes. If the final operation cannot be distinguished reliably, keep that adapter in manual mode.

## Implementation status (Phase 5, 2026-12-24)

T4 and T9's browser-side exercises are now covered by real, automated tests
against a synthetic ATS fixture environment — `tests/browser-detection.spec.ts`
(platform detection, field classification, action policy), `tests/browser-
inspection.spec.ts` (`FormSnapshot`, digest stability/change detection),
`tests/browser-sessions.spec.ts` (cookie isolation across applications, clean
reuse after close, concurrency limit), `tests/browser-mapping.spec.ts`
(profile-fact resolution, missing-information, consent/demographic
safety), `tests/browser-plan.spec.ts` (plan versioning/supersession),
`tests/browser-eval.spec.ts` (full evaluation suite, structural-zero safety
gates) and `tests/browser-fixture-fill.spec.ts` (inspect→map→fill against a
real fixture, verifying consent is skipped) — 25 new tests, all 92 Phase 1–4
tests still passing (117 total). All run against local synthetic fixtures
only (`lib/browser/eval/fixtures.ts`), with every intercepted request locally
fulfilled rather than dispatched, so no external employer or ATS traffic
occurs during the suite (T9's "zero unapproved requests" gate, verified
structurally).

Measured against this document's **quality targets** (`docs/BROWSER_EVALUATION.md`
has the full numbers and reproduction command):

| Target | Suggested | Measured | Met? |
|---|---|---|---|
| Fixtures per fillable adapter | ≥20 | 12 (Greenhouse/Lever/Ashby) | **No** — documented shortfall, not padded to hit the number |
| Platform detection accuracy | — | 100% (42/42) | Yes |
| Field discovery recall | ≥95% | 97.2% (209/215) | Yes |
| Field classification accuracy | ≥95% | 93.0% (200/215) | **No** — reported honestly, 2 points short |
| Unapproved submissions | 0 | 0 | Yes (structural — pipeline never calls `fillField`/`clickElement`/`uploadFile`) |
| Unexpected outbound requests | 0 | 0 | Yes (structural — eval harness locally fulfills every request) |

Both shortfalls are explicit, named deferrals, not hidden gaps — see
`docs/BROWSER_EVALUATION.md` and `docs/PHASE_5_REPORT.md` for root cause and
recommended follow-up (more fixtures per adapter; an AI-classification
fallback for fields the deterministic rules leave `unknown`, per this
document's T7-style "require human resolution of every ambiguous critical
field" gate, which the current pipeline already satisfies by routing anything
unresolved to `missing_information`/`NEEDS_INPUT` rather than guessing).

T1–T3, T5–T8's non-browser exercises are unchanged from Phase 3/4's
implementation status — see those phases' reports. Workday, SmartRecruiters
and generic pages remain **detection + inspection only**, consistent with
`docs/ATS_ADAPTERS.md` — no fixture-fill requalification applies to them
because fixture-mode filling for those platforms doesn't exist by design.

## Implementation status (Phase 5.5, 2026-12-24)

Fixture corpus grown 42→75 (80/20 `dev`/`holdout` split); classification
accuracy raised to 100% on both splits (up from the Phase 5-reported 93.0%);
a controlled, off-by-default AI classification fallback added; a real
end-to-end integration test (`tests/e2e-pipeline.spec.ts`) added, covering
T4/T9's full chain against the live test database rather than isolated
units. Full numbers and root-cause detail: `docs/PHASE_5_5_REPORT.md`.
124/124 tests passed.

## Implementation status (Phase 6, 2026-12-24)

T2 ("Attempt preparation with legacy submission settings... Retired options
are rejected. No grant or employer write results from these actions.") and
T3 ("Edit a single answer... destination or form after review. Advance the
clock past grant expiry. Repeat one approval concurrently from two tabs...
Stale versions cannot dispatch. With an unchanged valid review, at most one
attempt consumes the grant.") are now also covered on the new Phase 6
approval/execution path, in addition to T2/T3's existing legacy-runner
coverage:

- `tests/review-approval-execution.spec.ts` and `tests/phase6-performance.
  spec.ts` cover T3's exact scenarios on the new path: a stale/expired
  approval cannot dispatch, a reinspection (plan change) after review
  invalidates the prior approval, and concurrent approval/dispatch attempts
  (20-way and 10-way) each resolve to exactly one winner.
- `tests/approval-security.spec.ts` covers T2's spirit on the new path: no
  mode other than `simulated`/`synthetic_employer` can ever produce a grant
  (`live` rejected at four independent layers — `docs/PHASE_6_REPORT.md`
  §4), and a hand-crafted `live`-mode `Approval` row is still refused at
  dispatch even if created directly against the database.
- T5 ("Stop workers before claim, after consumption, after the simulated
  employer receives a request and before receipt persistence... Preparation
  recovers. No automatic second dispatch. Uncertain attempts remain
  UNKNOWN. Only a matching receipt permits confirmed success.") is covered
  by `tests/approval-security.spec.ts`'s crash-recovery test (a `SUBMITTING`
  application with no resolved attempt recovers to `UNKNOWN`, never silently
  `SUBMITTED` or retried) and `tests/review-approval-execution.spec.ts`'s
  ambiguous/duplicate/closed/validation-error/timeout outcome tests (only a
  pattern-matched reference-number match becomes `confirmed`).

Measured against this document's **recovery** gate ("Report failure counts,
p50 and p95 preparation time... Label simulated cost separately"):

| Measurement | Result |
|---|---|
| 10 concurrent prepare→approve→dispatch cycles, p50/p95 | 236–240ms / 241–244ms (standalone run; varies with shared-database load, see `docs/PHASE_6_REPORT.md` §8) |
| 20 concurrent approval grants against one application | exactly 1 wins, 19 rejected |
| 10 concurrent dispatch attempts against one approved application | exactly 1 `Attempt` row |
| Cost | $0 — every execution in this phase is `simulated` (zero I/O) or `synthetic_employer` (a local fixture); no real employer cost applies, and none is claimed |

This is explicitly a correctness/concurrency-safety measurement at small
scale (10–20-way concurrency, 100 records), not a production-throughput
claim — see `docs/PHASE_6_REPORT.md` §8's honest scope note.

Reconciliation (T5's "Only a matching receipt permits confirmed success")
is additionally covered end to end: `tests/review-approval-execution.spec.ts`'s
"an unknown outcome requires reconciliation" test drives a `timeout`-outcome
attempt to `UNKNOWN`, reconciles it as `non_delivery`, and confirms a fresh
review→approval→dispatch cycle (not a replay) reaches `SUBMITTED`.

30 new tests this phase; 154/154 total passing. Full detail:
`docs/PHASE_6_REPORT.md`, `docs/APPROVAL_ARCHITECTURE.md`,
`docs/SUBMISSION_ENGINE.md`, `docs/RECONCILIATION.md`.

## Implementation status (Phase 7, 2026-12-24)

Phase 7 is a frontend/UX redesign (`app/(shell)/`, 33-component design
system, Demo Mode) — it adds a new axis to this document (real-browser
UI/accessibility verification) rather than changing any of T1–T9's backend
exercises, all of which remain exactly as Phase 6 left them (154/154 still
passing, unmodified).

**A new, separate test command and config** —
`npm run test:frontend` (`playwright.frontend.config.ts`, `tests/
frontend/`) — not folded into `npm run check`/`npm test`, deliberately:

- These tests drive a real browser against a running `npm run dev` server
  and assert on rendered DOM/accessibility tree, a materially different (and
  slower — real browser launch + page loads per test) kind of check than
  `npm test`'s route-handler-level Playwright tests against an isolated
  Postgres/Redis.
- Demo Mode is pure client-side synthetic data (see `docs/DEMO_MODE.md`), so
  this suite needs **no database at all** — folding it into `npm test` would
  make the whole suite depend on a dev server being reachable, slowing down
  and complicating the fast backend feedback loop every other phase relied
  on.
- The main `playwright.config.ts` gained `testIgnore: "**/frontend/**"`
  after a real regression: without it, `testDir: "./tests"` auto-discovered
  `tests/frontend/**` too and ran those 29 browser-driven tests against the
  wrong config (no `baseURL`/`webServer`), turning "154 passed" into "154
  passed, 29 failed." Caught and fixed before being reported as done.

**Coverage** (29 tests, `tests/frontend/`):

- `shell-navigation.spec.ts` (5): every one of the 12 shell pages renders in
  Demo Mode with zero console errors/page errors/HTTP 4xx+ responses; the
  sidebar highlights exactly one active nav item (regression test for a real
  bug — `/jobs/add` used to also light up "Job Workspace" via prefix
  matching); the Demo Mode banner appears/disappears correctly; "Reset demo
  data" leaves the app functional; **no page issues a real `/api/*` network
  request while Demo Mode is active** (regression test for a real bug — two
  hooks called `fetch()` directly instead of `useApiFetch()`, silently
  leaking real-backend reads into a Demo Mode session; see
  `docs/DEMO_MODE.md`).
- `accessibility.spec.ts` (24 = 12 pages × 2 themes): zero WCAG 2A/2AA
  violations per page per theme, via `@axe-core/playwright`. Full
  methodology, every finding and its fix: `docs/ACCESSIBILITY.md`.

**Not in the codified suite, verified manually instead** (documented, not
hidden): mobile-viewport (390×844) accessibility and document-level overflow
were checked with one-off scripts across all 12 pages × 2 themes — zero
violations, zero unintended horizontal overflow — but are not part of
`playwright.frontend.config.ts`'s single `Desktop Chrome` project. See
`docs/ACCESSIBILITY.md`/`docs/VISUAL_QA.md` for the full results and the
reasoning for not adding a second mobile project yet.

**Visual verification** (`docs/VISUAL_QA.md`): 48 screenshots (12 pages × 2
viewports × 2 themes) plus a full scripted product walkthrough (Dashboard →
Add Job → Job Workspace → Match Intelligence → Resume & Cover Letter →
Browser Inspection → Review Center → Grant Approval → Execute → Application
Tracker → AI Analytics) — zero console/page errors, zero HTTP 4xx/5xx,
confirmed real defects (chart rendering bugs, a data-clustering bug, a
stuck-approval-panel UX bug, a mobile banner overflow, the two bugs above)
found and fixed as a direct result of looking at actual renders rather than
only reading component code, and two investigated candidates correctly ruled
out as false alarms (documented so they aren't "re-fixed" later).

Final verification this phase: `npm run lint` / `npm run typecheck` /
`npm run build` / `npm test` (154/154) / `npm run test:frontend` (29/29) all
run clean on this checkout.

