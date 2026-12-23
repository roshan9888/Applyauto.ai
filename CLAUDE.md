# CLAUDE.md — ApplyPilot AI

Context and rules for anyone (human or Claude) working in this repository.

## What this is

ApplyPilot AI is a downstream rework of [Roleflow](https://github.com/Deveshu04/roleflow)
(forked at `efa5757`, upstream remote, branch `applypilot-development`), a single-user
Next.js app that parses a resume, finds/matches jobs and drives a real Chrome profile
through Playwright to fill out job applications.

The product requirement for ApplyPilot is narrower and stricter than upstream Roleflow:
**a review tool that fills forms for a human to approve, never an autonomous job-search
or auto-submit bot.** See `docs/` for the full review packet:

- `docs/PRODUCT_REQUIREMENTS.md` — binding rules + acceptance criteria (R1–R8)
- `docs/ARCHITECTURE.md` — what upstream does vs. the proposed ApplyPilot architecture
- `docs/DATABASE_DESIGN.md` — proposed Postgres/Prisma schema and state machine
- `docs/SECURITY.md` — findings S1–S5 + dependency audit
- `docs/TESTING_STRATEGY.md` — required test gates T1–T9
- `docs/IMPLEMENTATION_PLAN.md` — proposed 8-week sequence (Weeks 1–3 complete; see
  `docs/PHASE_2_REPORT.md` and `docs/PHASE_3_REPORT.md`)

## Mandatory rules (non-negotiable, not configurable)

1. **Only process manually supplied job URLs.** No automatic job discovery, no job
   board search, no "suggested jobs," no model-chosen destinations.
2. **Every final submission requires explicit human approval** for that exact
   application and version. Starting a batch, answering a question, resuming a
   session, or a previous approval grants no submission authority.
3. Never fabricate resume/profile information. Unsupported claims must block
   readiness, not get silently filled in.
4. Preserve the original MIT license and upstream attribution (`LICENSE`,
   copyright Deveshu Pathak).
5. Never submit a real job application during development — simulated/fixture
   employers only, even in manual testing.
6. Never expose API keys or personal data (don't log them, don't commit `.env.local`,
   don't widen `data/`'s gitignore).
7. Do not push to GitHub, open PRs, or otherwise publish without the user's
   explicit, per-action permission.

**As of Phase 2 (2026-12-23), the upstream code that violated rules 1 and 2 has been
removed**, not flagged off: job discovery, Autopilot and `autoSubmit` no longer exist
anywhere in the codebase (see "Phase 2 — scope violations resolved" below). The only
way a job enters the system is through the manual import ingestion service
(`lib/jobs/ingest.ts`), and every submission still requires a fresh, in-run approval
from `lib/agent/runner.ts`.

**As of Phase 3 (2026-12-23), persistence moved from JSON files to PostgreSQL**
(see "Phase 3 — production backend infrastructure" below). Every Phase 2 safety
control above is unchanged and still enforced by its original tests. A second,
independent kill switch now also holds back the actual final submit click
regardless of approval: `config.liveSubmissionEnabled()` (env
`LIVE_SUBMISSION_ENABLED`, default `false`), checked in `lib/agent/runner.ts`
strictly after the approval gate, pending the verified-receipt dispatch model
(Phase 5/6 scope).

## Repo layout

```
app/
  api/            route handlers (see below)
  app/             workspace UI (React client), polls the API
lib/
  ai.ts            OpenAI client + structured() helper (no web-search tool — see below)
  config.ts        env-driven settings (model, data dir, browser channel, caps, live-submission flag)
  db.ts            runtime PrismaClient (@prisma/adapter-pg driver adapter)
  owner.ts         getCurrentOwnerId() — single bootstrapped local user, schema-ready for real auth
  log.ts           redacted structured pino logger
  health.ts        readiness checks (DB/Redis connectivity, queue depth, worker health)
  store.ts         Postgres-backed persistence (same function names/signatures as Phase 1/2)
  url-safety.ts    public-address guard (blocks private/loopback/metadata targets)
  request-guard.ts localhost + same-origin check used by proxy.ts
  repo/            applications.ts (acceptImportedJob, crash recovery), profile.ts (versioning/facts)
  workflow/        engine.ts — typed DB-backed state machine, optimistic concurrency, audit trail
  queue/           connection.ts, queues.ts, outbox.ts, handlers.ts, worker.ts, cancel.ts (BullMQ)
  jobs/            ats.ts (Greenhouse/Lever/Ashby + generic-page extraction), ingest.ts
                   (manual import orchestration + dedup + ledger), url.ts (normalize/validate),
                   csv.ts (CSV preview parser), match.ts, details.ts, http.ts
  resume/          parse.ts (mammoth/unpdf), tailor.ts, render.ts, service.ts, schema.ts
  agent/           browser.ts, snapshot.ts, actions.ts, prompts.ts, runner.ts
prisma/            schema.prisma, migrations/, prisma.config.ts, seed.ts
scripts/           migrate-json-to-postgres.ts — one-time JSON→Postgres migration
public/landing/    static marketing page (not yet updated for Phase 2/3 — see
                   docs/PHASE_2_REPORT.md's follow-ups)
tests/             Playwright tests: form-filling engine, url-safety, manual import, approval gate,
                   database, workflow, queue, resilience, migration
video/             separate Remotion project (demo video), own package.json/lockfile — not
                   part of the main app's dependency graph or CI; out of scope for this audit
docs/              the six review documents, SBOM/audit snapshots, docs/PHASE_2_REPORT.md,
                   docs/PHASE_3_REPORT.md, docs/LOCAL_DEVELOPMENT.md, docs/DATABASE_MIGRATION.md
docker-compose.yml, Dockerfile.worker   PostgreSQL, Redis and an opt-in worker container
```

Route handlers: `applications/*` (start/poll/reply to a browser-agent run, approval-gated),
`jobs/import` (batch manual URL ingestion), `jobs/import/preview` (CSV preview, no network),
`jobs/[id]`, `jobs/[id]/match`, `jobs/[id]/tailor`, `profile/*`, `resume/*`,
`browser` (screenshot/status), `health` (liveness), `ready` (readiness). There is no
`autopilot` or `jobs/search` route — removed.

## Phase 2 — scope violations resolved (2026-12-23)

`docs/SECURITY.md` findings S1 and S2 (both blockers) are fixed, not flagged off:

- **S1 — `autoSubmit` removed entirely.** No type, API parameter, UI control or runner
  branch named `autoSubmit` exists anywhere in the codebase. `app/api/applications/route.ts`
  explicitly rejects a caller that still sends `autoSubmit: true` (400, not silently ignored).
  `lib/agent/runner.ts`'s `ready_to_submit` handler always waits for `waitForUser` before a
  submit click. Approval is also invalidated mid-run: if `fill_fields` changes the form after
  approval but before the submit click lands, `ctl.approved` resets to `false` and the agent
  must ask again (see the `fill_fields` case in `runner.ts`).
- **S2 — job discovery removed entirely.** `lib/agent/autopilot.ts`, `lib/jobs/search.ts`,
  `lib/jobs/web.ts` (OpenAI web-search discovery), `lib/jobs/linkedin.ts` (LinkedIn scraping,
  both search and detail-fetch), the `/api/autopilot` and `/api/jobs/search` routes, and the
  `AutopilotPanel`/`SearchPanel` UI are all deleted. `lib/ai.ts`'s `webSearch()` helper is
  gone — nothing in the codebase gives the model a web-search or navigation tool. The only
  way a `Job` record is created is `lib/jobs/ingest.ts`'s `importJobRows()`, driven by
  URLs a candidate pasted or confirmed from a CSV preview, each one recorded in the
  `import_rows` ledger (`lib/store.ts`'s `appendImportRows`/`listImportRows`) with a
  decision of `accepted`, `duplicate` or `rejected` — the audit trail `docs/DATABASE_DESIGN.md`
  specifies for its `import_rows` table, built on the existing JSON-file store rather than
  Postgres (that migration is still Phase 3).
  **Decision:** LinkedIn was dropped as a job source entirely (not kept for manual-URL
  import), since the PRD's proposed adapters are Greenhouse, Lever and Ashby only, and
  LinkedIn's manual-detail fetch used the same signed-out scraping endpoint as its search —
  keeping half of it contradicted "remove LinkedIn job scraping." The "Connect LinkedIn"
  browser UI, `linkedInSignedIn()` and the LinkedIn-specific agent instructions were removed
  with it.

S3 (high — click classification) is **improved but still open**: the approval gate in
`runner.ts`'s `click` handler now requires either of two independent signals — `isSubmitLike()`
(label-text regex) **or** `isFormSubmitControl()` (a new DOM-structural check in
`lib/agent/snapshot.ts`/`lib/agent/actions.ts`: a native submit control, explicit or
implicit, inside a `<form>`) — so a mislabeled submit button no longer bypasses approval on
wording alone. This is not yet the verified-receipt model `docs/DATABASE_DESIGN.md`'s
`attempts`/reconciliation design calls for (Phase 5/6 work) — it narrows the gap, it doesn't
close it.

Things that are **already reasonably solid** and should be reused, not rewritten:
- `lib/url-safety.ts` / `lib/request-guard.ts` — resolve-DNS-before-fetch public-address
  checks, loopback+origin enforcement in the proxy. Matches S4's "local deployment is a
  reasonable assumption" conclusion.
- `lib/agent/actions.ts`'s form-filling engine (combobox/select/checkbox handling,
  constraint-validation-based `invalidFields`) — the Testing Strategy's T3/T4 fixtures
  exercise exactly this and it's unit-tested today (`tests/agent-engine.spec.ts`).
- The demographic-question block (`demographicBlock` in `actions.ts`) — enforces
  "decline to self-identify" in code, not just a prompt.

## Phase 3 — production backend infrastructure (2026-12-23)

Persistence moved from JSON files under `data/` to PostgreSQL (Prisma 7, a
`@prisma/adapter-pg` driver adapter), with Redis/BullMQ background processing
behind a transactional outbox, a typed DB-backed workflow state machine, and
Docker Compose for local infrastructure. Full detail in `docs/PHASE_3_REPORT.md`;
setup in `docs/LOCAL_DEVELOPMENT.md`; the JSON→Postgres migration path in
`docs/DATABASE_MIGRATION.md`.

- **`lib/store.ts`'s public API is unchanged** — every exported function keeps
  its Phase 1/2 name and signature, now backed by Prisma. No route handler or
  UI code needed to change.
- **The cross-process duplicate-import race is now a real database guarantee**
  (`lib/repo/applications.ts`'s `acceptImportedJob`, one transaction, catches
  the Postgres unique-constraint violation), replacing Phase 2's in-process
  `importLock`, which `docs/PHASE_2_REPORT.md` explicitly flagged as
  insufficient for this.
- **`Job.id` is still the deterministic Phase 1/2 string id**, not a
  surrogate UUID — a known, documented, tested limitation
  (`tests/database.spec.ts`): two different owners cannot both hold a `Job`
  row for the identical external posting today. Out of scope for this app's
  single-local-candidate target; would need a surrogate-key migration for
  real multi-tenancy.
- **A typed, DB-backed workflow state machine** (`lib/workflow/engine.ts`)
  now tracks every application through 14 states with optimistic concurrency
  and an append-only audit trail, and recovers from a worker crash or app
  restart (`recoverIfOrphaned` — an orphaned active state becomes `FAILED`;
  an orphaned `SUBMITTING` becomes `UNKNOWN`, never silently replayed).
- **`CandidateProfile` is the live, editable master profile** (unchanged
  behavior, same shape as the old JSON `Profile`); `ProfileVersion` + `Fact`
  are immutable, evidenced snapshots taken from it on demand
  (`lib/repo/profile.ts`). Not yet wired into matching/tailoring — that's
  Phase 4.
- **No automatic retry of application submissions.** BullMQ's retry/backoff/
  dead-letter machinery applies only to the 4 background queues (ingestion,
  extraction, resume parsing, document preparation) — there is no queue or
  retry policy for the browser agent's submission step, which remains a
  foreground, approval-gated, one-shot run exactly as in Phase 2.
- **A second, independent kill switch holds back live submission regardless
  of approval**: `config.liveSubmissionEnabled()` (env
  `LIVE_SUBMISSION_ENABLED`, default `false`), checked in both of
  `lib/agent/runner.ts`'s final-click paths, strictly after the existing
  approval mechanics. Do not flip this on, and do not make it default `true`,
  until the verified-receipt dispatch model (Phase 5/6) exists.
- `npm audit --json` reports 4 high-severity findings, all confirmed
  unreachable (solely inside the `prisma` devDependency CLI tool's own
  transitive tree — `effect`/`mysql2`, both fixed only by a Prisma 8 major
  bump that breaks this app's self-hosted migration workflow; see
  `docs/PHASE_3_REPORT.md` §5–6 and the Phase 3 dependency note below).

## Dependency / security status (Phase 2, 2026-12-23)

- Node `v24.17.0`, npm `12.0.1` — satisfies the `engines.node >=20.9.0` constraint.
- `npm ci --ignore-scripts` → `npm audit fix` (no `--force`) applied: all 17 of 18
  advisories resolved within existing semver ranges, including the **critical** Next.js
  RCE pair (GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr, fixed by the in-range bump to
  `next@16.5.3`) and the high-severity `domutils`/`css-select` ReDoS/CPU-exhaustion chain
  reachable through `node-html-parser`, which is on the untrusted-HTML path for
  candidate-supplied job postings (`lib/jobs/ats.ts`).
- **Resolved in Phase 2:** `zod` was bumped `3.25.76 → 4.6.7`, closing GHSA-mrhx-c7xc-m3w5
  (memory exhaustion on oversized constrained collections) — the last open finding from
  Phase 1. Verified both statically (`npm run typecheck`/`build`/`test` all pass) and at
  runtime (`openai/helpers/zod`'s `zodTextFormat` produces an identical JSON-schema shape
  under v4, and `schema.parse()`/validation-rejection behavior is unchanged) before
  trusting it — all current schemas (`lib/resume/schema.ts`, `lib/jobs/match.ts`,
  `lib/jobs/ats.ts`) use only `z.object/string/array/number().int().min().max()/.describe()`,
  none of the APIs that actually changed between v3 and v4. `npm audit --json` now
  reports **zero vulnerabilities at every severity** (`docs/sbom/npm-audit-2026-12-23.json`).
  An SBOM was generated with `npm sbom --sbom-format cyclonedx`
  (`docs/sbom/sbom-2026-12-23.cyclonedx.json`, 420 components, full tree).
- Two packages needed install-script approval (`npm install-scripts approve`), both
  reviewed and legitimate: `fsevents` (native macOS file-watcher binding, via
  `tailwindcss → chokidar`) and `unrs-resolver` (native resolver binary, via
  `eslint-config-next → eslint-import-resolver-typescript`). Both are dev-only.
  Recorded in `package.json`'s `allowScripts` block — review any future addition here.
- `mammoth`'s nested `argparse@1.0.10 → sprintf-js@1.0.3` CLI-path advisory
  (moderate DoS) is present but unreachable: this app only calls
  `mammoth.extractRawText()` (`lib/resume/parse.ts`), never mammoth's CLI.
- Lockfile metadata drift noted in `docs/SECURITY.md` (`roleflow-demo`/`0.1.0` vs.
  `roleflow`/`1.0.0`) self-corrected once `npm ci` regenerated the lockfile against
  the current `package.json` — no longer an issue.
- `cross-spawn@7.0.6` critical advisory is Windows-only command injection, dev-only
  (ESLint toolchain transitive dep), irrelevant to this app's loopback-only deployment
  target, but was fixed anyway by `npm audit fix` (now `7.1.2`).

Re-run `npm audit --json` before any release decision — this snapshot is dated
2026-12-23 and will drift. Regenerate the SBOM (`npm sbom --sbom-format cyclonedx`) at the
same time; `docs/sbom/` holds dated snapshots, not a continuously-updated file.

### Phase 3 dependency note (2026-12-23)

`prisma`/`@prisma/client` are deliberately pinned to `^7`, not the current major
(`8`) — Prisma 8's CLI is restructured around Prisma Platform/cloud Postgres
deployment and drops the classic `migrate dev`/`validate`/`generate` workflow
this app's self-hosted, Docker-Compose-Postgres architecture needs. This is the
direct cause of `npm audit --json` now reporting 4 high-severity findings
(`effect` via `@prisma/config`, `mysql2`, and `prisma`/`@prisma/config` wrapping
both) — confirmed via `npm explain` to be reachable only through the `prisma`
devDependency CLI tool itself, never imported by `app/`/`lib/`; `fixAvailable`
for all 4 is the Prisma 8 major bump. Accepted and documented
(`docs/PHASE_3_REPORT.md` §5–6), not silently ignored. Re-check this the next
time Prisma ships a 7.x release addressing either advisory, or if Prisma 8
regains a compatible self-hosted workflow.

## Commands

```
npm run dev        # next dev -H 127.0.0.1 (loopback only)
npm run lint        # eslint .
npm run typecheck   # next typegen && tsc --noEmit
npm run build       # next build
npm test            # playwright test (needs Postgres+Redis running — see below)
npm run check       # lint && typecheck && test
npm audit --json    # dependency scan — re-run before any release decision
npm sbom --sbom-format cyclonedx   # regenerate the SBOM

docker compose up -d postgres redis          # local Postgres (127.0.0.1:5433) + Redis (127.0.0.1:6380)
docker compose --profile workers up -d worker  # optional: the background-queue worker container
npx prisma migrate deploy                    # apply migrations to DATABASE_URL
npx prisma studio                             # inspect the database
npx tsx lib/queue/worker.ts                   # run the worker directly (no Docker)
npx tsx scripts/migrate-json-to-postgres.ts --dry-run   # preview a JSON→Postgres migration
```

All of lint/typecheck/build/test pass clean on this checkout as of Phase 3 (54/54
tests), including the new database/workflow/queue/resilience/migration tests.
`npx playwright install chromium` is required once before `npm test` works locally.
**Tests now require `docker compose up -d postgres redis` to already be running** —
`tests/global-setup.ts` creates its own isolated `applypilot_test` database and
Redis logical DB on that running Postgres/Redis, never the real dev database or
`data/` directory, and mocks `global.fetch` for ATS calls. Full setup walkthrough:
`docs/LOCAL_DEVELOPMENT.md`.

## Environment

Copy `.env.example` to `.env.local`. `OPENAI_API_KEY` is required for anything that
touches resume parsing, matching, tailoring, or the browser agent. `DATABASE_URL`
and `REDIS_URL` are required as of Phase 3 — the app no longer runs without a
reachable Postgres and Redis (see `docs/LOCAL_DEVELOPMENT.md`). Never commit
`.env.local`; never print its contents in logs, commit messages, or chat.

## Working rules for Claude in this repo

- Treat `docs/*.md` as the spec. If code and docs disagree, that's a finding to
  surface, not something to silently "fix" by editing the docs.
- `autoSubmit` is gone, not merely off. Never reintroduce a parameter, flag or UI
  control that lets a submission proceed without a fresh, in-run `waitForUser` approval.
- Never add a job source, search, discovery, "suggested jobs" or model-chosen
  destination. The only path into `lib/jobs/ingest.ts` is a URL a candidate pasted or
  confirmed from a CSV preview — never one the model or a scraper found.
- Never point the browser agent, or `importJobFromUrl`/`importJobRows`, at a real
  employer site during development — use the fixtures described in
  `docs/TESTING_STRATEGY.md`, or mock `global.fetch` as `tests/job-import.spec.ts` does.
- Don't add fallback/guessing behavior for missing resume facts — the product
  requirement is to ask the candidate, not infer.
- Keep `data/` and `.env.local` out of git (already gitignored — don't change that).
- Any `git push`, PR, or other publish action needs the user's explicit go-ahead
  for that specific action, every time.
- Do not flip `LIVE_SUBMISSION_ENABLED` to `true`, make it default `true`, or remove
  the check in `runner.ts`, until the verified-receipt dispatch model
  (`docs/DATABASE_DESIGN.md`'s transition rules 4–6, Phase 5/6) exists.
- Do not add automatic retry, backoff or a queue for the submission step itself —
  that machinery exists only for the 4 background queues (ingestion, extraction,
  resume parsing, document preparation), never for a submit click.
- A script that imports `lib/db.ts` (directly or transitively) and also calls
  `loadEnvConfig` itself must load that import dynamically, after the
  `loadEnvConfig()` call — see `docs/LOCAL_DEVELOPMENT.md`'s troubleshooting note.
  A static top-level import can be hoisted ahead of `loadEnvConfig()` and will
  throw "DATABASE_URL is not set" even though the file looks correctly ordered.
- `lib/db.ts`'s `prisma` and `lib/queue/connection.ts`'s `redisConnection` are
  lazy `Proxy` exports on purpose, caching the real client/connection
  unconditionally on `globalThis` (not gated by `NODE_ENV`). Do not change
  either back to an eager module-scope instance: `next build` imports every
  route module (even fully dynamic ones) to collect its route-segment
  config, and an eager client that reads `DATABASE_URL`/`REDIS_URL` at import
  time breaks the build whenever those aren't set in the build environment —
  this actually happened mid-Phase-3 and is documented in
  `docs/PHASE_3_REPORT.md` §3. If you add another module that constructs a
  database/Redis/external-service client at module scope, use the same lazy,
  unconditionally-cached pattern, and verify it by running `npm run build`
  with the relevant env var unset, not just by reading the code.
