# Frontend Architecture — Phase 7

The Phase 7 app shell (`app/(shell)/`) is a **new, additive route tree**, not
a rewrite of the Phase 2–6 workspace (`app/app/`) — both coexist. `/` is the
unchanged static landing page (`public/landing/index.html`, rewritten in
`next.config.ts`); `/app` is the original single-page workspace built in
Phases 2–6; `/overview`, `/jobs`, `/jobs/add`, `/jobs/[id]`, `/applications`,
`/review`, `/review/[id]`, `/resume`, `/browser`, `/analytics`, `/profile`,
`/settings` are the 12 new Phase 7 pages, each under the shared
`app/(shell)/layout.tsx` shell. **No Prisma model/schema, workflow
transition, or approval/execution/reconciliation rule changed for Phase
7** — nearly every page calls an API route the legacy workspace already
used (see `docs/APPROVAL_ARCHITECTURE.md`, `docs/SUBMISSION_ENGINE.md`, etc.
for what those routes enforce); **5 new, thin, read-only (or revoke-only)
routes** were added only where no read surface existed yet (AI analytics
aggregation, browser telemetry summary, profile version history, approved-
answer memory list/revoke) — each wraps existing or newly-added pure query
functions, adding no new mutation path or safety check. Full list:
`docs/PHASE_7_REPORT.md` §2.

Known gap, not fixed this phase: the landing page's two CTAs
(`public/landing/index.html`) still link to `/app`, not `/overview` — nobody
reaches the new shell from the marketing page without typing the URL. Flagged
here rather than silently left for a future phase to rediscover.

## App shell (`app/(shell)/layout.tsx`)

```
<DemoBanner />                      — only rendered once Demo Mode is enabled
<Sidebar />  <Topbar />  <main>{children}</main>
<CommandPalette />                  — portal, opened by Cmd/Ctrl+K from anywhere
```

- **`components/shell/sidebar.tsx`** — `NAV_ITEMS` (`components/shell/nav-
  config.ts`) is the single source of truth for the 10 primary nav entries
  (Add Jobs and Job Detail/Review Detail are reached via links, not their own
  nav row). `getActiveNavItem()` picks the longest-prefix match so `/jobs/add`
  never also lights up `/jobs`'s "Job Workspace" entry — a real bug found and
  fixed during Phase 7 (now covered by
  `tests/frontend/shell-navigation.spec.ts`). Collapse state persists in
  `localStorage` (`applypilot:sidebar-collapsed`). The "Review Center" item's
  badge count and the footer health dot both come from
  `components/shell/use-system-status.ts`, a 20-second poll of
  `/api/tracker?state=READY_FOR_REVIEW&pageSize=1` + `/api/ready` — **routed
  through `useApiFetch()`, not raw `fetch()`**, a real Demo Mode isolation bug
  found and fixed during this phase (see `docs/DEMO_MODE.md`).
- **`components/shell/topbar.tsx`** — breadcrumbs (derived from the current
  route segment via `NAV_ITEMS`), a search button that opens the command
  palette, a notification bell populated from `/api/ready`'s
  `recentFailures`/`recentWorkflowTransitions` (same Demo Mode fix applied
  here), the dark/light `ThemeToggle`, and a profile menu.
- **`components/shell/command-palette.tsx`** — a `cmdk`-backed (`components/
  ui/command.tsx`) global command palette: navigate to any of the 10 nav
  destinations, or jump straight to a specific job's detail/review page by
  typing its title. Opened via the topbar's Search button, `Cmd/Ctrl+K`
  anywhere in the shell, or programmatically via the exported
  `openCommandPalette()`.
- **`components/shell/mobile-nav.tsx`** — a `Sheet`-based slide-in drawer
  replacing the sidebar below the `md` breakpoint; renders the same
  `NAV_ITEMS`.
- **`components/shell/breadcrumbs.tsx`** / **`page-header.tsx`** — every page
  starts with a `<PageHeader title=".." description=".." actions={..} />` for
  a consistent title/description/primary-actions row.

## Pages (`app/(shell)/*/page.tsx`)

| Route | Purpose | Key components |
|---|---|---|
| `/overview` | Dashboard: pipeline funnel, activity-over-time chart, AI cost/budget tiles, range-picker (today/7d/30d) | `metric-card`, `chart` (Bar/Line/Donut), `Tabs` range picker |
| `/jobs` | Job Workspace: searchable/filterable table + grid view toggle, bulk selection | `data-table`, `job-card`, `job-filters-bar`, `compatibility-indicator` |
| `/jobs/add` | Manual URL paste (up to 10) or CSV import with a preview step before confirming | `csv-drop-zone`, per-row progress |
| `/jobs/[id]` | Job detail: Overview / Match Intelligence / Resume & Cover Letter / Browser Inspection tabs | `match-breakdown`, `tailor-summary-card`, `inspection-panel`, `screening-preview-table` |
| `/applications` | Application Tracker: Kanban (drag-and-drop, mutates state only on drop-to-Cancelled with a confirm dialog) + table view toggle, detail drawer | `kanban-board/-column/-card`, `tracker-table-columns`, `application-detail-sheet` |
| `/review` | Review Center list: Needs reconciliation / Ready for review / Approved—awaiting execution sections | `ReconciliationPanel` list |
| `/review/[id]` | Review detail: frozen snapshot, approval panel (grant/execute/revoke), reconciliation panel | `review-summary`, `approval-panel`, `reconciliation-panel`, `mode-picker` |
| `/resume` | Resume Studio: split-screen original/tailored diff, evidence chips, version selector, PDF preview, cover-letter viewer | `change-diff`, `evidence-chip`, `highlighted-text` |
| `/browser` | Browser Monitor: isolated inspection session list/status | `inspection-session-card`, `field-category-badge` |
| `/analytics` | AI Analytics: provider/model health, cost summary, usage breakdown, mock-provider-only disclosure banner | `metric-card`, `chart`, range-picker `Tabs` |
| `/profile` | Candidate Profile: editable preferences, profile-version history, approved-answer memory list | `completeness-ring`, `resume-sections` |
| `/settings` | Queue health, AI provider config display, live-submission kill-switch status (read-only) | — |

## Demo Mode (`lib/demo/`, `components/demo/`)

Full detail in `docs/DEMO_MODE.md`. In one sentence: every page calls
`useApiFetch()` instead of `fetch()` directly; when Demo Mode is enabled
(`localStorage["applypilot:demo-mode"]`), that hook routes every call through
`lib/demo/router.ts`'s `demoFetch()`, a pure client-side function that never
issues a real network request and serves a seeded, mutable, in-memory
20-job dataset instead.

## Real-time-ish updates

There is no WebSocket/SSE channel — background state changes are surfaced by
short-interval polling, scoped tightly enough that it never substitutes for
an actual push mechanism:

- `useSystemStatus()` (sidebar badge + health dot, topbar notification bell):
  20s poll, described above.
- Per-page data (job list, tracker, review list) re-fetches on navigation and
  after any mutating action (`onChanged`/`load()` callback passed into every
  panel component) — not on a timer, since the mutation that would change it
  always goes through the same page.

## Accessibility and visual verification

See `docs/ACCESSIBILITY.md` (axe-core WCAG 2A/2AA methodology, every finding
and fix) and `docs/VISUAL_QA.md` (the screenshot-based manual verification
pass, real defects found and fixed, honest false-alarms log).

## Tests (`tests/frontend/`)

A second, separate Playwright config (`playwright.frontend.config.ts`) drives
a real browser against a running `npm run dev` server — deliberately **not**
part of `npm run check`/`npm test`, and the main `playwright.config.ts` has a
`testIgnore: "**/frontend/**"` so the two suites never collide (`npm test`
auto-discovering these 29 browser-driven tests under the isolated-DB config
was a real regression caught and fixed this phase). See
`docs/TESTING_STRATEGY.md` for why this is a separate command rather than
folded into the existing fast feedback loop, and for what each spec file
covers.
