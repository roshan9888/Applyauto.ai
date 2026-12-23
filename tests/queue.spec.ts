import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import type { Worker } from "bullmq";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { cancelBackgroundTask } from "../lib/queue/cancel";
import { relayOutboxOnce } from "../lib/queue/outbox";
import { getQueue } from "../lib/queue/queues";
import { createWorker } from "../lib/queue/worker";
import { importJobRows } from "../lib/jobs/ingest";

// Real Postgres + Redis (tests/global-setup.ts provisions isolated instances
// for the whole run — see docs/LOCAL_DEVELOPMENT.md). No mocked queue: these
// tests exercise actual BullMQ retry/backoff/dead-letter/cancellation/
// progress behavior, with a `QUEUE_DEFAULT_ATTEMPTS`/`..._BACKOFF_MS`
// override (set in global-setup.ts) so retry tests run in milliseconds.

async function makeTask(queue: "job_ingestion" | "job_extraction" | "resume_parsing" | "document_preparation") {
  const ownerId = await getCurrentOwnerId();
  const task = await prisma.backgroundTask.create({
    data: { queue, refId: randomUUID(), ownerId, idempotencyKey: randomUUID() },
  });
  return task;
}

const workers: Worker[] = [];
test.afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.close()));
});

test.describe("transactional outbox relay", () => {
  let originalFetch: typeof fetch;
  test.beforeEach(() => {
    originalFetch = global.fetch;
    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const m = url.match(/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs\/(\d+)/);
      if (m) {
        return new Response(
          JSON.stringify({ id: Number(m[2]), title: "Engineer", company_name: "Acme", location: { name: "Remote" }, absolute_url: "https://job-boards.greenhouse.io/acme/jobs/1", content: "<p>desc</p>" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
  });
  test.afterEach(() => {
    global.fetch = originalFetch;
  });

  test("an accepted import writes an unpublished outbox entry, which the relay publishes exactly once", async () => {
    const [row] = await importJobRows([{ rowNo: 1, source: "paste", rawUrl: "https://job-boards.greenhouse.io/acme/jobs/5001" }]);
    expect(row.decision).toBe("accepted");

    const entry = await prisma.outboxEntry.findFirst({ where: { task: { refId: row.jobId! } } });
    expect(entry?.publishedAt).toBeNull();

    const publishedCount = await relayOutboxOnce();
    expect(publishedCount).toBeGreaterThanOrEqual(1);

    const republished = await prisma.outboxEntry.findUniqueOrThrow({ where: { id: entry!.id } });
    expect(republished.publishedAt).not.toBeNull();

    const queue = getQueue("job_extraction");
    const job = await queue.getJob(entry!.taskId);
    expect(job).not.toBeNull();

    // Relaying again must not enqueue a second BullMQ job for the same task.
    const secondPass = await relayOutboxOnce();
    expect(secondPass).toBe(0);
  });
});

test.describe("worker mechanics", () => {
  test("a job succeeds, updates progress and marks the task completed", async () => {
    const task = await makeTask("job_ingestion");
    const worker = createWorker("job_ingestion", async (_data, job) => {
      await job.updateProgress(50);
      return { ok: true };
    });
    workers.push(worker);
    await getQueue("job_ingestion").add("job_ingestion", {}, { jobId: task.id });

    await expect
      .poll(async () => (await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } })).status)
      .toBe("completed");
    const final = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(final.progress).toBe(100);
    expect(final.attempts).toBe(1);
  });

  test("a failing handler retries with backoff, then dead-letters the task once attempts are exhausted", async () => {
    const task = await makeTask("job_ingestion");
    let calls = 0;
    const worker = createWorker("job_ingestion", async () => {
      calls++;
      throw new Error("synthetic failure");
    });
    workers.push(worker);
    await getQueue("job_ingestion").add("job_ingestion", {}, { jobId: task.id });

    await expect
      .poll(async () => (await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } })).status, { timeout: 10_000 })
      .toBe("dead_letter");
    const final = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(calls).toBe(Number(process.env.QUEUE_DEFAULT_ATTEMPTS));
    expect(final.attempts).toBe(Number(process.env.QUEUE_DEFAULT_ATTEMPTS));
    expect(final.lastError).toContain("synthetic failure");
  });

  test("a redelivered job for an already-completed task is a no-op (idempotent processing)", async () => {
    const task = await makeTask("job_ingestion");
    let calls = 0;
    const worker = createWorker("job_ingestion", async () => {
      calls++;
      return { ok: true };
    });
    workers.push(worker);
    const queue = getQueue("job_ingestion");
    await queue.add("job_ingestion", {}, { jobId: task.id });
    await expect.poll(async () => (await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("completed");
    expect(calls).toBe(1);

    // Simulate BullMQ's at-least-once redelivery of the same job id.
    await prisma.backgroundTask.update({ where: { id: task.id }, data: { attempts: 0 } });
    await worker.close();
    const redeliveredWorker = createWorker("job_ingestion", async () => {
      calls++;
      return { ok: true };
    });
    workers.push(redeliveredWorker);
    const job = await queue.getJob(task.id);
    await job!.remove();
    await queue.add("job_ingestion", {}, { jobId: task.id });
    await new Promise((r) => setTimeout(r, 500));
    expect(calls).toBe(1); // the handler was never called a second time
  });

  test("cancelling a waiting job removes it from the queue and marks the task cancelled, and a worker never processes it", async () => {
    const task = await makeTask("job_ingestion");
    let calls = 0;
    // No worker started yet — the job sits "waiting".
    await getQueue("job_ingestion").add("job_ingestion", {}, { jobId: task.id });
    const { cancelled } = await cancelBackgroundTask(task.id);
    expect(cancelled).toBe(true);

    const worker = createWorker("job_ingestion", async () => {
      calls++;
      return { ok: true };
    });
    workers.push(worker);
    await new Promise((r) => setTimeout(r, 500));
    expect(calls).toBe(0);
    const final = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(final.status).toBe("cancelled");
  });
});
