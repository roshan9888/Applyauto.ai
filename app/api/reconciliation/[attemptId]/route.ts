import { badRequest, route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { reconcileAttempt } from "@/lib/reconciliation";

const ALLOWED_OUTCOMES = ["confirmed", "non_delivery", "failed"] as const;

/** Phase 6 item 6F's reconciliation resolution — a deliberate human verdict on one UNKNOWN attempt, never an automatic process. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/reconciliation/[attemptId]">) => {
  const attemptId = (await ctx.params).attemptId;
  const body = (await req.json().catch(() => ({}))) as { outcome?: string; notes?: string; evidence?: Record<string, unknown> };
  if (!ALLOWED_OUTCOMES.includes(body.outcome as (typeof ALLOWED_OUTCOMES)[number])) {
    return badRequest(`outcome must be one of: ${ALLOWED_OUTCOMES.join(", ")}.`);
  }
  const ownerId = await getCurrentOwnerId();
  try {
    const { attempt, state } = await reconcileAttempt({
      attemptId,
      ownerId,
      outcome: body.outcome as "confirmed" | "non_delivery" | "failed",
      notes: body.notes,
      evidence: body.evidence,
    });
    return Response.json({ attempt, state });
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : "Could not reconcile this attempt.");
  }
}, "Could not reconcile this attempt.");
