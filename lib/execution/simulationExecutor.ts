import { randomUUID } from "crypto";
import type { ExecutionContext, ExecutionOutcome, Executor } from "./types";

/**
 * The default, always-available executor (Phase 6 item 6D): performs zero
 * browser I/O and contacts nothing — it exists to exercise the whole
 * approve -> dispatch -> confirm -> SUBMITTED pipeline deterministically,
 * never to imply a real application was sent anywhere. `evidence.simulated`
 * is always `true` so nothing downstream (the tracker, an export, a log)
 * can mistake this for a real outcome.
 */
export class SimulationExecutor implements Executor {
  async execute(ctx: ExecutionContext): Promise<ExecutionOutcome> {
    return {
      status: "confirmed",
      receiptRef: `sim-${randomUUID()}`,
      evidence: { simulated: true, destination: ctx.destination, fieldsFilled: ctx.finalAnswers.length },
    };
  }
}
