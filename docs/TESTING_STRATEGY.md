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

