"use client";

import { AlertTriangle, CheckCircle2, Database, FlaskConical, Info, Server, ShieldCheck, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/theme-toggle";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";

type Ready = {
  ready: boolean;
  database: { ok: boolean; latencyMs: number; error?: string };
  redis: { ok: boolean; latencyMs: number; error?: string };
  queues: Record<string, { waiting: number; active: number; delayed: number; failed: number } | { error: string }>;
  workerHealth: { tasksByStatus: Record<string, number>; averageProcessingDurationMs: number | null };
  aiProviders: Record<string, { healthy: boolean; detail?: string }> | { error: string };
};
type AiHealth = { tasks: { task: string; provider: string; model: string }[]; fallbackEnabled: boolean; dailyBudgetUsd: number | null; maxCostPerApplicationUsd: number | null };

function StatusDot({ ok }: { ok: boolean }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${ok ? "bg-success" : "bg-destructive"}`} />;
}

export default function SettingsPage() {
  const apiFetch = useApiFetch();
  const { enabled: demoEnabled, enable: enableDemo, disable: disableDemo, reset: resetDemo, resetCount } = useDemoMode();
  const [ready, setReady] = useState<Ready | null>(null);
  const [aiHealth, setAiHealth] = useState<AiHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [readyRes, healthRes] = await Promise.all([apiFetch("/api/ready", { cache: "no-store" }), apiFetch("/api/ai/health", { cache: "no-store" })]);
      const readyData = readyRes.status === 503 || readyRes.ok ? await readyRes.json() : null;
      if (!readyData) throw new Error("Could not load system health.");
      setReady(readyData);
      setAiHealth(healthRes.ok ? await healthRes.json() : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load system health.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Settings" description="Appearance, AI providers, spending limits, browser preferences and system health." />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Appearance</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div>
            <p className="text-sm">Theme</p>
            <p className="text-xs text-muted-foreground">Dark, light or system — your choice is saved to this browser.</p>
          </div>
          <ThemeToggle />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center gap-2 space-y-0">
          <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
          <CardTitle className="text-sm font-medium">Demo Mode</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm">{demoEnabled ? "Currently viewing synthetic demo data" : "Explore the full workspace with synthetic data"}</p>
            <p className="text-xs text-muted-foreground">20 fictional jobs, a synthetic candidate, and simulated activity — never a real employer, LLM call or submission.</p>
          </div>
          <div className="flex gap-2">
            {demoEnabled && (
              <Button variant="outline" size="sm" onClick={resetDemo}>
                Reset demo data
              </Button>
            )}
            <Button variant={demoEnabled ? "outline" : "default"} size="sm" onClick={demoEnabled ? disableDemo : enableDemo}>
              {demoEnabled ? "Exit Demo Mode" : "Enter Demo Mode"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">AI providers &amp; spending limits</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {(aiHealth?.tasks ?? []).map((t) => (
                  <div key={t.task} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                    <span className="capitalize">{t.task.replace(/_/g, " ")}</span>
                    <Badge variant="secondary">
                      {t.provider} / {t.model}
                    </Badge>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-4 border-t border-border pt-3 text-sm text-muted-foreground">
                <span>Daily budget: {aiHealth?.dailyBudgetUsd != null ? `$${aiHealth.dailyBudgetUsd.toFixed(2)}` : "not configured"}</span>
                <span>Per-application cap: {aiHealth?.maxCostPerApplicationUsd != null ? `$${aiHealth.maxCostPerApplicationUsd.toFixed(2)}` : "not configured"}</span>
                <span>Fallback provider: {aiHealth?.fallbackEnabled ? "enabled" : "disabled"}</span>
              </div>
              <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                Provider selection, model and spending caps are configured server-side via environment variables (see docs/LLM_PROVIDERS.md) — never editable from this UI, and API keys are never returned here.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center gap-2 space-y-0">
          <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden />
          <CardTitle className="text-sm font-medium">Submission safety</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span>Live submission</span>
            <Badge variant="destructive">Disabled (LIVE_SUBMISSION_ENABLED=false)</Badge>
          </div>
          <div className="flex items-center justify-between">
            <span>Approval required before any execution</span>
            <Badge variant="success">Always enforced</Badge>
          </div>
          <p className="pt-1 text-xs text-muted-foreground">
            There is no control anywhere in this product, including here, that enables a real employer submission. Every execution is simulated or run against a local
            synthetic-employer fixture.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Privacy &amp; data retention</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5 text-sm text-muted-foreground">
          <p>Candidate data lives only in your local Postgres instance — never synced to a third party.</p>
          <p>Resume files and profile facts stay on this machine; nothing is uploaded for Demo Mode, which never touches your real data.</p>
          <p>API keys are read from environment variables on the server only and are never sent to this browser.</p>
        </CardContent>
      </Card>

      {error && !ready ? (
        <ErrorState description={error} onRetry={load} />
      ) : (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Server className="h-4 w-4 text-muted-foreground" aria-hidden />
              System health
            </CardTitle>
            {ready && (
              <Badge variant={ready.ready ? "success" : "destructive"}>
                {ready.ready ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <XCircle className="h-3 w-3" aria-hidden />}
                {ready.ready ? "Operational" : "Degraded"}
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <Skeleton className="h-40 w-full" />
            ) : ready ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                    <StatusDot ok={ready.database.ok} />
                    <Database className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    PostgreSQL — {ready.database.ok ? `${ready.database.latencyMs}ms` : ready.database.error}
                  </div>
                  <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                    <StatusDot ok={ready.redis.ok} />
                    Redis — {ready.redis.ok ? `${ready.redis.latencyMs}ms` : ready.redis.error}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">Queue depth</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(ready.queues).map(([name, q]) => (
                      <div key={name} className="flex items-center justify-between rounded-md border border-border px-3 py-1.5 text-xs">
                        <span className="capitalize">{name.replace(/_/g, " ")}</span>
                        {"error" in q ? (
                          <span className="flex items-center gap-1 text-destructive-text">
                            <AlertTriangle className="h-3 w-3" aria-hidden />
                            {q.error}
                          </span>
                        ) : (
                          <span className="tabular-nums text-muted-foreground">
                            {q.waiting}w / {q.active}a / {q.failed}f
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
                  {Object.entries(ready.workerHealth.tasksByStatus).map(([status, count]) => (
                    <span key={status}>
                      {count} {status}
                    </span>
                  ))}
                  {ready.workerHealth.averageProcessingDurationMs != null && <span>avg {Math.round(ready.workerHealth.averageProcessingDurationMs)}ms</span>}
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
