"use client";
import { CircleDollarSign, Cpu } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Card } from "./ui";

type HealthResponse = {
  providers: Record<string, { healthy: boolean; detail?: string }>;
  tasks: { task: string; provider: string; model: string }[];
  dailyBudgetUsd: number | null;
  maxCostPerApplicationUsd: number | null;
};
type CostSummary = {
  sinceHours: number;
  totalUsd: number;
  totalInr: number | null;
  byTask: { taskType: string; provider: string; calls: number; costUsd: number }[];
};

/** Minimal frontend integration (Phase 4 item 13): read-only AI provider/model settings, provider health and a rolling cost summary. Never shows an API key. */
export function AiStatusPanel() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [cost, setCost] = useState<CostSummary | null>(null);

  useEffect(() => {
    api<HealthResponse>("/api/ai/health").then(setHealth).catch(() => {});
    api<{ summary: CostSummary }>("/api/ai/cost-summary").then(({ summary }) => setCost(summary)).catch(() => {});
  }, []);

  if (!health && !cost) return null;

  return (
    <Card className="mt-6">
      <div className="flex items-center gap-2">
        <Cpu size={17} className="text-legacy-accent" />
        <h3 className="font-semibold">AI providers &amp; usage</h3>
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Providers</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {health &&
              Object.entries(health.providers).map(([name, status]) => (
                <span
                  key={name}
                  title={status.detail}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${status.healthy ? "bg-legacy-soft text-legacy-accent-dark" : "bg-legacy-danger-soft text-legacy-danger"}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${status.healthy ? "bg-legacy-accent" : "bg-legacy-danger"}`} />
                  {name}
                </span>
              ))}
          </div>
          {health && (
            <ul className="mt-2 grid gap-0.5 text-xs text-legacy-muted">
              {health.tasks.map((t) => (
                <li key={t.task}>
                  {t.task}: {t.provider} / {t.model}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Cost (last {cost?.sinceHours ?? 24}h)</p>
          {cost ? (
            <>
              <p className="mt-1.5 flex items-center gap-1.5 text-lg font-semibold text-legacy-ink">
                <CircleDollarSign size={16} className="text-legacy-accent" />
                ${cost.totalUsd.toFixed(4)}
                {cost.totalInr ? <span className="text-xs font-normal text-legacy-muted">(₹{cost.totalInr.toFixed(2)})</span> : null}
              </p>
              {cost.byTask.length > 0 && (
                <ul className="mt-1.5 grid gap-0.5 text-xs text-legacy-muted">
                  {cost.byTask.map((b) => (
                    <li key={`${b.taskType}-${b.provider}`}>
                      {b.taskType} ({b.provider}): {b.calls} call{b.calls === 1 ? "" : "s"}, ${b.costUsd.toFixed(4)}
                    </li>
                  ))}
                </ul>
              )}
              {health?.dailyBudgetUsd != null && <p className="mt-2 text-xs text-legacy-muted">Daily budget: ${health.dailyBudgetUsd.toFixed(2)}</p>}
            </>
          ) : (
            <p className="mt-1.5 text-sm text-legacy-muted">Loading…</p>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-legacy-muted">
        <strong className="text-legacy-ink">Note:</strong> Costs are $0/unknown until AI_PRICING_JSON is configured — pricing is never hardcoded.
      </p>
    </Card>
  );
}
