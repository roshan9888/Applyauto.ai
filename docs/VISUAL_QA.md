# Visual QA — Phase 7

Real browser renders, inspected and compared, not inferred from reading
component code. Every defect below was found by looking at or measuring an
actual screenshot/DOM, and every fix was re-verified the same way before
being considered done.

## Screenshots (`docs/screenshots/`)

48 PNGs: 12 shell pages × 2 viewports (desktop 1440×900, mobile 390×844,
`isMobile`/`hasTouch`) × 2 color schemes (light, dark), under
`docs/screenshots/{desktop,mobile}/{light,dark}/<page>.png`. Each was
captured with Demo Mode pre-enabled (`addInitScript` setting
`localStorage["applypilot:demo-mode"]`) via a throwaway Playwright script
against a real `npm run dev` server, not a mock renderer. (The six
`docs/screenshots/*.png` files directly under `docs/screenshots/` — e.g.
`01-landing.png` — predate Phase 7 and belong to the legacy `/app` workspace;
left untouched.)

## Real defects found and fixed

1. **`BarChart` single-category bar ballooning** (Overview dashboard) — a bar
   chart with only one category rendered as a giant solid block filling the
   whole plot area. Fixed with `maxBarSize={48}` on `components/ui/chart.tsx`'s
   `<Bar>`. Confirmed with a before/after screenshot.
2. **`DonutChart` legend squeezing the pie** (Overview dashboard) — a
   14-category donut's `<Pie>` was squeezed into a thin arc because
   Recharts' own `<Legend>` competed for the same fixed-height box. Fixed by
   moving the legend into a custom `<ul>` rendered outside that box. Confirmed
   with a before/after screenshot.
3. **Overview "activity over time" chart showing one spike then nothing** —
   `lib/demo/dataset.ts`'s date generator used
   `daysAgo(Math.max(0, 14 - i))`, which clamped at 0 for 6 of the 20 demo
   jobs, clustering all their activity timestamps onto a single day. Fixed
   with a linear spread (`Math.round(((n - 1 - i) / (n - 1)) * 18)`) across
   `lastActivity`/`preparedAt`/`reviewedAt`.
4. **Review Center's `ApprovalPanel` stuck on "Grant approval" for an
   already-submitted application** — `validity === "consumed"` fell through
   to the same branch as "no approval yet," showing a grant form that would
   always fail against the backend. Added a dedicated informational state
   ("This approval was already consumed… see the Application Tracker") for
   `consumed`, checked before the `valid` branch.
5. **Demo Mode banner overflowing at mobile width** — found by a genuine
   mobile screenshot (not a visual guess): the banner's fixed `h-9` (36px)
   didn't accommodate wrapped text at 390px, and DOM measurement confirmed
   `scrollHeight` (74px) exceeded the container's fixed `height` (36px) — a
   real, not perceived, overflow. Fixed with `min-h-9` + `flex-wrap` plus a
   responsive short-form message (`hidden sm:inline` / `sm:hidden` pair).
   Re-verified: `height === scrollHeight` at both 390px and 700px post-fix.
6. **`findDemoApplication()` bypassing the Demo Mode overlay** (not purely
   visual, but found during the final click-through walkthrough rather than
   by reading code) — granting approval never visibly advanced the Review
   Center panel past the "Grant approval" form. Root-caused and fixed; see
   `docs/DEMO_MODE.md` for detail.
7. **Sidebar badge/notification bell silently reading the real backend in
   Demo Mode** — also found during the walkthrough, not a rendering defect
   per se but a visual-consistency one (a demo session's own sidebar
   disagreeing with every other page about how many applications needed
   review). See `docs/DEMO_MODE.md`.

## Investigated and ruled out (false alarms)

Documented because ruling something out is as valuable as confirming a bug —
these are **not** present and should not be "fixed" again:

- **AI Analytics warning banner "looked clipped" in an early screenshot.**
  DOM measurement (`getBoundingClientRect().height` vs. `scrollHeight`)
  showed the box was exactly as tall as its content — nothing was clipped.
  The actual, separate issue was low text contrast making it hard to read at
  a glance, which was independently real and fixed (see
  `docs/ACCESSIBILITY.md`), but the "clipping" diagnosis itself was wrong.
- **Resume Studio's version-select `button-name` axe violation** was very
  likely a page-load-timing artifact (axe ran before `selectedId` populated
  the trigger's visible text in one scan), not a persistent bug — the live
  DOM always shows text once loaded. A defensive `aria-label` was added
  anyway (see `docs/ACCESSIBILITY.md`), but this was not treated as proof of
  a real rendering bug.
- **Applications Kanban's horizontal scroll** — confirmed intentional (a
  7-column board wider than the viewport, inside its own scroll container,
  with zero document-level overflow measured at mobile width) rather than an
  overflow bug.

## Final product walkthrough

A full Playwright script drove one continuous session through: Dashboard →
Add Job (paste URL + Preview) → Job Workspace → Job Analysis (Match
Intelligence tab) → Resume & Cover Letter tab → Browser Inspection (ran
Inspect, confirmed a Missing Information section renders) → Review Center →
Review Detail → Grant Approval (simulated mode) → Execute → Application
Tracker → AI Analytics — all against Demo Mode's synthetic dataset, zero real
API keys or network calls. Result: **zero console errors, zero page errors,
zero HTTP 4xx/5xx responses** across the entire flow (confirmed by the
script's own error-collection array, printed empty at the end), and the two
real bugs above (items 6–7) were found and fixed as a direct result of
running this walkthrough rather than only reading code.

## Mobile-specific checks

Beyond the 24 mobile screenshots: a scripted document-level horizontal-
overflow check (`document.documentElement.scrollWidth -
document.documentElement.clientWidth`) across all 12 pages at 390px width
reported **0px overflow on every page** — no unintended horizontal scroll
anywhere outside the Kanban board's own intentionally-scrollable container.
