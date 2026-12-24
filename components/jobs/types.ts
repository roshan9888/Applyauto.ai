import type { WorkflowState } from "@prisma/client";

export type JobTrackerItem = {
  applicationId: string;
  jobId: string;
  company: string;
  title: string;
  state: WorkflowState;
  matchScore: number | null;
  preparedAt: string | null;
  reviewedAt: string | null;
  approvalStatus: "consumed" | "revoked" | "active" | null;
  executionMode: "simulated" | "synthetic_employer" | "live" | null;
  confirmationStatus: string | null;
  lastActivityAt: string;
  errorReason: string | null;
};

export type JobsView = "table" | "grid";

export type JobsFilters = {
  search: string;
  state: WorkflowState | "ALL";
  minScore: number;
  maxScore: number;
};

export const DEFAULT_FILTERS: JobsFilters = { search: "", state: "ALL", minScore: 0, maxScore: 100 };
