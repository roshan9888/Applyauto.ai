/**
 * Phase 6 item 6D's typed executor interface. Every executor takes the same
 * frozen Review snapshot and returns the same outcome shape — the dispatch
 * orchestrator (dispatch.ts) never branches on executor-specific behavior,
 * only on this shared contract.
 */
export type ExecutionOutcome = {
  status: "confirmed" | "rejected" | "failed" | "unknown";
  receiptRef?: string;
  reason?: string;
  /** Sanitized evidence only — never raw page HTML, never any candidate PII beyond what the review already held. */
  evidence?: Record<string, unknown>;
};

export type ExecutionContext = {
  applicationId: string;
  ownerId: string;
  reviewId: string;
  destination: string;
  finalAnswers: { fieldId: string; question: string; answer: string }[];
};

export interface Executor {
  execute(ctx: ExecutionContext): Promise<ExecutionOutcome>;
}
