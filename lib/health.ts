import { prisma } from "./db";
import { redisConnection } from "./queue/connection";
import { getQueue, QUEUE_NAMES } from "./queue/queues";
import { healthCheckAll } from "./ai/gateway";

/** Phase 3 §8 observability: queue depth, worker health, retry counts,
 * failure reasons, database connectivity and recent workflow transitions,
 * aggregated for a single readiness check. Phase 4 adds AI provider health
 * (item 11) — informational only: an unreachable Anthropic/Ollama provider
 * never flips `ready` false, since those are optional fallback providers,
 * not required infrastructure like Postgres/Redis. */
export async function checkReadiness() {
  const [database, redis, queues, taskStatusCounts, recentFailures, recentTransitions, avgDurationMs, aiProviders] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    checkQueues(),
    taskCountsByStatus(),
    recentFailureReasons(),
    recentWorkflowTransitions(),
    averageCompletedDurationMs(),
    healthCheckAll().catch((err) => ({ error: String(err) })),
  ]);

  const ready = database.ok && redis.ok;
  return {
    ready,
    database,
    redis,
    queues,
    workerHealth: { tasksByStatus: taskStatusCounts, averageProcessingDurationMs: avgDurationMs },
    recentFailures,
    recentWorkflowTransitions: recentTransitions,
    aiProviders,
  };
}

async function checkDatabase() {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - startedAt, error: String(err) };
  }
}

async function checkRedis() {
  const startedAt = Date.now();
  try {
    await redisConnection.ping();
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - startedAt, error: String(err) };
  }
}

async function checkQueues() {
  const entries = await Promise.all(
    QUEUE_NAMES.map(async (name) => {
      try {
        const counts = await getQueue(name).getJobCounts("waiting", "active", "delayed", "failed");
        return [name, counts] as const;
      } catch (err) {
        return [name, { error: String(err) }] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}

async function taskCountsByStatus() {
  const groups = await prisma.backgroundTask.groupBy({ by: ["status"], _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
}

async function recentFailureReasons() {
  const rows = await prisma.backgroundTask.findMany({
    where: { status: { in: ["dead_letter", "failed"] } },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: { id: true, queue: true, refId: true, attempts: true, lastError: true, updatedAt: true },
  });
  return rows;
}

async function recentWorkflowTransitions() {
  const rows = await prisma.auditEvent.findMany({
    where: { event: "workflow_transition" },
    orderBy: { occurredAt: "desc" },
    take: 10,
    select: { applicationId: true, reason: true, occurredAt: true },
  });
  return rows;
}

async function averageCompletedDurationMs() {
  const rows = await prisma.backgroundTask.findMany({
    where: { status: "completed" },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { createdAt: true, updatedAt: true },
  });
  if (!rows.length) return null;
  const total = rows.reduce((sum, r) => sum + (r.updatedAt.getTime() - r.createdAt.getTime()), 0);
  return Math.round(total / rows.length);
}
