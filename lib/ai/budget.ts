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
