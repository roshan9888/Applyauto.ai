"use client";

import {
  Activity,
  Briefcase,
  CheckCircle2,
  Clock,
  DollarSign,
  FileQuestion,
  FlaskConical,
  Gauge,
  PlusCircle,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarChart, DonutChart, LineChart } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { MetricCard } from "@/components/ui/metric-card";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkflowStateBadge } from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shell/page-header";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { useApiFetch } from "@/components/demo/use-api-fetch";

type WorkflowState =
  | "IMPORTED"
  | "QUEUED"
  | "PROCESSING"
  | "ANALYZED"
  | "NEEDS_INPUT"
  | "DOCUMENTS_READY"
  | "READY_FOR_REVIEW"
  | "APPROVED"
  | "SUBMITTING"
  | "SUBMITTED"
  | "UNKNOWN"
  | "FAILED"
  | "SKIPPED"
  | "CANCELLED";

const WORKFLOW_STATES: WorkflowState[] = [
  "IMPORTED",
  "QUEUED",
  "PROCESSING",
  "ANALYZED",
  "NEEDS_INPUT",
  "DOCUMENTS_READY",
  "READY_FOR_REVIEW",
  "APPROVED",
  "SUBMITTING",
  "SUBMITTED",
  "UNKNOWN",
  "FAILED",
  "SKIPPED",
  "CANCELLED",
];

type TrackerItem = {
  applicationId: string;
  jobId: string;
  company: string;
  title: string;
  state: WorkflowState;
  matchScore: number | null;
  executionMode: "simulated" | "synthetic_employer" | "live" | null;
  lastActivityAt: string;
};

type DateRange = "today" | "7d" | "30d";
const RANGE_HOURS: Record<DateRange, number> = { today: 24, "7d": 24 * 7, "30d": 24 * 30 };

export default function OverviewPage() {
  const [range, setRange] = useState<DateRange>("7d");
  const [stateCounts, setStateCounts] = useState<Record<WorkflowState, number> | null>(null);
  const [recent, setRecent] = useState<TrackerItem[] | null>(null);
  const [costUsd, setCostUsd] = useState<number | null>(null);
  const [ready, setReady] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const apiFetch = useApiFetch();
  const { enabled: demoEnabled, enable: enableDemo, resetCount } = useDemoMode();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function load() {
      try {
        const [countsEntries, recentRes, costRes, readyRes] = await Promise.all([
          Promise.all(
            WORKFLOW_STATES.map(async (state) => {
              const res = await apiFetch(`/api/tracker?state=${state}&pageSize=1`, { cache: "no-store" });
              if (!res.ok) throw new Error("Could not load tracker counts.");
              const data = await res.json();
              return [state, data.total as number] as const;
            }),
          ),
          apiFetch("/api/tracker?pageSize=200&sort=updatedAt", { cache: "no-store" }),
          apiFetch(`/api/ai/cost-summary?sinceHours=${RANGE_HOURS[range]}`, { cache: "no-store" }),
          apiFetch("/api/ready", { cache: "no-store" }),
        ]);
        if (cancelled) return;

        if (!recentRes.ok) throw new Error("Could not load recent application activity.");
        const recentData = await recentRes.json();
        const cost = costRes.ok ? await costRes.json() : null;
        const readyData = readyRes.status === 503 || readyRes.ok ? await readyRes.json() : null;

        setStateCounts(Object.fromEntries(countsEntries) as Record<WorkflowState, number>);
        setRecent(recentData.items ?? []);
        setCostUsd(cost?.summary?.totalUsd ?? null);
        setReady(readyData);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the dashboard.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [range, apiFetch, resetCount]);

  const totalJobs = useMemo(() => (stateCounts ? Object.values(stateCounts).reduce((a, b) => a + b, 0) : null), [stateCounts]);
  const pendingReviews = stateCounts?.READY_FOR_REVIEW ?? null;
  const needsInput = stateCounts?.NEEDS_INPUT ?? null;
  const preparedApplications = useMemo(() => {
    if (!stateCounts) return null;
    return (
      stateCounts.READY_FOR_REVIEW + stateCounts.APPROVED + stateCounts.SUBMITTING + stateCounts.SUBMITTED + stateCounts.DOCUMENTS_READY
    );
  }, [stateCounts]);
  const activeTasks = useMemo(() => {
    if (!ready?.workerHealth?.tasksByStatus) return null;
    const byStatus = ready.workerHealth.tasksByStatus as Record<string, number>;
    return (byStatus.running ?? 0) + (byStatus.pending ?? 0);
  }, [ready]);

  const scored = useMemo(() => (recent ?? []).filter((r) => r.matchScore != null), [recent]);
  const avgScore = useMemo(
    () => (scored.length > 0 ? Math.round(scored.reduce((sum, r) => sum + (r.matchScore ?? 0), 0) / scored.length) : null),
    [scored],
  );

  const scoreDistribution = useMemo(() => {
    const buckets = [
      { label: "0-39", min: 0, max: 40 },
      { label: "40-59", min: 40, max: 60 },
      { label: "60-79", min: 60, max: 80 },
      { label: "80-100", min: 80, max: 101 },
    ];
    return buckets.map((b) => ({
      range: b.label,
      count: scored.filter((r) => (r.matchScore ?? -1) >= b.min && (r.matchScore ?? -1) < b.max).length,
    }));
  }, [scored]);

  const workflowDonut = useMemo(() => {
    if (!stateCounts) return [];
    return WORKFLOW_STATES.filter((s) => stateCounts[s] > 0).map((s) => ({ name: s.replace(/_/g, " "), value: stateCounts[s] }));
  }, [stateCounts]);

  const activityOverTime = useMemo(() => {
    if (!recent) return [];
    const days = range === "today" ? 1 : range === "7d" ? 7 : 30;
    const buckets = new Map<string, number>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      buckets.set(d.toISOString().slice(0, 10), 0);
    }
    for (const item of recent) {
      const key = item.lastActivityAt.slice(0, 10);
      if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    return Array.from(buckets.entries()).map(([date, count]) => ({ date: date.slice(5), count }));
  }, [recent, range]);

  if (error) {
    return (
      <div>
        <PageHeader title="Overview" />
        <ErrorState description={error} onRetry={() => setRange((r) => r)} />
      </div>
    );
  }

  const isEmpty = !loading && totalJobs === 0;

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Real data across every imported job and application — nothing on this page is simulated or invented."
        actions={
          <>
            <Tabs value={range} onValueChange={(v) => setRange(v as DateRange)}>
              <TabsList>
                <TabsTrigger value="today">Today</TabsTrigger>
                <TabsTrigger value="7d">7 days</TabsTrigger>
                <TabsTrigger value="30d">30 days</TabsTrigger>
              </TabsList>
              {/* This range picker drives data fetched elsewhere on the page rather than
                  switching content inside the Tabs tree itself — empty TabsContent panels
                  still need to exist so each trigger's aria-controls resolves to a real node. */}
              <TabsContent value="today" className="sr-only" />
              <TabsContent value="7d" className="sr-only" />
              <TabsContent value="30d" className="sr-only" />
            </Tabs>
            <Button asChild size="sm" className="gap-1.5">
              <Link href="/jobs/add">
                <PlusCircle className="h-3.5 w-3.5" aria-hidden />
                Add Jobs
              </Link>
            </Button>
          </>
        }
      />

      {isEmpty && !demoEnabled ? (
        <EmptyState
          icon={Briefcase}
          title="No jobs imported yet"
          description="Paste a job URL or import a CSV batch to get started — ApplyPilot never discovers jobs on its own. Or explore a fully populated workspace with synthetic data."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button asChild size="sm">
                <Link href="/jobs/add">
                  <PlusCircle className="h-3.5 w-3.5" aria-hidden />
                  Add your first job
                </Link>
              </Button>
              <Button variant="outline" size="sm" onClick={enableDemo}>
                <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                Explore with Demo Mode
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <MetricCard label="Total imported jobs" value={totalJobs ?? "—"} icon={Briefcase} loading={loading} />
            <MetricCard label="Prepared applications" value={preparedApplications ?? "—"} icon={CheckCircle2} loading={loading} />
            <MetricCard label="Pending reviews" value={pendingReviews ?? "—"} icon={Clock} loading={loading} hint={pendingReviews ? "Awaiting your approval" : undefined} />
            <MetricCard label="Jobs requiring input" value={needsInput ?? "—"} icon={FileQuestion} loading={loading} />
            <MetricCard label="Avg. compatibility score" value={avgScore != null ? `${avgScore}%` : "—"} icon={Gauge} loading={loading} hint="Internal match score, not an employer ATS score" />
            <MetricCard
              label={`AI spend (${range === "today" ? "24h" : range === "7d" ? "7d" : "30d"})`}
              value={costUsd != null ? `$${costUsd.toFixed(2)}` : "—"}
              icon={DollarSign}
              loading={loading}
            />
            <MetricCard label="Active background tasks" value={activeTasks ?? "—"} icon={Activity} loading={loading} />
            <MetricCard
              label="System health"
              value={ready ? (ready.ready ? "Operational" : "Degraded") : "—"}
              icon={Gauge}
              loading={loading}
              hint={ready && !ready.ready ? "See Settings for details" : undefined}
            />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-sm font-medium">Activity over time</CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <Skeleton className="h-60 w-full" />
                ) : (
                  <LineChart data={activityOverTime} xKey="date" series={[{ key: "count", label: "Applications touched" }]} />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Workflow distribution</CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? <Skeleton className="h-60 w-full" /> : workflowDonut.length > 0 ? <DonutChart data={workflowDonut} /> : <p className="py-16 text-center text-sm text-muted-foreground">No applications yet.</p>}
              </CardContent>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm font-medium">Recent application activity</CardTitle>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/applications">View all</Link>
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                {loading ? (
                  <div className="space-y-2 p-4">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Skeleton key={i} className="h-10 w-full" />
                    ))}
                  </div>
                ) : (recent ?? []).length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">No recent activity.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {(recent ?? []).slice(0, 8).map((item) => (
                      <li key={item.applicationId}>
                        <Link href={`/jobs/${item.jobId}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{item.title}</p>
                            <p className="truncate text-xs text-muted-foreground">{item.company}</p>
                          </div>
                          <WorkflowStateBadge state={item.state} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Match score distribution</CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? <Skeleton className="h-48 w-full" /> : scored.length > 0 ? <BarChart data={scoreDistribution} xKey="range" series={[{ key: "count", label: "Jobs" }]} height={200} /> : <p className="py-12 text-center text-sm text-muted-foreground">No scored jobs yet.</p>}
              </CardContent>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <QuickAction href="/jobs/add" icon={PlusCircle} label="Add jobs" />
            <QuickAction href="/review" icon={Clock} label="Review pending approvals" />
            <QuickAction href="/applications" icon={Search} label="Browse applications" />
          </div>
        </>
      )}
    </div>
  );
}

function QuickAction({ href, icon: Icon, label }: { href: string; icon: typeof PlusCircle; label: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-md border border-border bg-card px-4 py-3 text-sm font-medium transition-colors hover:bg-muted/50">
      <Icon className="h-4 w-4 text-primary" aria-hidden />
      {label}
    </Link>
  );
}
