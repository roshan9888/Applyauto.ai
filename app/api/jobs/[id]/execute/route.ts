import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { dispatchAttempt, DispatchError } from "@/lib/execution/dispatch";

/**
 * Phase 6 item 6D's dispatch entry point. Never accepts an execution mode
 * from the request — the mode was already fixed at approval-grant time
 * (lib/approval/service.ts) and is re-read from the Approval row itself, not
 * re-decided here. `syntheticOutcomeOverride` is intentionally not an
 * accepted body field — it exists only for direct test calls to
 * lib/execution/dispatch.ts, never reachable through this (or any) route.
 */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/execute">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { approvalId?: string };
  if (!body.approvalId) return badRequest("approvalId is required.");
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  try {
    const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId: body.approvalId });
    return Response.json({ attempt, state });
  } catch (err) {
    if (err instanceof DispatchError) return badRequest(err.message);
    throw err;
  }
}, "Execution failed.");
