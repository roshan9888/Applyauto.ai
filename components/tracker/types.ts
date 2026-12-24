import type { WorkflowState } from "@prisma/client";

export type ExecutionMode = "simulated" | "synthetic_employer" | "live";
export type ApprovalStatus = "consumed" | "revoked" | "active" | null;
export type AttemptStatus = "dispatching" | "unknown" | "confirmed" | "rejected" | "failed" | null;

export type TrackerItem = {
  applicationId: string;
  jobId: string;
  company: string;
  title: string;
  state: WorkflowState;
  matchScore: number | null;
  preparedAt: string | null;
  reviewedAt: string | null;
  approvalStatus: ApprovalStatus;
  executionMode: ExecutionMode | null;
  confirmationStatus: AttemptStatus;
  lastActivityAt: string;
  errorReason: string | null;
};

export type KanbanColumnKey = "imported" | "preparing" | "needs_input" | "ready_for_review" | "approved" | "simulated" | "unknown" | "failed" | "cancelled";

/**
 * A view over WorkflowState, never a second source of truth for it — every
 * card's real state is always the backend's WorkflowState; this mapping only
 * decides which column renders it. See docs/UI_AUDIT.md §6.
 */
export const KANBAN_COLUMNS: { key: KanbanColumnKey; label: string; states: WorkflowState[] }[] = [
  { key: "imported", label: "Imported", states: ["IMPORTED"] },
  { key: "preparing", label: "Preparing", states: ["QUEUED", "PROCESSING", "ANALYZED", "DOCUMENTS_READY"] },
  { key: "needs_input", label: "Needs Input", states: ["NEEDS_INPUT"] },
  { key: "ready_for_review", label: "Ready for Review", states: ["READY_FOR_REVIEW"] },
  { key: "approved", label: "Approved", states: ["APPROVED"] },
  { key: "simulated", label: "Simulated", states: ["SUBMITTING", "SUBMITTED"] },
  { key: "unknown", label: "Unknown", states: ["UNKNOWN"] },
  { key: "failed", label: "Failed", states: ["FAILED"] },
  { key: "cancelled", label: "Cancelled", states: ["CANCELLED", "SKIPPED"] },
];

export function columnForState(state: WorkflowState): KanbanColumnKey {
  return KANBAN_COLUMNS.find((c) => c.states.includes(state))?.key ?? "imported";
}

export const TERMINAL_STATES: WorkflowState[] = ["SUBMITTED", "FAILED", "CANCELLED", "SKIPPED"];
export function canCancel(state: WorkflowState): boolean {
  return !TERMINAL_STATES.includes(state);
}
