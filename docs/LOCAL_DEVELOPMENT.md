# Local development — ApplyPilot AI (Phase 3+)

This covers running ApplyPilot AI against real PostgreSQL and Redis, added in
Phase 3. If you only need the old Phase 1/2 workflow (no database), that no
longer applies — the JSON-file store was replaced; a database is now required
to run the app at all.

## Prerequisites

- Node.js 20.9+ (this checkout verified on `v24.17.0`)
- Docker Desktop (or another Docker Compose-compatible engine) — Apple
  Silicon and Intel Mac both work; the images used (`postgres:16-alpine`,
  `redis:7-alpine`, `node:24-alpine`) all publish multi-arch builds
- Google Chrome (or Edge, via `BROWSER_CHANNEL=msedge`) — for the browser
  agent, unrelated to this phase's changes
- An OpenAI API key

## 1. Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
```

This starts two loopback-only services (not reachable from outside your
machine):

| Service | Host port | Container port | Credentials |
|---|---|---|---|
| `postgres` | `127.0.0.1:5433` | `5432` | `applypilot` / `applypilot`, database `applypilot` |
| `redis` | `127.0.0.1:6380` | `6379` | none |

Non-default host ports (`5433`, `6380`) are deliberate, so this doesn't
collide with a Postgres/Redis you may already have running locally. Override
with `POSTGRES_PORT`/`REDIS_PORT` env vars if you need different ones.

Both have Docker healthchecks; `docker compose ps` shows `healthy` once
ready, typically within a few seconds.

Data persists in named Docker volumes (`applypilot-postgres-data`,
`applypilot-redis-data`) across restarts. To start completely fresh:

```bash
docker compose down -v   # also deletes the volumes — destructive
```

## 2. Configure environment

```bash
cp .env.example .env.local
```

Set `OPENAI_API_KEY`. The Phase 3 defaults already in `.env.example` match
the Docker Compose ports above:

```
DATABASE_URL=postgresql://applypilot:applypilot@127.0.0.1:5433/applypilot
REDIS_URL=redis://127.0.0.1:6380
APP_OWNER_SUBJECT=local-candidate   # optional; this is the default
```

## 3. Install dependencies and apply migrations

```bash
npm install
npx prisma migrate deploy   # applies prisma/migrations/ to DATABASE_URL
```

`npx prisma migrate deploy` is safe to re-run — it only applies migrations
not yet recorded as applied.

To seed the one bootstrapped local user + candidate profile explicitly
(normally created automatically the first time any code calls
`getCurrentOwnerId()`, e.g. on first API request):

```bash
npx tsx prisma/seed.ts
```

## 4. Run the app

```bash
npm run dev
```

Open http://127.0.0.1:3000. The workspace is at `/app`, same as before.

Two new endpoints from Phase 3:
- `GET /api/health` — liveness only (no dependency checks).
- `GET /api/ready` — readiness: database/Redis connectivity, queue depth,
  worker health, recent failures, recent workflow transitions. Returns `503`
  if the database or Redis is unreachable.

## 5. Run the background worker (optional, for queue-backed features)

The worker processes the 4 background queues (`job_ingestion`,
`job_extraction`, `resume_parsing`, `document_preparation`) and relays the
transactional outbox. It is optional for the existing synchronous UI flows —
they still work without it — but required for anything that depends on a
queued task actually completing.

**Option A — run it directly with Node (fastest for development):**

```bash
npx tsx lib/queue/worker.ts
```

Reads the same `.env.local` as `npm run dev` (via Next.js's own env loading —
no extra setup). Stop with `Ctrl-C`; it waits for in-flight jobs to finish
before exiting (graceful shutdown).

**Option B — run it in Docker, alongside Postgres/Redis:**

```bash
docker compose --profile workers up -d worker
```

The `worker` service is profile-gated (`profiles: [workers]`) so a plain
`docker compose up` never starts it by accident. It builds from
`Dockerfile.worker`, waits for `postgres`/`redis` to report healthy, and
talks to them over the internal `applypilot-internal` Docker network rather
than the host-published ports. Its own data volume
(`applypilot-worker-data`) is separate from your local `ROLEFLOW_DATA_DIR`.

```bash
docker compose logs -f worker              # tail logs (structured JSON, pino)
docker compose --profile workers stop worker
docker compose --profile workers start worker
```

## 6. Run the tests

```bash
npx playwright install chromium   # once
npm test
```

Tests never touch your dev Postgres/Redis or your real `data/` directory.
`tests/global-setup.ts` creates a separate `applypilot_test` database on the
same Postgres server (dropping and recreating it at the start of every test
run) and uses Redis logical DB index `5` (`redis://127.0.0.1:6380/5`),
flushed at the start of every run. This means **tests require the same
`docker compose up -d postgres redis` from step 1** to already be running —
they don't start their own containers.

## 7. Common tasks

| Task | Command |
|---|---|
| New migration after editing `prisma/schema.prisma` | `npx prisma migrate dev --name <description>` |
| Inspect the database visually | `npx prisma studio` |
| Check migration status | `npx prisma migrate status` |
| Validate the schema | `npx prisma validate` |
| Regenerate the Prisma client (after a manual schema edit without a migration) | `npx prisma generate` |
| Migrate old JSON data into Postgres | see `docs/DATABASE_MIGRATION.md` |
| Full verification pass | `npm run check && npm run build && npm audit` |

## Troubleshooting

- **`DATABASE_URL is not set`** when running a `tsx` script directly (not
  through `npm run dev`/`next build`, which load `.env.local` themselves):
  the script needs to call `loadEnvConfig` from `@next/env` itself *and* load
  anything that reads `process.env.DATABASE_URL` at import time (like
  `lib/db.ts`) via a **dynamic** `await import(...)` afterward, not a static
  `import` at the top of the file — a static import can be hoisted ahead of
  the `loadEnvConfig()` call by the bundler, so the module reads
  `process.env.DATABASE_URL` before it's populated. `prisma/seed.ts` and
  `scripts/migrate-json-to-postgres.ts` are both written this way already;
  copy that pattern for any new standalone script.
- **Port already in use (5433 or 6380)** — another project's Postgres/Redis
  may already be using the non-default port this repo chose. Override
  `POSTGRES_PORT`/`REDIS_PORT` in your shell or an `.env` file Docker Compose
  reads, and update `DATABASE_URL`/`REDIS_URL` in `.env.local` to match.
- **`prisma migrate deploy` says migrations are out of sync** — this usually
  means the schema was hand-edited without a migration. Use
  `npx prisma migrate dev` locally (creates a new migration file), never edit
  an already-applied migration's SQL in place.
