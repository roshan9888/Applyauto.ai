import { Worker, type Job as BullJob } from "bullmq";
import { prisma } from "../db";
import { logger } from "../log";
import { redisConnection } from "./connection";
import { startOutboxRelay } from "./outbox";
import { handleAiPipeline, handleBrowserAutomation, handleDocumentPreparation, handleJobExtraction, handleJobIngestion, handleResumeParsing } from "./handlers";
import type { QueueName } from "./queues";
import { QUEUE_NAMES } from "./queues";

export type Handler = (data: any, job: BullJob) => Promise<unknown>;

const HANDLERS: Record<QueueName, Handler> = {
  job_ingestion: handleJobIngestion,
  job_extraction: handleJobExtraction,
  resume_parsing: handleResumeParsing,
  document_preparation: handleDocumentPreparation,
  ai_pipeline: handleAiPipeline,
  browser_automation: handleBrowserAutomation,
};

function concurrencyFor(name: QueueName) {
  const specific = process.env[`QUEUE_CONCURRENCY_${name.toUpperCase()}`];
  return Number(specific || process.env.QUEUE_CONCURRENCY || 2);
}

async function processJob(queueName: QueueName, handler: Handler, job: BullJob) {
  const task = await prisma.backgroundTask.findUnique({ where: { id: job.id! } });
  if (!task) throw new Error(`No BackgroundTask row for job ${job.id} (queue ${queueName}).`);
  // Idempotent processing: BullMQ's at-least-once delivery can redeliver a
  // job that already finished (e.g. a worker crashed right after
  // completing it, before acking) — a completed or cancelled task is a
  // no-op, not reprocessed.
  if (task.status === "completed") return;
  if (task.status === "cancelled") return;

  const startedAt = Date.now();
  await prisma.backgroundTask.update({ where: { id: task.id }, data: { status: "active", attempts: { increment: 1 } } });
  logger.info({ queue: queueName, taskId: task.id, refId: task.refId, attempt: task.attempts + 1 }, "job started");
  try {
    const result = await handler(job.data, job);
    const durationMs = Date.now() - startedAt;
    await prisma.backgroundTask.update({ where: { id: task.id }, data: { status: "completed", progress: 100 } });
    logger.info({ queue: queueName, taskId: task.id, refId: task.refId, durationMs }, "job completed");
    return result;
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    logger.error({ queue: queueName, taskId: task.id, refId: task.refId, durationMs, err: String(err) }, "job failed");
    throw err;
  }
}

/**
 * Wires one BullMQ Worker for `name` to `handler`, with the shared
 * idempotency/status-tracking/retry/dead-letter behavior every queue gets.
 * Exported (not just used by startWorkers()) so tests can exercise the real
 * queue mechanics — retries, backoff, dead-lettering, progress,
 * cancellation — with a small test handler instead of the production one.
 */
export function createWorker(name: QueueName, handler: Handler) {
  const worker = new Worker(name, (job) => processJob(name, handler, job), {
    connection: redisConnection,
    concurrency: concurrencyFor(name),
  });
  worker.on("progress", (job, progress) => {
    void prisma.backgroundTask.update({ where: { id: job.id! }, data: { progress: Number(progress) } }).catch(() => {});
  });
  worker.on("failed", (job, err) => {
    if (!job) return;
    const exhausted = job.attemptsMade >= (typeof job.opts.attempts === "number" ? job.opts.attempts : 1);
    logger.warn(
      { queue: name, taskId: job.id, attemptsMade: job.attemptsMade, deadLetter: exhausted, reason: String(err?.message ?? err).slice(0, 500) },
      exhausted ? "job dead-lettered" : "job retrying",
    );
    void prisma.backgroundTask
      .update({
        where: { id: job.id! },
        data: { status: exhausted ? "dead_letter" : "pending", lastError: String(err?.message ?? err).slice(0, 2000) },
      })
      .catch(() => {});
  });
  return worker;
}

export function startWorkers() {
  const workers = QUEUE_NAMES.map((name) => createWorker(name, HANDLERS[name]));

  const stopOutbox = startOutboxRelay();
  let shuttingDown = false;

  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "worker shutting down — finishing active jobs");
    stopOutbox();
    // Worker#close waits for in-flight jobs to finish before resolving —
    // this is the graceful-shutdown contract (Phase 3 §2).
    await Promise.all(workers.map((w) => w.close()));
    await prisma.$disconnect();
    logger.info({ signal }, "worker shut down cleanly");
  }

  process.on("SIGINT", () => void shutdown("SIGINT").then(() => process.exit(0)));
  process.on("SIGTERM", () => void shutdown("SIGTERM").then(() => process.exit(0)));

  return { workers, shutdown };
}

// Only run when this file is the process entry point (`npx tsx lib/queue/worker.ts`
// or the Dockerfile.worker image) — not when tests import handlers/helpers from it.
if (require.main === module) {
  startWorkers();
  logger.info({ queues: QUEUE_NAMES }, "worker started");
}
