"use client";

import { AlertTriangle, Clock3, Coins, Database, Gauge, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { BarChart } from "@/components/ui/chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { MetricCard } from "@/components/ui/metric-card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";

type Analytics = {
  sinceHours: number;
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalCostInr: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  cacheHitRate: number | null;
  retryCount: number;
  errorRate: number | null;
  validationFailureRate: number | null;
  budgetUtilizationPct: number | null;
  byProvider: { provider: string; model: string; calls: number; costUsd: number }[];
};

type AiHealth = {
  providers: Record<string, { healthy: boolean; detail?: string }>;
  dailyBudgetUsd: number | null;
  maxCostPerApplicationUsd: number | null;
};

type RangeKey = "24" | "168" | "720";
const RANGE_LABEL: Record<RangeKey, string> = { "24": "24h", "168": "7d", "720": "30d" };

export default function AiAnalyticsPage() {
  const apiFetch = useApiFetch();
  const { enabled: demoEnabled, resetCount } = useDemoMode();
  const [range, setRange] = useState<RangeKey>("168");
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [health, setHealth] = useState<AiHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, healthRes] = await Promise.all([
        apiFetch(`/api/ai/analytics?sinceHours=${range}`, { cache: "no-store" }),
        apiFetch("/api/ai/health", { cache: "no-store" }),
      ]);
      if (!analyticsRes.ok) throw new Error("Could not load AI analytics.");
      const analyticsData = await analyticsRes.json();
      const healthData = healthRes.ok ? await healthRes.json() : null;
      setAnalytics(analyticsData.analytics);
      setHealth(healthData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load AI analytics.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, range]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  if (error && !analytics) {
    return (
      <div>
        <PageHeader title="AI Analytics" />
        <ErrorState description={error} onRetry={load} />
      </div>
    );
  }

  const usingMockOnly = (health && Object.entries(health.providers).every(([name, p]) => name === "mock" || !p.healthy)) || demoEnabled;

  return (
    <div>
      <PageHeader
        title="AI Analytics"
        description="Real LLM usage, cost and reliability telemetry from AiUsageEvent — never a quality benchmark for the mock provider."
        actions={
          <Tabs value={range} onValueChange={(v) => setRange(v as RangeKey)}>
            <TabsList>
              {(["24", "168", "720"] as RangeKey[]).map((r) => (
                <TabsTrigger key={r} value={r}>
                  {RANGE_LABEL[r]}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* This range picker drives data fetched elsewhere on the page — empty TabsContent
                panels still need to exist so each trigger's aria-controls resolves to a real node. */}
            {(["24", "168", "720"] as RangeKey[]).map((r) => (
              <TabsContent key={r} value={r} className="sr-only" />
            ))}
          </Tabs>
        }
      />

      {usingMockOnly && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          <span>
            {demoEnabled
              ? "Demo Mode only ever exercises the deterministic mock provider. These numbers describe mock-call volume and shape — never a real production LLM's cost or quality."
              : "No real AI provider is currently healthy — every call below came from the deterministic mock provider, never real production LLM quality or cost."}
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <MetricCard label="Total calls" value={analytics?.totalCalls ?? "—"} icon={Gauge} loading={loading} />
        <MetricCard
          label="Est. spend"
          value={analytics ? `$${analytics.totalCostUsd.toFixed(2)}` : "—"}
          hint={analytics?.totalCostInr != null ? `≈ ₹${analytics.totalCostInr.toFixed(0)}` : undefined}
          icon={Coins}
          loading={loading}
        />
        <MetricCard label="Avg. latency" value={analytics?.avgLatencyMs != null ? `${analytics.avgLatencyMs}ms` : "—"} icon={Clock3} loading={loading} />
        <MetricCard label="P95 latency" value={analytics?.p95LatencyMs != null ? `${analytics.p95LatencyMs}ms` : "—"} icon={Clock3} loading={loading} />
        <MetricCard label="Cache hit rate" value={analytics?.cacheHitRate != null ? `${Math.round(analytics.cacheHitRate * 100)}%` : "—"} icon={Database} loading={loading} />
        <MetricCard label="Retry count" value={analytics?.retryCount ?? "—"} icon={RefreshCw} loading={loading} />
        <MetricCard label="Validation failure rate" value={analytics?.validationFailureRate != null ? `${Math.round(analytics.validationFailureRate * 100)}%` : "—"} icon={ShieldAlert} loading={loading} />
        <MetricCard label="Error rate" value={analytics?.errorRate != null ? `${Math.round(analytics.errorRate * 100)}%` : "—"} icon={AlertTriangle} loading={loading} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Calls by provider / model</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : (analytics?.byProvider ?? []).length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">No AI activity in this window yet.</p>
            ) : (
              <BarChart
                data={(analytics?.byProvider ?? []).map((p) => ({ label: `${p.provider}/${p.model}`, calls: p.calls }))}
                xKey="label"
                series={[{ key: "calls", label: "Calls" }]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Budget utilization</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : analytics?.budgetUtilizationPct == null ? (
              <p className="text-sm text-muted-foreground">No daily budget configured.</p>
            ) : (
              <>
                <Progress value={analytics.budgetUtilizationPct * 100} aria-label={`Daily budget utilization: ${Math.round(analytics.budgetUtilizationPct * 100)}%`} />
                <p className="text-sm text-muted-foreground">
                  {Math.round(analytics.budgetUtilizationPct * 100)}% of the configured daily cap
                  {health?.dailyBudgetUsd != null && ` ($${health.dailyBudgetUsd.toFixed(2)})`}
                </p>
              </>
            )}
            {health?.maxCostPerApplicationUsd != null && (
              <p className="border-t border-border pt-3 text-xs text-muted-foreground">Per-application cap: ${health.maxCostPerApplicationUsd.toFixed(2)}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm font-medium">Provider health</CardTitle>
        </CardHeader>
        <CardContent>
          {loading || !health ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {Object.entries(health.providers).map(([name, p]) => (
                <li key={name}>
                  <Badge variant={p.healthy ? "success" : "secondary"}>
                    {name}: {p.healthy ? "healthy" : "unavailable"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <p className="mt-4 text-xs text-muted-foreground">
        Tokens tracked this window: {analytics?.totalInputTokens?.toLocaleString() ?? "—"} in / {analytics?.totalOutputTokens?.toLocaleString() ?? "—"} out. Cost figures reflect
        configured pricing (`AI_PRICING_JSON`) — an unconfigured model always shows $0, never an invented figure.
      </p>
    </div>
  );
}
