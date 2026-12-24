# ApplyPilot AI | UI audit (Phase 7, milestone 0)

**2026-12-24.** Read before any Phase 7 redesign work — the current frontend
(`app/app/_components/*`, `app/app/page.tsx`) and every backend API route it
could build against, inventoried file-by-file so new pages are built against
the exact response shapes the backend actually returns, not an assumed or
"nicer" shape.

## 1. Phase 5.5 numbers — reverified, not just trusted

`docs/PHASE_5_5_REPORT.md` claims 75 fixtures and 100% classification accuracy
(both the `dev` and `holdout` splits). Re-ran `runBrowserEvaluationSuite()`
fresh on this checkout (`lib/browser/eval/run.ts`, invoked via a throwaway
script, deleted immediately after — the function has no standalone npm
script of its own today, only `tests/browser-eval.spec.ts` calls it):

```json
{
  "fixtureCounts": { "total": 75, "greenhouse": 20, "lever": 20, "ashby": 20, "workday": 5, "smartrecruiters": 5, "generic": 5, "dev": 60, "holdout": 15 },
  "detection": { "total": 75, "correct": 75, "accuracy": 1 },
  "discovery": { "expectedSum": 426, "foundSum": 426, "recall": 1 },
  "classification": { "expectedTotal": 426, "correct": 426, "accuracy": 1 },
  "classificationDev": { "expectedTotal": 370, "correct": 370, "accuracy": 1 },
  "classificationHoldout": { "expectedTotal": 56, "correct": 56, "accuracy": 1 },
  "unapprovedSubmissions": 0,
  "unexpectedOutboundRequests": 0,
  "notes": []
}
```

**Matches the report exactly.** 75 fixtures, 100% classification accuracy on
both splits, zero unapproved submissions/unexpected requests. Nothing in
Phase 5.5/Phase 6 regressed this between report-writing and now.

## 2. Current frontend inventory

The entire app today is **one flat client route**, `app/app/page.tsx` — no
sub-routes, no `next/navigation` usage, nothing bookmarkable below `/app`
itself. Every "section" is an anchor-scrolled `<div id="...">` on a single
page. This is the central thing Phase 7 must change (7B's "every page has a
stable URL... direct navigation, refresh and browser history").

| File | Role | Calls | Status after Phase 6 |
|---|---|---|---|
| `app/layout.tsx` | Root layout; loads local Inter (`--font-sans`) and an italic Instrument Serif (`--font-serif`) via `next/font/local`, no network font fetch | — | Keep the Inter font load (already local, no new dependency); serif is a decorative accent used sparingly in prose, not a UI typeface |
| `app/globals.css` + `tailwind.config.ts` | One flat light palette (`--ink`/`--muted`/`--paper`/`--card`/`--line`/`--accent`/`--warn`/`--danger`), no dark mode, no semantic surface/elevation tokens | — | Fully superseded by Phase 7's design-token system (7A) — no dark mode exists today |
| `app/app/_components/ui.tsx` | `Button`/`Card`/`Eyebrow`/`Notice`/`Field`/`Spinner`/`Logo`/`SourceBadge`, `inputCls` string | — | Superseded by the shadcn-style component library (7A); `SourceBadge`'s `SOURCE_LABEL` map is small reusable logic worth keeping |
| `app/app/_components/api.ts` | `api()` fetch wrapper (throws on non-2xx, reads `{error}`), `errorText()`, `timeAgo()` | — | Keep as-is; no data-fetching library (SWR/React Query) is in use anywhere today |
| `app/app/_components/AddJobsPanel.tsx` | Paste-URLs / CSV-upload-and-preview import UI | `POST /api/jobs/import`, `POST /api/jobs/import/preview` | **Current, Phase 2 flow** — the only way a `Job` enters the system; redesign (7D) must preserve the preview-before-confirm CSV step and the existing 10-rows-per-request cap (`app/api/jobs/import/route.ts` hard-rejects >10) |
| `app/app/_components/JobList.tsx` | Job list cards with a `quickFit` badge | — (pure render) | Current — `quickFit`/`quickFitReason` are optional fields set by `lib/jobs/ats.ts`'s extraction, not the Phase 4 match engine; don't conflate with `MatchEngineResult.score` (§3.2) |
| `app/app/_components/JobPanel.tsx` | The single most important component — job detail + match + tailor + screening + mounts `BrowserInspectionPanel`/`ReviewCenterPanel` + the **legacy** "Run application agent" button | `GET /api/jobs/[id]`, `POST .../match`, `POST .../tailor`, `POST .../screening` | **Mixed** — match/tailor/screening sections are current (Phase 4); the final "Apply with the browser agent" section at the bottom is the **legacy** Phase 1/2 flow (`POST /api/applications`), running side-by-side with the current Phase 6 Review Center in the same component |
| `app/app/_components/BrowserInspectionPanel.tsx` | Phase 5 "Inspect application" — platform badge, proposed answers, missing info, validation errors | `POST`/`GET /api/jobs/[id]/inspect` | Current |
| `app/app/_components/ReviewCenterPanel.tsx` | Phase 6 Review Center — prepare review, approve (simulated/synthetic_employer only), execute, revoke | `GET`/`POST /api/jobs/[id]/review`, `POST`/`DELETE .../approve`, `POST .../execute` | Current — this is the component Phase 7I (Review Center) rebuilds into its own routed page |
| `app/app/_components/ApplicationTrackerPanel.tsx` | Search/filter/sort/paginate over all applications, per-row Cancel | `GET /api/tracker`, `POST /api/jobs/[id]/cancel` | Current — Phase 7G rebuilds this into a routed `/applications` page with table + Kanban views |
| `app/app/_components/ReconciliationPanel.tsx` | Lists `UNKNOWN` attempts, Confirm/Non-delivery/Failed resolution | `GET /api/reconciliation`, `POST /api/reconciliation/[attemptId]` | Current |
| `app/app/_components/ResumePanel.tsx` | Resume upload, contact/preference fields, resume-version list | `POST /api/resume`, `PUT /api/profile` | Current, but thin — no version comparison, no PDF-vs-PDF diff, no evidence inspection; Phase 7F (Resume Studio) and 7K (Profile) split this one component into two dedicated pages |
| `app/app/_components/AiStatusPanel.tsx` | Provider health + rolling cost summary (read-only, never shows a key) | `GET /api/ai/health`, `GET /api/ai/cost-summary` | Current, but minimal — no date range, no per-model/per-task filtering, no latency/cache/retry numbers surfaced (see §4's gap) |
| `app/app/_components/RunPanel.tsx` | Live view of one legacy agent run: status, event timeline, pending question/approval, restart | `POST /api/applications` (start), `GET /api/applications/[id]` (poll), `POST .../reply` | **Legacy, Phase 1/2 flow** — the real-Chrome-window agent, gated by `lib/agent/runner.ts`'s `waitForUser`/`LIVE_SUBMISSION_ENABLED`. Still the *only* implemented path to an actual live submission (disabled by default) — must not be deleted, only re-surfaced in the new IA (see §6) |
| `app/app/_components/History.tsx` | List of past legacy agent runs | reads `runs` passed from `page.tsx` (`GET /api/applications`) | Legacy, same flow as `RunPanel` |

**Two genuinely separate "apply" flows exist side by side today**, both
reachable from the same `JobPanel.tsx`: the Phase 1/2 **legacy runner**
(`RunPanel`/`History`/`AddJobsPanel`'s agent-start path, `app/api/applications/*`,
backed by `lib/agent/runner.ts`, a real visible Chrome window,
`LIVE_SUBMISSION_ENABLED`-gated) and the Phase 5/6 **inspection + review
pipeline** (`BrowserInspectionPanel`/`ReviewCenterPanel`, `app/api/jobs/[id]/
{inspect,review,approve,execute}`, isolated headless sessions, simulated/
synthetic-employer execution only). Phase 7 must represent both honestly in
the new IA, not collapse them into one — see §6.

## 3. Exact API response shapes for the new pages to build against

### 3.1 `GET /api/jobs/[id]` (`lib/jobs/details.ts`'s `jobWithDetails`)

```ts
{ job: Job }  // lib/types.ts — id, source, title, company, location, url, applyUrl,
              // postedAt?, description?, employmentType?, seniority?, applyNote?,
              // quickFit?, quickFitReason?, fetchedAt
```

### 3.2 `POST /api/jobs/[id]/match` → `{ match: MatchEngineResult }` (`lib/ai/matching.ts`)

```ts
type MatchEngineResult = {
  score: number;                                   // 0-100, pure arithmetic, never LLM-assigned
  confidence: "low" | "medium" | "high";
  components: { key: string; label: string; score: number; weight: number; detail: string }[];
  matchedRequirements: string[];
  missingRequirements: string[];
  transferableSkills: string[];
  experienceGaps: string[];
  eligibilityConcerns: string[];
  eligibilityStatus: "clear" | "needs_confirmation" | "blocked";
  evidence: { requirement: string; items: EvidenceItem[] }[];  // EvidenceItem: lib/ai/retrieval.ts
  explanation: string;
};
```

**This is not the same type as `lib/types.ts`'s legacy `Match`** (`match_score`/
`matching_evidence`/`missing_requirements`/`questions_for_user`) — that legacy
shape belongs to the Phase 1/2 runner path and isn't returned by this route.
7E (Match Intelligence) must build against `MatchEngineResult` only.

### 3.3 `POST /api/jobs/[id]/tailor` → `{ version, gaps, validation, draftId }`

```ts
{
  version: ResumeVersion;        // lib/types.ts — id, kind: "tailored", changes?: ResumeChange[], coverLetter?, coverLetterFile?
  gaps: string[];                 // skills/claims in the original resume that were NOT carried into the tailored one
  validation: ValidationReport;   // lib/ai/validate.ts
  draftId: string;
}
type ValidationReport = { status: "VERIFIED" | "NEEDS_REVIEW" | "UNSUPPORTED" | "CONTRADICTORY"; checks: ClaimCheck[] };
type ClaimCheck = { claim: string; status: ValidationStatus; reason: string; source: "deterministic" | "llm_secondary"; factId?: string };
```

The actual resume PDF is fetched separately via `GET /api/resume/[versionId]`
(inline preview) and `GET /api/resume/[versionId]?download` /
`?file=cover&download` — there is no JSON body for the rendered PDF, it's a
raw byte stream with `Content-Disposition`. 7F's side-by-side comparison must
render the **original** resume's PDF via `profile.originalResumeId` and the
tailored one via `version.id`, both through this same route.

### 3.4 `POST /api/jobs/[id]/screening` → `{ answers: AnswerResult[] }`

```ts
type AnswerResult = {
  question: string;
  category: QuestionCategory;   // lib/ai/screening.ts — expected_salary | notice_period | availability | relocation | sponsorship | work_authorization | demographics | other, etc.
  answer: string;
  confidence: number;
  source: "profile_field" | "approved_memory" | "generated" | "missing_information";
  citedFactIds: string[];
  missingField?: string;
};
```

Not persisted by this route — it's an interactive preview only; the
persisted version is written by `lib/ai/orchestrator.ts`'s `runAiPipeline()`
against a `Draft`/`ApplicationAnswer`, which has no dedicated read route today
(see §4's gaps).

### 3.5 `POST`/`GET /api/jobs/[id]/inspect` — Phase 5 `ApplicationPlan`

```ts
// POST
{ result: {
  applicationId: string; planId: string; planVersion: number; platform: AtsPlatform;
  fieldCount: number; classifiedCount: number; missingInformationCount: number;
  validationErrorCount: number; ready: boolean; transitionedTo?: string;
} }
// GET
{ plan: {
  id: string; version: number; platform: AtsPlatform; verifiedDestination: string;
  fieldCount: number; classifiedCount: number;
  proposedAnswers: ProposedAnswer[];        // lib/browser/types.ts — fieldId, question, category (~30 FieldCategory values), answer, source, evidenceFactIds, confidence, validationResult, reviewRequired
  missingInformation: MissingInformationItem[];
  validationErrors: string[];
  requiredHumanDecisions: string[];
  createdAt: string;
} | null }
```

`FieldCategory` is a fixed ~30-value union (`lib/browser/types.ts`'s
`FIELD_CATEGORIES`) — 7E/7H's "field classifications" UI should treat this as
a closed enum (chips/badges), not free text.

### 3.6 Phase 6 review/approval/execution routes

Already fully documented in `docs/APPROVAL_ARCHITECTURE.md`/
`docs/SUBMISSION_ENGINE.md`/`docs/RECONCILIATION.md` — the exact shapes:

```ts
// GET/POST /api/jobs/[id]/review
{ review: Review | null; approval: Approval | null }   // POST returns { review }
type Review = { id, applicationId, planVersion, destination, finalAnswers: {fieldId,question,category,answer}[], documentRefs: {kind,objectRef}[], consentSelections: {fieldId,question,answer}[], payloadDigest, createdAt };
type Approval = { approval: { id, mode: ExecutionMode, expiresAt, revokedAt, consumedAt }; validity: "valid"|"expired"|"revoked"|"consumed" } | null;

// POST /api/jobs/[id]/approve -> { approval, state }   body: { reviewId, payloadDigest, mode: "simulated"|"synthetic_employer" }
// DELETE /api/jobs/[id]/approve -> { approval, state }  body: { approvalId, reason? }
// POST /api/jobs/[id]/execute -> { attempt, state }     body: { approvalId }
type Attempt = { id, status: "dispatching"|"unknown"|"confirmed"|"rejected"|"failed", executionMode, reason?, receiptRef? };

// POST /api/jobs/[id]/cancel -> { state }   body: { reason? }

// GET /api/reconciliation -> { attempts: PendingAttempt[] }
type PendingAttempt = { id, applicationId, startedAt, application: { job: { title, company } } };  // note: this is a thin shape, NOT the full lib/tracker.ts Attempt row
// POST /api/reconciliation/[attemptId] -> { attempt, state }  body: { outcome: "confirmed"|"non_delivery"|"failed", notes?, evidence? }
```

### 3.7 `GET /api/tracker` / `GET /api/tracker/[applicationId]` (`lib/tracker.ts`)

```ts
// GET /api/tracker?search=&state=&sort=&page=&pageSize=
{ items: TrackerItem[]; total: number; page: number; pageSize: number }
type TrackerItem = {
  applicationId, jobId, company, title, state: WorkflowState,   // 14-value enum, see docs/DATABASE_DESIGN.md
  matchScore: number | null, preparedAt, reviewedAt: string | null,
  approvalStatus: "consumed"|"revoked"|"active"|null, executionMode: ExecutionMode|null,
  confirmationStatus: AttemptStatus|null, lastActivityAt, errorReason: string|null,
};
// GET /api/tracker/[applicationId]
{ application: {
  ...Application fields, job, checkpoint, matchResult,
  reviews: (Review & { approval: (Approval & { attempt: Attempt|null }) | null })[],
  auditEvents: AuditEvent[],   // full append-only trail, sequence-ordered
} }
```

This is the single richest read available anywhere in the backend — 7G's
application detail drawer and 7I's "approval history" should both read from
`getApplicationTimeline()` via this route rather than re-deriving history
from separate calls.

### 3.8 `GET /api/profile` / `PUT /api/profile`

```ts
// GET
{ profile: Profile; versions: ResumeVersion[]; openai: { configured: boolean; model: string; agentModel: string } }
// Profile (lib/types.ts): { resume: ResumeData|null, resumeText, originalResumeId, baseResumeId, preferences: Preferences, answers: SavedAnswer[], updatedAt }
// PUT body: { preferences?: Partial<Preferences>; contact?: Partial<ResumeData["contact"]>; name?: string } -> { profile }
```

**Important gap for 7K**: `PUT /api/profile` does **not** itself create a
`ProfileVersion` snapshot — it only updates the live `CandidateProfile` row
and bumps `updatedAt`. A new, immutable `ProfileVersion` (+ `Fact` rows) is
only created lazily, the next time `ensureCurrentProfileVersion()` is called
(from the match/tailor/screening routes), by comparing `updatedAt` against
the latest version's `createdAt` (`lib/repo/profile.ts`). This is correct and
intentional — Phase 7's "ensure saved profile changes create appropriate
immutable snapshots" requirement is **already satisfied**, just not
synchronously at save time. The UI should say "a new version is created the
next time this is used for matching or tailoring," not imply an instant
snapshot, to stay honest about the actual mechanism. There is no dedicated
read route for `ProfileVersion`/`Fact` history today (see §4).

### 3.9 `GET /api/ai/health` / `GET /api/ai/cost-summary`

```ts
// GET /api/ai/health
{ providers: Record<AiProviderName, {healthy:boolean; detail?:string}>; tasks: {task,provider,model}[];
  fallbackEnabled: boolean; fallbackProviders: string[]; dailyBudgetUsd: number|null; maxCostPerApplicationUsd: number|null }
// GET /api/ai/cost-summary?sinceHours=24
{ summary: { sinceHours: number; totalUsd: number; totalInr: number|null; byTask: {taskType,provider,calls,costUsd}[] } }
```

**Significant gap for 7J** — see §4. `AiUsageEvent` (the underlying Prisma
model) already records `inputTokens`/`outputTokens`/`durationMs`/
`retryCount`/`cacheHit`/`status` per call, none of which `cost-summary`
currently aggregates or exposes. No provider/model/task/date-range filtering
exists in either route today.

### 3.10 `GET /api/ready` (`lib/health.ts`'s `checkReadiness`) — Settings/System Health

```ts
{ ready: boolean;
  database: { ok: boolean; latencyMs: number; error?: string };
  redis: { ok: boolean; latencyMs: number; error?: string };
  queues: Record<QueueName, { waiting, active, delayed, failed } | { error: string }>;
  workerHealth: { tasksByStatus: Record<BackgroundTaskStatus, number>; averageProcessingDurationMs: number|null };
  recentFailures: { id, queue, refId, attempts, lastError, updatedAt }[];
  recentWorkflowTransitions: { applicationId, reason, occurredAt }[];
  aiProviders: Record<AiProviderName,{healthy,detail?}> | { error: string };
}
```

This is **already everything 7L's System Health section asks for** —
Postgres/Redis connectivity, worker availability, queue depth, provider
configuration status — no new route needed, just a page that renders it.
Returns `503` when `ready` is false (hard dependency down), `200` otherwise —
the new Settings page must handle both status codes, not just parse the body.

### 3.11 Manual job import

```ts
// POST /api/jobs/import  body: { urls: string[] (max 10); source?: "paste"|"csv" } -> { requestId, rows: ImportRowResult[] }
type ImportRowResult = ImportRow & { job?: Job };  // ImportRow: id, requestId, rowNo, source, originalUrl, decision: "accepted"|"duplicate"|"rejected", reason?, jobId?, createdAt
// POST /api/jobs/import/preview  body: { csv: string } -> { rows: CsvPreviewRow[] }   // CsvPreviewRow: { rowNo, url, valid, reason? } — no network call, nothing persisted
```

The **10-rows-per-request cap is enforced server-side** (`app/api/jobs/
import/route.ts` returns 400 above 10) — the Job Workspace redesign (7D) must
reflect this limit in the UI (e.g. batch into groups of ≤10), not silently
submit a larger batch and rely on the 400 to explain it.

### 3.12 Resume files and legacy agent-run routes

```ts
GET /api/resume/[versionId]            // inline PDF/DOCX byte stream
GET /api/resume/[versionId]?download   // attachment
GET /api/resume/[versionId]?file=cover&download  // cover letter PDF
POST /api/resume  (multipart form, field "resume") -> { profile, version }

GET /api/applications -> { applications: ApplicationRun[] }          // legacy runner history
POST /api/applications  body: { jobId, resumeVersionId } -> { run: ApplicationRun }
GET /api/applications/[id] -> { run: ApplicationRun }                 // polled while active
POST /api/applications/[id]/reply  -> answers a pending question/approval
GET /api/applications/[id]/screen -> screenshot stream (legacy agent's visible browser)
GET/POST /api/browser  -> { open: boolean }  // legacy agent's shared Chrome profile open/close — NOT the Phase 5 isolated inspection sessions
```

`ApplicationRun` (`lib/types.ts`): `id, jobId, job: Pick<Job,...>,
resumeVersionId, status: RunStatus (8 values), pending: PendingRequest|null,
currentUrl, steps, events: RunEvent[], outcome?, usage: {inputTokens,
outputTokens,modelCalls}, createdAt, updatedAt`.

## 4. Gaps found — backend data that exists but has no read route today

These are **findings, not implemented** by this audit. A later Phase 7
milestone may need a small, new, read-only API route for each:

1. **AI analytics (7J) has no aggregation route.** `AiUsageEvent` already has
   everything 7J asks for (input/output tokens, duration, retry count, cache
   hit, status, provider, model, task, timestamp) but `/api/ai/cost-summary`
   only returns a flat `byTask` total over one rolling window — no P95
   latency, no cache-hit rate, no provider/model/date-range filters, no
   budget-utilization percentage (only the raw `dailyBudgetUsd` limit, never
   compared against actual spend). **A new route is needed** (e.g. `GET
   /api/ai/analytics` with query params) rather than overloading
   `cost-summary`'s existing, still-needed simple shape.
2. **Browser session/telemetry has no read route at all.** `lib/browser/
   telemetry.ts`'s `browserTelemetrySummary(ownerId, sinceMs)` (totalEvents,
   byKind counts, avgDurationMs, crash count) and `lib/browser/sessions/
   manager.ts`'s `listSessions()` (in-process only — reflects only sessions
   open in the current server process, not a historical/DB-backed list) are
   never called from any `app/api/**` route today. 7H's Browser Agent
   Monitor page cannot show "worker activity timeline" or "session status"
   without a new route exposing these.
3. **No `ProfileVersion`/`Fact` history read route.** 7K's "version history"
   and "evidence references" for the profile editor need to read past
   `ProfileVersion` rows and their `Fact`s; nothing exposes these today (only
   `ensureCurrentProfileVersion()` creates them, internally, for matching/
   tailoring/screening callers).
4. **No persisted-`Draft`/`ApplicationAnswer` read route.** The interactive
   `/screening` preview above is never persisted by that route — the
   orchestrator-persisted version (what actually backs a `Review`) has no
   dedicated GET today; `lib/tracker.ts`'s `getApplicationTimeline` gets you
   the `Review.finalAnswers` snapshot, but not the live-editable `Draft`
   underneath it.
5. **`validateDraft()`'s `validationStatus` distribution** (for 7J's
   "validation failure rate") lives on `Draft` rows, not `AiUsageEvent` — a
   new aggregation route would need to query `Draft.validationStatus` across
   an owner's drafts, a different table than the one AI cost/latency
   analytics reads.

None of these are blockers — each is a small, additive, read-only Prisma
query behind a new route, following the exact pattern every existing route in
this codebase already uses (`lib/api.ts`'s `route()`/`badRequest()` helpers,
owner-scoped queries). No schema change is implied by any of them.

## 5. A pre-existing documentation bug, found incidentally

`prisma/schema.prisma`'s `ExecutionMode` enum doc comment (immediately above
the enum, added in Phase 6) says "see `lib/browser/execution/
liveExecutor.ts`" — the real path is `lib/execution/liveExecutor.ts` (no
`browser/` segment). Cosmetic only (a Prisma triple-slash doc comment, not
executed code, not cited by any test), but worth a one-line fix next time
that file is touched. Not fixed by this audit — out of scope for a
read-only pass.

## 6. What must be preserved (binding across every Phase 7 milestone)

- **The approval gate and `LIVE_SUBMISSION_ENABLED` check in `lib/agent/
  runner.ts`** — completely unrelated code path from Phase 5/6's pipeline;
  Phase 7 must not touch, bypass, or "simplify away" the legacy runner's own
  independent safety checks, even while giving it a smaller, clearly-labeled
  place in the new IA (it is still the *only* code path to a real
  live-submission click, disabled by default).
- **Manual-URL-only ingestion** (`lib/jobs/ingest.ts` is still the only way a
  `Job` row is created) and the **10-link-per-request cap** — any redesigned
  "Add Jobs" flow must keep calling the same import routes with the same
  validation, never a new bulk-discovery or auto-search path.
- **`ExecutionMode.live` has no working implementation and is rejected at
  four independent layers** (`docs/PHASE_6_REPORT.md` §4) — no new UI control
  may expose `mode: "live"` as a selectable option anywhere, including in any
  new bulk-action, keyboard shortcut, or command-palette entry (7D's "never
  introduce bulk approval or submission," 7I's "never expose an enabled real
  submission control," 7M's "do not expose approval or submission through
  global keyboard shortcuts" all converge on this one invariant).
- **Demographic/consent fields are never auto-filled.** `lib/browser/types.ts`'s
  `consent`/`demographic_info` categories always carry `reviewRequired: true`
  and are never selected by the answer-mapping cascade — any new "regenerate
  eligible answers" bulk action (7I) must explicitly exclude these two
  categories, not merely "most" categories.
- **`Approval.reviewId` is unique — one active grant per review** — a redesigned
  Review Center's "approve" action must still go through `lib/approval/
  service.ts`'s existing `grantApproval()`, never a new direct-insert path,
  so this invariant (and the free concurrency protection it provides) isn't
  silently reintroduced as a race.
- **Any material edit invalidates a prior approval** (`createOrRefreshReview`'s
  revoke-on-refresh behavior) — a redesigned "Edit answer" / "Change document
  version" / "Reinspect form" action inside the Review Center (7I) must call
  through the existing review/approval services so this still happens,
  rather than mutating a `Review` row's `finalAnswers` in place (which would
  break the whole "frozen snapshot" guarantee `docs/APPROVAL_ARCHITECTURE.md`
  documents).
- **Kanban drag-and-drop (7G) must only ever call the existing, validated
  `transitionWorkflow()`/cancel/reconcile endpoints** — a drop event that
  isn't a legal edge in `lib/workflow/engine.ts`'s `TRANSITIONS` table must be
  rejected by the server and visually reverted client-side, never granted by
  the drag gesture itself. The board's columns are a *view* over
  `WorkflowState`, never a second source of truth for it.
- **`lib/review/`, `lib/approval/`, `lib/execution/` must keep never
  importing `lib/agent/runner`/`lib/agent/actions`, and vice versa** — the
  grep-based test in `tests/approval-security.spec.ts` enforces this; no
  Phase 7 UI change requires touching either side of that boundary, so it
  shouldn't be crossed incidentally while wiring new pages.
- **Never return an API key to the frontend** — `GET /api/ai/health` already
  follows this (boolean/detail string only); any new Settings-page route must
  follow the same pattern, never echoing `process.env.OPENAI_API_KEY` etc.
  back in a response body.

## 7. Summary for the redesign

The backend is **already far ahead of the frontend** — nearly every Phase
7 page has a real, correctly-scoped API route to build against today
(§3), with only five small, additive gaps (§4), none requiring a schema
change. The actual Phase 7 work is almost entirely: (a) a real design
system and routed-page shell (today there is none), and (b) building
UI that does justice to data the backend has been computing and
persisting since Phase 3–6 but has only ever been shown through a single
flat page's worth of compact panels.
