# Design System — Phase 7

An original, semantic design token set and a 33-component primitive library
(`components/ui/`), built for the Phase 7 frontend redesign (`app/(shell)/`,
`components/jobs|resume|tracker|review|browser|profile|shell|demo/`). It does
not copy any existing product's visual identity, color system or component
API — it is a from-scratch token/primitive set, assembled on top of
[Radix UI](https://www.radix-ui.com/) primitives (unstyled, accessible
interaction behavior only) and [Tailwind CSS](https://tailwindcss.com/)
(utility classes consuming the tokens below), in the same spirit as
[shadcn/ui](https://ui.shadcn.com/)'s compose-your-own-copy-pasted-components
pattern, but with its own palette, spacing rhythm and component surface.

See `docs/FRONTEND_ARCHITECTURE.md` for how these primitives compose into
pages, `docs/ACCESSIBILITY.md` for the WCAG verification methodology behind
every token below, and `docs/VISUAL_QA.md` for the screenshot-based visual
verification process.

## Tokens (`app/globals.css`, `tailwind.config.ts`)

All color is HSL CSS custom properties on `:root` (light) and `.dark` (dark,
toggled by `next-themes` setting the `dark` class on `<html>`), each exposed
as a Tailwind color (`bg-background`, `text-foreground`, `border-border`,
etc.) through `tailwind.config.ts`'s `theme.extend.colors`. Components never
reference a raw hex value or a stock Tailwind palette name (`bg-purple-600`,
`text-gray-400`) — only semantic names, so retheming is a token edit, not a
grep-and-replace across every component.

Token groups: `background`/`foreground`/`surface`/`card`/`popover` (surface
hierarchy), `muted`/`border`/`input`/`ring` (structure), `primary`/`secondary`/
`accent` (brand), `success`/`warning`/`destructive`/`info` (semantic status),
`sidebar-*` (a separate, slightly-recessed surface group for the app shell's
navigation rail), `chart-1..6` (a 6-color categorical palette distinct from
the semantic colors, so a chart series is never confused with a status badge).
Non-color tokens: `--radius` (a single base radius, 4 derived Tailwind sizes:
`sm`/`md`/`lg`/`xl`), `--shadow-{sm,md,lg}`, `--duration-{fast,base,slow}` +
`--ease-out` (a shared easing curve for the handful of `transition-*`
utilities used, mostly hover/focus states and the `enter` keyframe), and the
`sans/serif` font pair (`--font-sans` or Inter is the UI typeface throughout;
`--font-serif` is reserved for the dashboard's large stat numbers only, via
the `.serif` utility class — an intentional, restrained accent, not used in
body text or data-table cells).

### The `-text` token split

A single semantic color cannot serve two opposite jobs at once: a **solid-fill
background behind white text** (a destructive button, a status badge icon)
needs to be *dark enough* that white clears WCAG AA's 4.5:1 text-contrast
floor, while the same hue used as **literal inline text color** on a light or
near-black surface needs to be *light or dark enough in the other direction*
to clear 4.5:1 against the page's own background. Tuning one value to satisfy
both pulls it in opposite directions and one caller always loses.

Phase 7 resolves this with a parallel set of `-text` tokens —
`--primary-text`, `--success-text`, `--warning-text`, `--destructive-text`,
`--info-text` — registered in `tailwind.config.ts` as `primary.text`,
`success.text`, etc., yielding `text-primary-text`, `text-success-text`,
`text-warning-text`, `text-destructive-text`, `text-info-text` utility
classes. Rule of thumb, enforced by convention (not a lint rule) across every
component in `components/`:

- **Solid-fill button/badge background, white/foreground text on top** → use
  the base token (`bg-destructive text-destructive-foreground`).
- **The same color as literal, readable inline text or a badge's text-on-tint
  background** (`bg-destructive/10 text-destructive-text`) → use the `-text`
  variant.
- **An `aria-hidden` icon with no visible text sibling, or a decorative
  element judged only against WCAG 1.4.11's 3:1 non-text floor** (a
  `ProgressRing`/donut-chart stroke, a status dot) → the base token is
  correct and does *not* need the `-text` variant; forcing it onto the
  lighter/darker `-text` value would only move the non-issue around.

Every token's exact lightness value was derived with a throwaway Node script
implementing the WCAG relative-luminance and contrast-ratio formulas (gamma
correction included), never guessed — see `docs/ACCESSIBILITY.md` for the
methodology and the full list of values changed and why. The single highest-
leverage fix was `--muted-foreground` (light theme): `46%` lightness gave
only 4.39:1 against `--muted`, just under the 4.5:1 floor, and this one token
backs `text-muted-foreground` on `bg-muted` across nearly every page (avatar
fallback badges, model-name chips, inactive tab triggers) — darkening it to
`43%` cleared essentially every light-theme contrast finding in the first
re-scan.

## Component inventory (`components/ui/`, 33 files)

Primitives (Radix-backed, unstyled behavior + Phase 7 styling):
`alert-dialog`, `avatar`, `checkbox`, `command` (the `cmdk`-based command-
palette list), `dialog`, `dropdown-menu`, `popover`, `radio-group`, `scroll-
area`, `select`, `separator`, `sheet` (slide-in panel, used for detail
drawers), `switch`, `tabs`, `tooltip`.

Form/content primitives (no Radix dependency): `button`, `input`, `label`,
`textarea`, `table`.

Data-display primitives built for this app, not copied from a component
library: `badge` (6 variants incl. `success`/`warning`/`destructive`/`info`),
`status-badge` (`ExecutionModeBadge`, workflow-state badges — maps a backend
enum value to a fixed label+variant, one source of truth so no two pages
describe the same state differently), `metric-card` (dashboard KPI tile with
an optional trend indicator), `progress` / `progress-ring` (linear and
circular progress — `progress-ring`'s `colorClassName` prop colors only the
SVG stroke, a non-text element, and is never used for text), `card`, `chart`
(`BarChart`/`LineChart`/`DonutChart` thin wrappers around Recharts — see
"Chart fixes" below), `data-table` (TanStack Table wrapper: sorting, column
visibility, row click), `avatar` fallback initials.

Feedback/state primitives: `skeleton` (loading placeholders, one per content
shape — card/row/text line — never a generic spinner-only state), `empty-
state` (icon + heading + description + optional action, used whenever a list
or panel has zero items for a reason that isn't an error), `error-state`
(icon + description + retry action, used whenever a fetch fails), `confirm-
dialog` (a single reusable destructive-action confirmation wrapping
`alert-dialog`, used by every "Cancel application" / "Revoke approval" /
"Delete" action in the app so confirmation copy and behavior stay
consistent), `sonner` (toast notifications).

### Chart-primitive fixes

Two real rendering defects were found and fixed in `components/ui/chart.tsx`
while visually verifying the Overview dashboard (see `docs/VISUAL_QA.md`):

- **`BarChart`** rendered a single-category bar as a giant solid block filling
  the entire plot width. Fixed with `maxBarSize={48}` on the `<Bar>` element.
- **`DonutChart`** squeezed its pie into a tiny arc once a dataset had more
  than ~6 categories, because Recharts' own `<Legend>` competed with the
  `<Pie>` for the same fixed-height container. Fixed by removing the internal
  `<Legend>` entirely and rendering a custom `<ul>` flex-wrap legend **below
  and outside** the chart's fixed-height box, so the legend can wrap onto as
  many lines as it needs without shrinking the pie.

## Usage rules

- Reference semantic Tailwind color classes only (`bg-card`,
  `text-muted-foreground`, `border-border`) — never a raw hex value or a
  stock Tailwind palette color (`text-gray-500`, `bg-purple-600`).
- Follow the `-text` split above for any new color usage; when uncertain,
  check it with the same luminance/contrast method `docs/ACCESSIBILITY.md`
  documents rather than guessing.
- `--legacy-*` tokens (`app/globals.css`, deliberately not theme-reactive)
  exist only so the still-untouched legacy `/app` workspace
  (`app/app/_components/ui.tsx`) keeps rendering exactly as it did before
  Phase 7, regardless of the new dark/light toggle. Do not add new usages —
  tracked to zero in `docs/UI_AUDIT.md`.
- New components go in `components/ui/` only if they are generic,
  content-agnostic primitives reusable across more than one feature area;
  anything specific to one page's domain data belongs in that feature's own
  `components/<feature>/` directory (`components/jobs/`, `components/resume/`,
  etc.), composed from `components/ui/` primitives rather than duplicating
  them.
