"use client";

import { Activity, AlertTriangle, Clock3, Globe, Timer } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { MetricCard } from "@/components/ui/metric-card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";
import { InspectionSessionCard, SessionStatusBadge, type InspectionTrackerItem } from "@/components/browser/inspection-session-card";

type TelemetrySummary = { totalEvents: number; byKind: Record<string, number>; avgDurationMs: number | null; crashes: number };
type SessionRow = { id: string; applicationId: string; status: string; openedAt: string; closedAt: string | null };

const INSPECTABLE_STATES = ["ANALYZED", "DOCUMENTS_READY", "NEEDS_INPUT", "READY_FOR_REVIEW"];

export default function BrowserMonitorPage() {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();
  const [summary, setSummary] = useState<TelemetrySummary | null>(null);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [items, setItems] = useState<InspectionTrackerItem[]>([]);
  const [reinspecting, setReinspecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [telemetryRes, trackerRes] = await Promise.all([
        apiFetch("/api/browser/telemetry", { cache: "no-store" }),
        apiFetch("/api/tracker?pageSize=100&sort=updatedAt", { cache: "no-store" }),
      ]);
      if (!telemetryRes.ok) throw new Error("Could not load browser telemetry.");
      if (!trackerRes.ok) throw new Error("Could not load application data.");
      const telemetry = await telemetryRes.json();
      const tracker = await trackerRes.json();
      setSummary(telemetry.summary);
      setSessions(telemetry.sessions ?? []);
      setItems((tracker.items ?? []).filter((i: InspectionTrackerItem) => INSPECTABLE_STATES.includes(i.state)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the browser monitor.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  const activeSessions = useMemo(() => (sessions ?? []).filter((s) => s.status !== "closed"), [sessions]);

  async function reinspect(jobId: string) {
    setReinspecting(jobId);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/inspect`, { method: "POST" });
      if (!res.ok) throw new Error("Reinspection failed.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reinspection failed.");
    } finally {
      setReinspecting(null);
    }
  }

  if (error && !summary) {
    return (
      <div>
        <PageHeader title="Browser Monitor" />
        <ErrorState description={error} onRetry={load} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Browser Monitor"
        description="Sanitized, inspection-only visibility into form discovery — never credentials, cookies or screenshots, and never a fill/click/submit action against a real posting."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard label="Telemetry events (24h)" value={summary?.totalEvents ?? "—"} icon={Activity} loading={loading} />
        <MetricCard label="Avg. session duration" value={summary?.avgDurationMs != null ? `${(summary.avgDurationMs / 1000).toFixed(1)}s` : "—"} icon={Timer} loading={loading} />
        <MetricCard label="Active sessions" value={activeSessions.length} icon={Globe} loading={loading} />
        <MetricCard label="Session crashes (24h)" value={summary?.crashes ?? 0} icon={AlertTriangle} loading={loading} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm font-medium">Session activity</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (sessions ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No browser sessions recorded yet — inspect a job from its detail page to start one.</p>
          ) : (
            <ul className="divide-y divide-border">
              {(sessions ?? []).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <Clock3 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    <span className="font-mono text-xs text-muted-foreground">{s.id}</span>
                  </div>
                  <SessionStatusBadge status={s.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="mt-6">
        <h2 className="mb-3 text-sm font-medium text-foreground">Inspectable applications</h2>
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={Globe} title="Nothing to inspect right now" description="Once a job's AI analysis is ready, it will appear here for browser inspection." />
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <InspectionSessionCard key={item.applicationId} item={item} busy={reinspecting === item.jobId} onReinspect={() => reinspect(item.jobId)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
