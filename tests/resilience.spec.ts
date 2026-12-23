import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { redisConnection } from "../lib/queue/connection";
import { getQueue } from "../lib/queue/queues";
import { createWorker } from "../lib/queue/worker";

// These simulate the underlying connection dropping without taking down the
// shared Postgres/Redis containers the whole test run depends on — safe to
// run alongside every other test file.

test.describe("database reconnection", () => {
  test("a terminated Postgres connection is transparently replaced — the next query still succeeds", async () => {
    // Prove the pool is actually open first.
    await prisma.user.count();

    const admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    try {
      await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND application_name !~ 'psql'",
      );
    } finally {
      await admin.end();
    }

    // The pooled pg client underneath @prisma/adapter-pg (lib/db.ts) opens a
    // fresh connection on demand — this must succeed without the app
    // needing to recreate the PrismaClient itself.
    await expect(prisma.user.count()).resolves.toEqual(expect.any(Number));
  });
});

test.describe("Redis outage", () => {
  test("a dropped Redis connection reconnects automatically and queued work still completes", async () => {
    expect(redisConnection.status).toBe("ready");
    redisConnection.disconnect(true); // simulates the connection dropping, e.g. a Redis restart
    await expect.poll(() => redisConnection.status, { timeout: 10_000 }).toBe("ready");

    const ownerId = await getCurrentOwnerId();
    const task = await prisma.backgroundTask.create({
      data: { queue: "job_ingestion", refId: randomUUID(), ownerId, idempotencyKey: randomUUID() },
    });
    const worker = createWorker("job_ingestion", async () => ({ ok: true }));
    try {
      await getQueue("job_ingestion").add("job_ingestion", {}, { jobId: task.id });
      await expect
        .poll(async () => (await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } })).status)
        .toBe("completed");
    } finally {
      await worker.close();
    }
  });
});
