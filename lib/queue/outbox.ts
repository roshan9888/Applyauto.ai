import { prisma } from "../db";
import { logger } from "../log";
import { getQueue, type QueueName } from "./queues";

/**
 * Transactional outbox relay (docs/DATABASE_DESIGN.md's "outbox" table,
 * docs/ARCHITECTURE.md's "Outbox relay"). The row committed alongside the
 * state change that needed background work (see
 * lib/repo/applications.ts's acceptImportedJob) is the source of truth;
 * this relay's only job is to get it into BullMQ and mark it published.
 *
 * Uses the BackgroundTask id as the BullMQ job id, so re-enqueuing an
 * already-published entry (the relay crashed between enqueue and the
 * `publishedAt` update) is a no-op instead of a duplicate job — BullMQ
 * rejects re-adding a job id that already exists.
 */
export async function relayOutboxOnce(batchSize = 25): Promise<number> {
  const pending = await prisma.outboxEntry.findMany({
    where: { publishedAt: null },
    orderBy: { createdAt: "asc" },
    take: batchSize,
    include: { task: true },
  });

  let published = 0;
  for (const entry of pending) {
    const queue = getQueue(entry.queue as QueueName);
    try {
      await queue.add(entry.queue, entry.payload as object, { jobId: entry.task.id });
    } catch (err) {
      // BullMQ throws if a job with this id is already in the queue — that
      // means an earlier relay pass already enqueued it and only failed to
      // stamp `publishedAt`. Treat it as success rather than crash-looping.
      if (!(err instanceof Error && /already exists/i.test(err.message))) throw err;
    }
    await prisma.$transaction([
      prisma.outboxEntry.update({ where: { id: entry.id }, data: { publishedAt: new Date() } }),
      prisma.backgroundTask.update({ where: { id: entry.task.id }, data: { status: "pending", bullJobId: entry.task.id } }),
    ]);
    published++;
  }
  return published;
}

export function startOutboxRelay(intervalMs = 1000) {
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped) return;
    void relayOutboxOnce().catch((err) => logger.error({ err: String(err) }, "outbox relay error"));
  }, intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
