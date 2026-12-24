"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, FileSearch } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/sonner";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { ReviewSummary, type ReviewSnapshot } from "@/components/review/review-summary";
import { ApprovalPanel, type ApprovalInfo } from "@/components/review/approval-panel";
import { ReconciliationPanel } from "@/components/review/reconciliation-panel";

type Job = { id: string; title: string; company: string; location?: string; applyUrl: string };

export default function ReviewDetailPage() {
  const params = useParams<{ id: string }>();
  const jobId = params.id;
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();

  const [job, setJob] = useState<Job | null>(null);
  const [review, setReview] = useState<ReviewSnapshot | null>(null);
  const [approval, setApproval] = useState<ApprovalInfo>(null);
  const [reconcileAttemptId, setReconcileAttemptId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jobRes, reviewRes] = await Promise.all([
        apiFetch(`/api/jobs/${jobId}`, { cache: "no-store" }),
        apiFetch(`/api/jobs/${jobId}/review`, { cache: "no-store" }),
      ]);
      if (!jobRes.ok) throw new Error("Job not found.");
      const jobData = await jobRes.json();
      setJob(jobData.job);

      if (!reviewRes.ok) throw new Error("Could not load the review.");
      const reviewData = (await reviewRes.json()) as { review: ReviewSnapshot | null; approval: ApprovalInfo };
      setReview(reviewData.review);
      setApproval(reviewData.approval);

      if (reviewData.review) {
        const reconRes = await apiFetch("/api/reconciliation", { cache: "no-store" });
        if (reconRes.ok) {
          const reconData = (await reconRes.json()) as { attempts: { id: string; applicationId: string }[] };
          const pending = reconData.attempts.find((a) => a.applicationId === reviewData.review!.applicationId);
          setReconcileAttemptId(pending?.id ?? null);
        }
      } else {
        setReconcileAttemptId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this application.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, jobId]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  async function prepareReview() {
    setPreparing(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/review`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not prepare the review.");
      toast.success("Review prepared");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not prepare the review. Make sure browser inspection has run for this application.");
    } finally {
      setPreparing(false);
    }
  }

  async function cancelApplication() {
    setCancelling(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from Review Center" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not cancel this application.");
      toast.success("Application cancelled");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel this application.");
    } finally {
      setCancelling(false);
      setCancelOpen(false);
    }
  }

  if (loading) {
    return (
      <div>
        <PageHeader title="Review" description="Loading this application's review…" />
        <div className="space-y-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }

  if (error || !job) {
    return (
      <div>
        <PageHeader title="Review" />
        <ErrorState title="Could not load this review" description={error ?? undefined} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={job.title}
        description={job.company}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/jobs/${jobId}`}>Reinspect form</Link>
            </Button>
            <Button variant="destructive" onClick={() => setCancelOpen(true)}>
              Cancel application
            </Button>
          </>
        }
      />

      <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          This workspace never submits a real application. Approval only ever enables a <strong>simulated</strong> outcome or a run against a local{" "}
          <strong>synthetic-employer</strong> fixture — live execution has no working implementation and is rejected everywhere it could be requested.
        </span>
      </div>

      {reconcileAttemptId && <ReconciliationPanel jobId={jobId} attemptId={reconcileAttemptId} onChanged={load} />}

      {review ? (
        <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
          <ReviewSummary review={review} />
          <div className="space-y-4">
            <ApprovalPanel jobId={jobId} reviewId={review.id} payloadDigest={review.payloadDigest} approval={approval} onChanged={load} />
          </div>
        </div>
      ) : (
        <EmptyState
          icon={FileSearch}
          title="No review prepared yet"
          description="Browser inspection must produce a current application plan before a review snapshot can be prepared."
          action={
            <Button onClick={prepareReview} busy={preparing} disabled={preparing}>
              Prepare review
            </Button>
          }
        />
      )}

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this application?"
        description="This revokes any unused approval and cannot be undone from here."
        confirmLabel="Cancel application"
        destructive
        busy={cancelling}
        onConfirm={cancelApplication}
      />
    </div>
  );
}
