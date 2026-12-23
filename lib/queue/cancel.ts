import { prisma } from "../db";
import { getQueue, type QueueName } from "./queues";

/**
 * Cancels a background task. A job still waiting/delayed in Redis is
 * removed outright. A job already active is marked cancelled in Postgres —
 * cooperative cancellation: lib/queue/worker.ts's processJob checks this
 * before starting work, so an active job finishes its current handler call
 * but is never retried or redelivered into after cancellation.
 */
export async function cancelBackgroundTask(taskId: string): Promise<{ cancelled: boolean }> {
  const task = await prisma.backgroundTask.findUnique({ where: { id: taskId } });
  if (!task) return { cancelled: false };
  if (task.status === "completed" || task.status === "dead_letter") return { cancelled: false };

  const queue = getQueue(task.queue as QueueName);
  const job = await queue.getJob(taskId);
  if (job) {
    const state = await job.getState();
    if (state === "waiting" || state === "delayed") await job.remove();
  }
  await prisma.backgroundTask.update({ where: { id: taskId }, data: { status: "cancelled" } });
  return { cancelled: true };
}
