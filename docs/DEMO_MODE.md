# Demo Mode — Phase 7

A fully synthetic, client-side-only demonstration mode for the Phase 7 app
shell, built so the product can be shown end-to-end (dashboard through
review/approval/tracker/analytics) **without an `OPENAI_API_KEY`, without
Postgres/Redis running, and without ever contacting a real employer site or
LLM provider** — a portfolio-presentation requirement, not a feature for real
candidate use.

## How it's enabled

**Settings → Demo Mode card** (`app/(shell)/settings/page.tsx`) has an "Enter
Demo Mode" / "Exit Demo Mode" toggle and a "Reset demo data" button. Enabling
sets `localStorage["applypilot:demo-mode"] = "1"`
(`components/demo/demo-mode-provider.tsx`); this is read once per page
load, so a reload is needed to pick up a change made in another tab, but
within one tab `enable()`/`disable()` update state immediately. While active,
`components/demo/demo-banner.tsx` renders a fixed banner at the top of every
shell page (`"Demo Mode — synthetic candidate, jobs and activity only. No
real employer, LLM provider, or database is touched."` on wide viewports; a
shorter "Demo Mode — synthetic data only" below the `sm` breakpoint) so it is
never ambiguous whether what's on screen is real.

## How it works: `useApiFetch()` is the only data-access path

Every Phase 7 page/component calls `useApiFetch()`
(`components/demo/use-api-fetch.ts`) instead of `fetch()` directly:

```ts
const apiFetch = useApiFetch();
const res = await apiFetch(`/api/jobs/${jobId}/review`, { cache: "no-store" });
```

- `enabled === false` (default): `apiFetch` is a thin passthrough to the real
  `fetch()` — a normal session behaves exactly as it did before Phase 7.
- `enabled === true`: `apiFetch` routes the call to `lib/demo/router.ts`'s
  `demoFetch()`, a pure, synchronous-shaped function that **never issues a
  real network request at all** — no XHR/fetch leaves the page — and instead
  pattern-matches the method+path and returns a synthesized `Response`
  object from `lib/demo/dataset.ts`/`details.ts`/`system.ts`.
- Before `demo-mode-provider`'s first effect has read `localStorage`
  (`ready === false`), `apiFetch` returns a promise that never resolves —
  deliberately, so a page's data-loading `useEffect` (which already depends
  on the hook's identity) just waits and re-fires once automatically, rather
  than racing a real fetch against the real backend for one tick before the
  demo/real decision is known.

**A real, previously-undetected isolation gap was found and fixed during this
phase**: two hooks (`components/shell/use-system-status.ts`, the sidebar
badge/health indicator, and `components/shell/topbar.tsx`, the notification
bell) called `fetch()` directly instead of `useApiFetch()`. In Demo Mode this
meant the sidebar's "Review Center" badge count and the topbar's failure
notifications silently reflected the **real** local Postgres database's
state, inconsistent with every other page rendering the synthetic demo
dataset — confirmed empirically (the sidebar badge showed the real dev
database's pending-review count, not the demo dataset's 4). Fixed by routing
both through `useApiFetch()`; a regression test
(`tests/frontend/shell-navigation.spec.ts`, "no page issues a real `/api/*`
network request while Demo Mode is active") now asserts zero real `/api/*`
requests are observed across all 12 shell pages with Demo Mode enabled, so
this class of bug can't silently reappear.

## The dataset (`lib/demo/dataset.ts`)

- A seeded `mulberry32` PRNG (not `Math.random()`) makes every run's job
  titles/companies/scores/dates deterministic and reproducible — screenshots
  taken days apart show the same data.
- 20 `DEMO_JOBS` across the six supported ATS platforms (greenhouse, lever,
  ashby, workday, smartrecruiters, generic).
- `DEMO_APPLICATIONS`: one per job, spread across a `STATE_PLAN` covering all
  14 `WorkflowState` values the real `lib/workflow/engine.ts` defines
  (`IMPORTED` through `CANCELLED`), so every page's empty/loading/error/
  populated states and the tracker's full Kanban board have real-looking
  content to render, not three jobs repeated.
- One synthetic candidate, **Jordan Rivera** (`jordan.rivera@example.com`) —
  a fictional identity, never the real candidate's own profile data.

## The mutable overlay (`lib/demo/store.ts`)

A demo session needs to feel interactive (grant an approval, cancel an
application, resolve a reconciliation) without a real database. `store.ts`
holds a module-scope, in-memory `Map` overlay on top of the static dataset:
`patchDemoApplication()` writes into it, `getDemoApplications()` /
`findDemoApplication()` always merge the overlay over the base record so
every consumer sees the latest state. This overlay is **tab-local and
intentionally non-durable** — a hard reload or "Reset demo data" clears it
back to `STATE_PLAN`'s starting point, by design (there is nothing to migrate
or persist; a demo should always be restartable from a known-good state).

`findDemoApplication()` was originally defined in `lib/demo/dataset.ts`,
reading the static array directly and **bypassing the overlay entirely** — a
real bug found during the final walkthrough verification: granting approval
in the Review Center updated the overlay correctly, but the panel never
advanced past the "Grant approval" form because the very next read still saw
the un-patched state. Fixed by moving the function into `store.ts` as an
overlay-aware lookup; verified with a Playwright script driving the full
grant → execute → consumed and grant → revoke → re-grant lifecycles.

`lib/demo/router.ts`'s `demoFetch()` pattern-matches every route the Phase 7
UI calls — job CRUD/match/tailor/screening/inspect, review/approve/execute/
cancel, reconciliation, tracker, AI health/cost/analytics, browser telemetry,
profile/resume. **`POST /api/jobs/import` is a deliberate no-op**: it always
returns `decision: "duplicate"` with the reason "Demo Mode uses a fixed,
pre-seeded set of 20 jobs — imports are previewed but never create new demo
jobs." — the Add Jobs flow is fully exercisable (paste/CSV preview, per-row
validation) but never grows the dataset, keeping every other page's
expectations (20 jobs, specific IDs) stable.

## What Demo Mode deliberately does not do

- No API key of any kind is read, sent, or required.
- No network request reaches a real employer site, ATS, or LLM provider —
  `demoFetch()` never calls `fetch()`/`page.goto()`/anything with I/O.
- No write reaches Postgres or Redis — the real backend process isn't even
  required to be running for Demo Mode pages to work (confirmed:
  `playwright.frontend.config.ts` has no database dependency at all).
- `ExecutionMode.live` is not offered in the demo mode picker either — the
  real backend's four independent rejections of `live` have no demo-mode
  analog to bypass, since Demo Mode never reaches the real backend.
