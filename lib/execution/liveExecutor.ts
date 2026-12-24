import type { ExecutionContext, ExecutionOutcome, Executor } from "./types";

/**
 * Phase 6 item 6D's explicitly disabled live executor. Fails closed: it
 * throws before any network call, browser navigation, or external mutation
 * of any kind — there is nothing in this class that could cause an external
 * side effect, by construction, not by a runtime flag check. Unreachable in
 * practice: lib/approval/service.ts's grantApproval() refuses to create an
 * Approval with mode "live" at all, so lib/execution/dispatch.ts never
 * constructs this class outside of tests/approval-security.spec.ts's direct
 * unit test of this file. Wiring a real verified-receipt dispatch model here
 * is explicitly out of scope until that model exists (docs/DATABASE_DESIGN.md
 * transition rules 4-6) — see docs/SUBMISSION_ENGINE.md.
 */
export class LiveExecutor implements Executor {
  async execute(_ctx: ExecutionContext): Promise<ExecutionOutcome> {
    throw new Error("Live submission is permanently disabled in this build. No external request was made.");
  }
}
