import { Queue, type JobsOptions } from "bullmq";
import { redisConnection } from "./connection";

// Must match the Prisma QueueName enum (prisma/schema.prisma) — BackgroundTask
// rows and BullMQ queues share these names.
export const QUEUE_NAMES = ["job_ingestion", "job_extraction", "resume_parsing", "document_preparation", "ai_pipeline", "browser_automation"] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

// Overridable so tests can exercise exhausted-retry/dead-letter behavior in
// milliseconds instead of real backoff delays.
const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: Number(process.env.QUEUE_DEFAULT_ATTEMPTS || 5),
  backoff: { type: "exponential", delay: Number(process.env.QUEUE_DEFAULT_BACKOFF_MS || 2000) },
  removeOnComplete: { count: 200, age: 24 * 3600 },
  // Failed jobs stay in Redis past their retry limit — see lib/queue/worker.ts's
  // "failed" handler, which marks the matching BackgroundTask dead_letter and
  // leaves it for a human to inspect, instead of silently dropping it.
  removeOnFail: { count: 1000, age: 7 * 24 * 3600 },
};

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: redisConnection, defaultJobOptions: DEFAULT_JOB_OPTIONS });
    queues.set(name, queue);
  }
  return queue;
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close()));
}
