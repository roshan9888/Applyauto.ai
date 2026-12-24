import type { AiProviderName } from "@prisma/client";
import { prisma } from "../db";
import { aiConfig } from "./config";

/** Never hardcoded (CLAUDE.md) — looks up AI_PRICING_JSON; absent entries cost 0 and are flagged unknown. */
export function estimateCostUsd(provider: AiProviderName, model: string, inputTokens: number, outputTokens: number) {
  const table = aiConfig.pricingTable();
  const entry = table[`${provider}:${model}`];
  if (!entry) return { costUsd: 0, costUnknown: true };
  const costUsd = (inputTokens / 1_000_000) * entry.inputPer1M + (outputTokens / 1_000_000) * entry.outputPer1M;
  return { costUsd, costUnknown: false };
}

export function toInr(usd: number): number | null {
  const rate = aiConfig.usdToInr();
  return rate > 0 ? usd * rate : null;
}

export class BudgetExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetExceededError";
  }
}

/** Throws if spending for `ownerId` (and `applicationId`, if given) is already at/over its configured cap. Checked before every gateway call, not just logged after. */
export async function assertWithinBudget(ownerId: string, applicationId: string | undefined): Promise<void> {
  const dailyCap = aiConfig.dailyBudgetUsd();
  if (dailyCap !== null) {
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const spent = await prisma.aiUsageEvent.aggregate({
      where: { ownerId, createdAt: { gte: since } },
      _sum: { estimatedCostUsd: true },
    });
    const total = spent._sum.estimatedCostUsd ?? 0;
    if (total >= dailyCap) throw new BudgetExceededError(`Daily AI spending cap reached ($${dailyCap.toFixed(2)}). Processing is paused until it resets.`);
  }

  const perAppCap = aiConfig.maxCostPerApplicationUsd();
  if (perAppCap !== null && applicationId) {
    const spent = await prisma.aiUsageEvent.aggregate({
      where: { ownerId, applicationId, createdAt: { gte: new Date(Date.now() - 30 * 24 * 3600 * 1000) } },
      _sum: { estimatedCostUsd: true },
    });
    const total = spent._sum.estimatedCostUsd ?? 0;
    if (total >= perAppCap) throw new BudgetExceededError(`This application has reached its AI spending cap ($${perAppCap.toFixed(2)}).`);
  }
}

/**
 * Phase 7 addition (docs/UI_AUDIT.md §4 gap #1) — `AiUsageEvent` already
 * records everything the AI Analytics Dashboard needs (durationMs,
 * retryCount, cacheHit, status, per-provider/model breakdown); this just
 * aggregates it, alongside `Draft.validationStatus` for the validation
 * failure rate, which lives on a different table than usage events.
 */
export async function analyticsSummary(ownerId: string, sinceMs = 24 * 3600 * 1000) {
  const since = new Date(Date.now() - sinceMs);
  const where = { ownerId, createdAt: { gte: since } };
  const [totals, byProvider, cacheHits, failed, draftTotals, draftFailed, p95Sample] = await Promise.all([
    prisma.aiUsageEvent.aggregate({ where, _sum: { estimatedCostUsd: true, inputTokens: true, outputTokens: true, retryCount: true }, _avg: { durationMs: true }, _count: { _all: true } }),
    prisma.aiUsageEvent.groupBy({ by: ["provider", "model"], where, _count: { _all: true }, _sum: { estimatedCostUsd: true } }),
    prisma.aiUsageEvent.count({ where: { ...where, cacheHit: true } }),
    prisma.aiUsageEvent.count({ where: { ...where, status: "error" } }),
    prisma.draft.count({ where: { application: { ownerId }, createdAt: { gte: since } } }),
    prisma.draft.count({ where: { application: { ownerId }, createdAt: { gte: since }, validationStatus: { in: ["UNSUPPORTED", "CONTRADICTORY"] } } }),
    prisma.aiUsageEvent.findMany({ where, select: { durationMs: true }, orderBy: { durationMs: "asc" } }),
  ]);
  const totalCalls = totals._count._all;
  const totalUsd = totals._sum.estimatedCostUsd ?? 0;
  const durations = p95Sample.map((d) => d.durationMs).sort((a, b) => a - b);
  const p95 = durations.length > 0 ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : null;
  const dailyCap = aiConfig.dailyBudgetUsd();

  return {
    sinceHours: Math.round(sinceMs / 3600_000),
    totalCalls,
    totalInputTokens: totals._sum.inputTokens ?? 0,
    totalOutputTokens: totals._sum.outputTokens ?? 0,
    totalCostUsd: totalUsd,
    totalCostInr: toInr(totalUsd),
    avgLatencyMs: totals._avg.durationMs != null ? Math.round(totals._avg.durationMs) : null,
    p95LatencyMs: p95,
    cacheHitRate: totalCalls > 0 ? cacheHits / totalCalls : null,
    retryCount: totals._sum.retryCount ?? 0,
    errorRate: totalCalls > 0 ? failed / totalCalls : null,
    validationFailureRate: draftTotals > 0 ? draftFailed / draftTotals : null,
    budgetUtilizationPct: dailyCap ? Math.min(1, totalUsd / dailyCap) : null,
    byProvider: byProvider.map((p) => ({ provider: p.provider, model: p.model, calls: p._count._all, costUsd: p._sum.estimatedCostUsd ?? 0 })),
  };
}

export async function costSummary(ownerId: string, sinceMs = 24 * 3600 * 1000) {
  const since = new Date(Date.now() - sinceMs);
  const [byTask, total] = await Promise.all([
    prisma.aiUsageEvent.groupBy({
      by: ["taskType", "provider"],
      where: { ownerId, createdAt: { gte: since } },
      _sum: { estimatedCostUsd: true, inputTokens: true, outputTokens: true },
      _count: { _all: true },
    }),
    prisma.aiUsageEvent.aggregate({ where: { ownerId, createdAt: { gte: since } }, _sum: { estimatedCostUsd: true } }),
  ]);
  const totalUsd = total._sum.estimatedCostUsd ?? 0;
  return {
    sinceHours: Math.round(sinceMs / 3600_000),
    totalUsd,
    totalInr: toInr(totalUsd),
    byTask: byTask.map((b) => ({
      taskType: b.taskType,
      provider: b.provider,
      calls: b._count._all,
      costUsd: b._sum.estimatedCostUsd ?? 0,
      inputTokens: b._sum.inputTokens ?? 0,
      outputTokens: b._sum.outputTokens ?? 0,
    })),
  };
}
