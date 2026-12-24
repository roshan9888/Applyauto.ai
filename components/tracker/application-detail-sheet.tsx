"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ExecutionModeBadge, WorkflowStateBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/sonner";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { canCancel, type TrackerItem } from "./types";

type AuditEvent = { sequence: number; reason: string; occurredAt: string };
type ApplicationDetail = {
  job: { title: string; company: string; location?: string; url?: string };
  matchResult: { score: number } | null;
  reviews: { id: string; approval: { id: string; mode: string; attempt: { status: string } | null } | null }[];
  auditEvents: AuditEvent[];
};

export function ApplicationDetailSheet({
  item,
  open,
  onOpenChange,
  onChanged,
}: {
  item: TrackerItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const apiFetch = useApiFetch();
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    let cancelled = false;
    setLoading(true);
    setDetail(null);
    apiFetch(`/api/tracker/${item.applicationId}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load this application.");
        const data = await res.json();
        if (!cancelled) setDetail(data.application);
      })
      .catch(() => !cancelled && toast.error("Could not load this application's detail."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, item, apiFetch]);

  async function handleCancel() {
    if (!item) return;
    setCancelling(true);
    try {
      const res = await apiFetch(`/api/jobs/${item.jobId}/cancel`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Cancelled from the application detail view." }) });
      if (!res.ok) throw new Error("Could not cancel this application.");
      toast.success("Application cancelled");
      onChanged();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel this application.");
    } finally {
      setCancelling(false);
      setConfirmCancel(false);
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="overflow-y-auto sm:max-w-xl">
          {item && (
            <>
              <SheetHeader>
                <SheetTitle>{item.title}</SheetTitle>
                <SheetDescription>{item.company}</SheetDescription>
              </SheetHeader>

              <div className="flex flex-wrap items-center gap-2">
                <WorkflowStateBadge state={item.state} />
                {item.executionMode && <ExecutionModeBadge mode={item.executionMode} />}
                {item.matchScore != null && <span className="text-xs font-medium text-muted-foreground">{item.matchScore}% compatibility</span>}
              </div>

              {loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-2/3" />
                </div>
              ) : detail ? (
                <div className="space-y-4">
                  <Separator />
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reviews &amp; approvals</p>
                    {detail.reviews.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No review has been prepared yet.</p>
                    ) : (
                      <ul className="space-y-2">
                        {detail.reviews.map((r) => (
                          <li key={r.id} className="rounded-md border border-border px-3 py-2 text-sm">
                            <p className="font-medium">Review {r.id.slice(-8)}</p>
                            {r.approval ? (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                Approval mode: {r.approval.mode === "live" ? "live (rejected)" : r.approval.mode}
                                {r.approval.attempt ? ` — attempt ${r.approval.attempt.status}` : ""}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-xs text-muted-foreground">No approval granted for this review.</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <Separator />
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Activity timeline</p>
                    <ol className="space-y-2 border-l border-border pl-3">
                      {detail.auditEvents.map((e) => (
                        <li key={e.sequence} className="relative text-sm">
                          <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
                          <p>{e.reason}</p>
                          <p className="text-xs text-muted-foreground">{new Date(e.occurredAt).toLocaleString()}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              ) : null}

              <SheetFooter>
                <Button variant="outline" asChild>
                  <Link href={`/jobs/${item.jobId}`}>Open job</Link>
                </Button>
                {(item.state === "READY_FOR_REVIEW" || item.state === "APPROVED" || item.state === "UNKNOWN") && (
                  <Button asChild>
                    <Link href={`/review/${item.jobId}`}>Open in Review Center</Link>
                  </Button>
                )}
                {canCancel(item.state) && (
                  <Button variant="destructive" onClick={() => setConfirmCancel(true)}>
                    Cancel application
                  </Button>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this application?"
        description="This revokes any unused approval and cannot be undone from here."
        confirmLabel="Cancel application"
        destructive
        busy={cancelling}
        onConfirm={handleCancel}
      />
    </>
  );
}
