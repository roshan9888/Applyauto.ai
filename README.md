<div align="center">

<img src="docs/screenshots/01-landing.png" alt="ApplyPilot AI landing page" width="100%" />

# ApplyPilot AI

**A review tool that tailors your resume to a job you choose and fills in the real application in your browser — for you to approve, never to submit on its own.**

[![License: MIT](https://img.shields.io/badge/license-MIT-3f6357.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![OpenAI](https://img.shields.io/badge/OpenAI-gpt--5.5-412991?logo=openai)
![Playwright](https://img.shields.io/badge/Playwright-browser%20agent-2EAD33?logo=playwright)

[Demo](#demo) · [Features](#features) · [Quick start](#quick-start) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md)

ApplyPilot AI is a downstream rework of [Roleflow](https://github.com/Deveshu04/roleflow) that removes automatic job discovery and
automatic submission in favor of two binding rules: **you supply every job URL, and you approve every submission.** See
[CLAUDE.md](CLAUDE.md) and [docs/](docs/) for the full review packet behind that decision.

</div>

> **A new app shell** (Overview, Job Workspace, Resume Studio, Application Tracker, Review Center, AI Analytics and more — `/overview`, not yet linked from this page's "Open Workspace" button, which still opens the original `/app` workspace below) was added in Phase 7 alongside the existing workspace, with its own design system and a fully synthetic, client-side **Demo Mode** for showing the product with no API key or database at all. See [docs/PHASE_7_REPORT.md](docs/PHASE_7_REPORT.md).

## Demo

<a href="docs/media/roleflow-demo.mp4"><img src="docs/media/roleflow-demo.gif" alt="Demo: tailoring a resume and the browser agent filling a real application" width="100%" /></a>

<p align="center"><a href="docs/media/roleflow-demo.mp4"><b>▶ Watch the demo (75 s, MP4)</b></a> · made with <a href="video/">Remotion</a></p>

<sub>Recorded before the Phase 2 rework below; it predates the manual-import workspace and still shows the retired search/autopilot UI. A new recording is a follow-up item (see docs/PHASE_2_REPORT.md).</sub>

## Why

Applying for jobs is the same loop over and over: paste a job you found, tweak your resume, retype the same answers into another form, upload, repeat. ApplyPilot AI automates the tedious part but keeps every decision with you:

- **You supply every job.** It never searches, discovers or recommends postings — paste a link or import a CSV of links you chose.
- It works on **real employers' real application forms**, not a sandbox.
- It **never invents** experience, dates, salary or work authorization. When it doesn't know something, it asks you.
- It **stops before the final Submit**, every time, and shows you exactly what it filled. There is no auto-submit setting.

## Features

| | |
|---|---|
| ➕ **Manual job import** | Paste up to 10 job links, or import a CSV with a preview you confirm first. Supports **Greenhouse, Lever and Ashby** out of the box, plus generic job pages. Duplicate links and unsupported pages are flagged, never silently guessed. |
| 📄 **Resume understanding** | Upload a PDF or DOCX. The text and hidden hyperlinks are parsed into a structured profile. |
| 🎯 **Match analysis** | A deterministic, explainable score (never an LLM-assigned number) with matched/missing requirements, transferable skills, experience gaps and eligibility concerns kept separate from the score. |
| ✍️ **Per-job tailoring** | A rewritten resume PDF and cover letter for each job, evidence-grounded. Every edit is listed with a reason. Employers, titles, dates and education are restored in code, and skills you never listed are dropped. An independent validation layer checks every generated claim before the job is marked ready for your review. |
| 💬 **Screening answers** | Drafts answers to standard screening questions. Salary, notice period, sponsorship, work authorization and demographics always come verbatim from your saved preferences — never generated, never guessed. |
| 🤖 **Browser agent** | Opens the real application in Chrome and fills it in: text fields, dropdowns, type-aheads, checkboxes and resume uploads. A live view and timeline show every action. |
| 🔎 **Inspection & plan preview** | Opens an isolated browser session against the real posting, detects the ATS platform, classifies every field (~30 categories) and proposes answers from your verified facts and preferences — read-only. Shows the full plan, missing information and any validation issues before anything is filled. |
| 🙋 **Human in the loop** | Asks for missing facts (and remembers your answers), pauses for sign-ins and CAPTCHAs, and waits for your explicit **Approve & submit** on every single application. |
| 🛡️ **Guardrails in code** | Submit gate checked by two independent signals (not button wording alone), approval invalidated if the form changes after review, demographic "decline" enforcement, URL allow-list, retry and token caps, and a factual-validation layer that blocks an unsupported or contradictory claim from reaching review. |
| ✅ **Review Center & tracker** | A frozen, tamper-evident snapshot of exactly what you're approving (answers, consent choices, document digests), a one-time approval grant, and an application tracker with a reconciliation queue for anything whose outcome came back uncertain. **Every execution here is simulated, or run against a local synthetic-employer fixture — never a real employer.** Real submission still only ever happens through the separate, approval-gated browser agent above. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/05-agent-review.png" alt="Browser agent paused for review after filling a real Ashby application" /><br/><sub><b>Browser agent.</b> It filled a real Ashby form, uploaded the tailored resume and is waiting for approval.</sub></td>
    <td width="50%"><img src="docs/screenshots/04-tailored-resume.png" alt="Tailored resume change log and PDF preview" /><br/><sub><b>Tailored resume.</b> Each change explained; anything not on your resume is listed as not claimed.</sub></td>
  </tr>
</table>

<sub>Screenshots predate the Phase 2 rework and show the retired search UI in places; a reshoot against the current workspace is a follow-up item (see docs/PHASE_2_REPORT.md). Screenshots use a fictional candidate.</sub>

## How it works

```mermaid
flowchart LR
  R["Resume PDF/DOCX"] --> P["Parse<br/>gpt-5.5 structured output"]
  U0["Job link(s) you paste or CSV you confirm"] --> I["Import<br/>Greenhouse · Lever · Ashby · generic"]
  P --> M["Match + tailor<br/>resume PDF + cover letter"]
  I --> M
  M --> A["Browser agent<br/>observe → decide → act"]
  A --> H{"Needs you?"}
  H -- "question / sign-in" --> U["You answer or act"] --> A
  H -- "form complete" --> V["Approve & submit"] --> D["Application submitted"]
```

Each agent step sends the model a numbered map of the page's interactive elements (across iframes, shadow DOM and modals), a low-detail screenshot, your facts and a compact action history. The model replies with tool calls (`fill_fields`, `upload_file`, `click`, `ask_user`, `ready_to_submit`…), which a Playwright executor carries out and verifies.

The full design, with data flows, state machine, guardrails, data model and API, is in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Quick start

Requirements: **Node.js 20.9+**, **Docker** (for PostgreSQL and Redis), **Google Chrome** (or Edge, via `BROWSER_CHANNEL=msedge`), and an **OpenAI API key**.

```bash
git clone <this-repository-url>
cd applypilot-ai
docker compose up -d postgres redis   # local Postgres + Redis, loopback-only
npm install
cp .env.example .env.local            # then set OPENAI_API_KEY
npx prisma migrate deploy
npm run dev
```

Open **http://127.0.0.1:3000**. The landing page is at `/` and the workspace at `/app`.
Full local setup, the optional background worker, and troubleshooting:
**[docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md)**.

1. **Upload your resume**, then open **Application details** and fill in your location, work authorization, notice period and salary expectations, so the agent rarely has to stop and ask.
2. **Add jobs**: paste up to 10 job links (Greenhouse, Lever, Ashby or a generic page), or import a CSV — review the parsed rows before confirming.
3. Pick a job from the **Job queue**, then **Analyze**, **Tailor for this job** and **Run application agent**.
4. Answer any question in the agent panel, check the filled form in Chrome, and click **Approve & submit**. **Don't submit** stops the run and leaves the tab open. Every application needs its own explicit approval — there is no setting that skips this.

## Configuration

All settings are environment variables in `.env.local`:

| Variable | Default | Description |
|---|---|---|
| `OPENAI_API_KEY` | — | **Required.** Used for resume parsing, matching, tailoring, job-description extraction and the agent. |
| `OPENAI_MODEL` | `gpt-5.5` | Model for parsing, matching, tailoring and job-description extraction. |
| `OPENAI_AGENT_MODEL` | `OPENAI_MODEL` | Model that drives the browser agent. |
| `BROWSER_CHANNEL` | `chrome` | `chrome`, `msedge` or `chromium`. |
| `HEADLESS` | `false` | Hide the agent's browser. You then can't sign in or solve CAPTCHAs. |
| `AGENT_MAX_STEPS` | `40` | Model steps per application. |
| `AGENT_MAX_RUN_TOKENS` | `150000` | Input-token budget per application; the run stops and leaves the tab open. |
| `ROLEFLOW_DATA_DIR` | `./data` | Where resumes and the agent's browser profile are stored. |
| `DATABASE_URL` | — | **Required.** PostgreSQL connection string — see `docker-compose.yml`'s defaults. |
| `REDIS_URL` | — | **Required.** Redis connection string for the background queues — see `docker-compose.yml`'s defaults. |
| `APP_OWNER_SUBJECT` | `local-candidate` | Identifies the one bootstrapped local user; schema-ready for real auth later. |
| `LIVE_SUBMISSION_ENABLED` | `false` | Second, independent kill switch in front of the approval gate — leave this `false` until the verified-receipt dispatch model exists (Phase 6). |
| `BROWSER_SESSION_TIMEOUT_MS` | `120000` | Idle timeout for an isolated browser-inspection session. |
| `BROWSER_MAX_CONCURRENT_SESSIONS` | `3` | Concurrency cap on isolated browser-inspection sessions. |
| `BROWSER_AI_CLASSIFICATION_ENABLED` | `false` | Controlled, opt-in AI fallback for form fields the deterministic classifier leaves unresolved. Sensitive categories (demographic/consent/work-authorization/sponsorship) can never come from it. |
| `APPROVAL_EXPIRY_SECONDS` | `600` | How long a granted Review Center approval stays valid before execution must be re-authorized. |
| `AI_PROVIDER_DEFAULT` | `openai` | Which LLM provider (`openai`/`anthropic`/`ollama`/`mock`) each AI task uses by default; override per task with `AI_PROVIDER_<TASK>`. |
| `ANTHROPIC_API_KEY` / `OLLAMA_BASE_URL` | — / `http://127.0.0.1:11434` | Only needed if a task is configured to use that provider — see `docs/LLM_PROVIDERS.md`. |
| `AI_PRICING_JSON` | — | Per-model USD pricing for cost estimates — unset means $0/unknown, never an invented figure. |
| `AI_DAILY_BUDGET_USD` / `AI_MAX_COST_PER_APPLICATION_USD` | — (unlimited) | Optional spending caps; processing pauses once exceeded. |

**Cost:** each agent step is about 3–6k input tokens. On live Greenhouse, Lever and Ashby forms a full application took 8–13k input tokens. Every run shows its token usage.

## Privacy and responsible use

- **Local-first.** Everything stays in `data/` on your machine, which is git-ignored. The server binds to `127.0.0.1` only, and the API rejects cross-site and non-localhost requests. Resume text and job pages are sent to OpenAI for processing.
- **Your credentials stay yours.** ApplyPilot AI never asks for passwords, never creates accounts and never bypasses CAPTCHAs or bot checks.
- **You choose every job.** There is no search, discovery or recommendation feature. Only job URLs you paste or confirm from a CSV are ever processed.
- **You are the applicant.** Review every form before approving. There is no auto-submit setting, for any application.

## Development

```bash
docker compose up -d postgres redis   # required for npm run dev and npm test
npm run dev          # http://127.0.0.1:3000
npm run check        # lint + typecheck + tests
npm run build        # production build
npm test             # 154 Playwright tests (no API key needed — the AI engine runs on a mock provider in tests)
npm run test:frontend # 29 Playwright tests against a real browser (Phase 7 UI/accessibility) — no database needed
```

`GET /api/health` is a plain liveness check; `GET /api/ready` reports database/Redis
connectivity, queue depth, worker health, retry counts, recent workflow
transitions and AI provider health (`503` if the database or Redis is unreachable).
`GET /api/ai/health` and `GET /api/ai/cost-summary` report AI provider/model
configuration and a rolling cost summary (never an API key).

The tests run the agent's page reader and form filler against fixture forms modelled on Greenhouse, Lever and Ashby (including Lever's location type-ahead, hidden checkboxes, comboboxes, validation and the demographic guard), the manual-import pipeline against a mocked ATS response, the approval gate, PostgreSQL CRUD/foreign-key integrity, the workflow state machine (including crash recovery), BullMQ queue mechanics (retry, dead-letter, cancellation), Postgres/Redis outage resilience, JSON→Postgres migration idempotency, the AI intelligence engine (provider gateway, job matching, evidence retrieval, factual validation, screening answers, end-to-end pipeline orchestration, and a deterministic evaluation suite), the browser automation engine (ATS platform detection, form inspection and digesting, session isolation, field classification/answer mapping, plan versioning, fixture-mode filling and a synthetic-fixture evaluation suite against a 75-fixture corpus), a full manual-URL-to-review-readiness end-to-end integration test, and the review/approval/execution/reconciliation pipeline (one-time approval grants, dispatch against simulated and local synthetic-employer executors, confirmation classification, crash recovery, reconciliation, a security-regression suite, and measured concurrency/latency) — all against an isolated test database and Redis logical DB, with no live network calls and no OpenAI key required.

CI (`.github/workflows/`) runs on every push and pull request to `main`:

- lint, typecheck and tests on Node 22 and 24
- a production build
- gitleaks secret scanning and `npm audit` on runtime dependencies
- dependency review (pull requests only)
- CodeQL

```
app/            workspace UI and API route handlers (incl. /api/health, /api/ready, /api/ai/*)
                app/app/ is the original workspace; app/(shell)/ is the new Phase 7 app shell
components/     Phase 7 design system (components/ui/), feature components, Demo Mode
lib/demo/       Phase 7 Demo Mode: synthetic dataset, mutable overlay, demoFetch() request router
lib/jobs        ATS adapters, manual URL/CSV ingestion, match analysis
lib/resume      parsing, tailoring, PDF rendering
lib/agent       browser agent: page snapshot, actions, runner
lib/ai          AI intelligence engine: provider gateway, job analysis, matching,
                evidence retrieval, resume/cover-letter generation, screening answers,
                factual validation, orchestration, evaluation framework
lib/browser     browser automation engine: isolated sessions, ATS detection, form
                inspection, field classification/answer mapping, action policy,
                application plan, telemetry, synthetic ATS fixtures + evaluation
lib/review      immutable review snapshots (one-time-approvable, tamper-evident)
lib/approval    one-time approval grants (simulated/synthetic-employer only)
lib/execution   submission execution engine: simulated/synthetic-employer/disabled-live
                executors, dispatch, confirmation classification, crash recovery
lib/reconciliation.ts, lib/tracker.ts   human-only outcome reconciliation; application tracker
lib/workflow    typed, database-backed application state machine
lib/queue       Redis/BullMQ background queues, transactional outbox, worker
lib/repo        transactional repository layer (import acceptance, profile versioning)
prisma/         schema, migrations, seed
scripts/        JSON→Postgres migration script
public/landing  landing page
tests/          form-engine, import-ledger, approval-gate, database, workflow, queue,
                resilience, migration, AI-engine, browser-automation, end-to-end
                integration, and review/approval/execution/reconciliation tests
video/          Remotion source of the demo video (out of scope, see CLAUDE.md)
docs/           review packet, architecture, AI architecture/providers/evaluation/prompts,
                browser automation/safety/evaluation, approval/submission/reconciliation/
                tracker architecture, screenshots, media, SBOM/audit snapshots, phase
                reports, local-development and database-migration guides
```

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Deveshu Pathak

<sub>Built with Next.js, the OpenAI API, Playwright and Remotion. A downstream rework of <a href="https://github.com/Deveshu04/roleflow">Roleflow</a> (MIT, &copy; Deveshu Pathak). Not affiliated with Greenhouse, Lever or Ashby.</sub>
