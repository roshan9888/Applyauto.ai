import type { WorkflowState } from "@prisma/client";
import { cn } from "@/lib/utils";
import { badgeVariants } from "./badge";

/**
 * One canonical label + tone per WorkflowState, used everywhere a state is
 * shown (dashboard, tracker, review center, job workspace) so the same state
 * never reads differently in two places. "Simulated"/"synthetic" execution is
 * never relabeled to imply a real employer outcome — SUBMITTED always reads
 * as itself; the execution mode (simulated vs synthetic_employer) is shown
 * separately wherever it's known (see ExecutionModeBadge below).
 */
export const WORKFLOW_STATE_META: Record<WorkflowState, { label: string; variant: "default" | "secondary" | "outline" | "success" | "warning" | "destructive" | "info" }> = {
  IMPORTED: { label: "Imported", variant: "secondary" },
  QUEUED: { label: "Queued", variant: "secondary" },
  PROCESSING: { label: "Processing", variant: "info" },
  ANALYZED: { label: "Analyzed", variant: "info" },
  NEEDS_INPUT: { label: "Needs input", variant: "warning" },
  DOCUMENTS_READY: { label: "Documents ready", variant: "info" },
  READY_FOR_REVIEW: { label: "Ready for review", variant: "default" },
  APPROVED: { label: "Approved", variant: "default" },
  SUBMITTING: { label: "Submitting", variant: "info" },
  SUBMITTED: { label: "Submitted", variant: "success" },
  UNKNOWN: { label: "Unknown outcome", variant: "warning" },
  FAILED: { label: "Failed", variant: "destructive" },
  SKIPPED: { label: "Skipped", variant: "secondary" },
  CANCELLED: { label: "Cancelled", variant: "secondary" },
};

export function WorkflowStateBadge({ state, className }: { state: WorkflowState; className?: string }) {
  const meta = WORKFLOW_STATE_META[state];
  return <span className={cn(badgeVariants({ variant: meta.variant }), className)}>{meta.label}</span>;
}

/** Execution mode is always shown alongside an outcome, never folded into it — "simulated" and "synthetic employer" must never read like a real submission. */
export function ExecutionModeBadge({ mode, className }: { mode: "simulated" | "synthetic_employer" | "live"; className?: string }) {
  const label = mode === "simulated" ? "Simulated" : mode === "synthetic_employer" ? "Synthetic employer" : "Live";
  return (
    <span className={cn(badgeVariants({ variant: mode === "live" ? "destructive" : "outline" }), className)} title="Every execution in this build is simulated or run against a local synthetic-employer fixture — never a real employer.">
      {label}
    </span>
  );
}
