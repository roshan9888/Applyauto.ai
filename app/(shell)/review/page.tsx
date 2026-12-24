"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ClipboardCheck, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ExecutionModeBadge } from "@/components/ui/status-badge";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import type { TrackerItem } from "@/components/tracker/types";

type ReconciliationRow = TrackerItem & { attemptId: string };

function ReviewRow({ item, badge }: { item: TrackerItem; badge?: React.ReactNode }) {
  return (
    <Link
      href={`/review/${item.jobId}`}
      className="flex items-center justify-between gap-4 rounded-md border border-border px-4 py-3 text-sm transition-colors hover:bg-muted/50"
    >
      <div className="min-w-0">
        <p className="truncate font-medium">{item.title}</p>
        <p className="truncate text-xs text-muted-foreground">{item.company}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {item.matchScore != null && <span className="text-xs font-medium text-muted-foreground">{item.matchScore}% match</span>}
        {item.executionMode && <ExecutionModeBadge mode={item.executionMode} />}
        {badge}
      </div>
    </Link>
  );
}

export default function ReviewCenterPage() {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();
  const [ready, setReady] = useState<TrackerItem[]>([]);
  const [approved, setApproved] = useState<TrackerItem[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [readyRes, approvedRes, unknownRes, reconRes] = await Promise.all([
        apiFetch("/api/tracker?state=READY_FOR_REVIEW&pageSize=50&sort=updatedAt", { cache: "no-store" }),
        apiFetch("/api/tracker?state=APPROVED&pageSize=50&sort=updatedAt", { cache: "no-store" }),
        apiFetch("/api/tracker?state=UNKNOWN&pageSize=50&sort=updatedAt", { cache: "no-store" }),
        apiFetch("/api/reconciliation", { cache: "no-store" }),
      ]);
      if (!readyRes.ok || !approvedRes.ok || !unknownRes.ok || !reconRes.ok) throw new Error("Could not load the Review Center.");
      const readyData = await readyRes.json();
      const approvedData = await approvedRes.json();
      const unknownData = await unknownRes.json();
      const reconData = (await reconRes.json()) as { attempts: { id: string; applicationId: string }[] };

      setReady(readyData.items ?? []);
      setApproved(approvedData.items ?? []);
      const unknownItems: TrackerItem[] = unknownData.items ?? [];
      setReconciliation(
        unknownItems
          .map((item) => {
            const attempt = reconData.attempts.find((a) => a.applicationId === item.applicationId);
            return attempt ? { ...item, attemptId: attempt.id } : null;
          })
          .filter((row): row is ReconciliationRow => row !== null),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the Review Center.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  const totalCount = ready.length + approved.length + reconciliation.length;

  return (
    <div>
      <PageHeader title="Review Center" description="Every application awaiting your explicit approval — nothing here is submitted without it." />

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : error ? (
        <ErrorState title="Could not load the Review Center" description={error} onRetry={load} />
      ) : totalCount === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Nothing needs your attention" description="Applications land here once browser inspection has prepared them for review." />
      ) : (
        <div className="space-y-6">
          {reconciliation.length > 0 && (
            <Card className="border-warning/40">
              <CardHeader className="flex flex-row items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <CardTitle className="text-sm font-medium">Needs reconciliation ({reconciliation.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {reconciliation.map((item) => (
                  <ReviewRow key={item.applicationId} item={item} />
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="text-sm font-medium">Ready for review ({ready.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {ready.length === 0 ? (
                <p className="text-sm text-muted-foreground">No applications are currently ready for review.</p>
              ) : (
                ready.map((item) => <ReviewRow key={item.applicationId} item={item} />)
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="text-sm font-medium">Approved — awaiting execution ({approved.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {approved.length === 0 ? (
                <p className="text-sm text-muted-foreground">No applications are currently approved and waiting to execute.</p>
              ) : (
                approved.map((item) => <ReviewRow key={item.applicationId} item={item} />)
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
