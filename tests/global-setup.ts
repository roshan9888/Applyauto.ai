import { execFileSync } from "child_process";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { Client } from "pg";
import Redis from "ioredis";

const TEST_DB_NAME = "applypilot_test";
const PG_ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? "postgresql://applypilot:applypilot@127.0.0.1:5433/postgres";
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? `postgresql://applypilot:applypilot@127.0.0.1:5433/${TEST_DB_NAME}`;
// A dedicated logical Redis DB index, distinct from dev (index 0), so test
// queue runs never collide with anything a developer has running locally.
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6380/5";

async function recreateTestDatabase() {
  const admin = new Client({ connectionString: PG_ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${TEST_DB_NAME}' AND pid <> pg_backend_pid()`);
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME}`);
    await admin.query(`CREATE DATABASE ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }
}

// Every test run gets its own throwaway Postgres database, Redis logical DB
// and data directory — never the project's real data/ or dev Postgres/Redis.
// "Use isolated test databases and synthetic candidate data" (Phase 3 §9).
export default async function globalSetup() {
  process.env.ROLEFLOW_DATA_DIR = mkdtempSync(path.join(tmpdir(), "applypilot-test-"));
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.REDIS_URL = TEST_REDIS_URL;
  process.env.APP_OWNER_SUBJECT = "test-candidate";
  process.env.LIVE_SUBMISSION_ENABLED = "false";
  // Fast, deterministic retry/backoff for queue tests (tests/queue.spec.ts) —
  // real deployments use lib/queue/queues.ts's production defaults.
  process.env.QUEUE_DEFAULT_ATTEMPTS = "3";
  process.env.QUEUE_DEFAULT_BACKOFF_MS = "20";
  // Phase 4: every AI test and the evaluation harness runs against the
  // deterministic mock provider — never a real OpenAI/Anthropic/Ollama call
  // (CLAUDE.md: "No paid API calls without explicit approval"). A test that
  // specifically exercises a real provider's request-shaping logic
  // overrides `provider` on its own generateStructured() call instead of
  // relying on this default.
  process.env.AI_PROVIDER_DEFAULT = "mock";
  process.env.AI_MAX_RETRIES = "1";
  process.env.AI_REQUEST_TIMEOUT_MS = "5000";

  await recreateTestDatabase();
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: "inherit",
  });

  const redis = new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: 1 });
  await redis.flushdb();
  await redis.quit();
}
