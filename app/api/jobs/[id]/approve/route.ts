import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { grantApproval, revokeApproval, ApprovalError } from "@/lib/approval/service";

const ALLOWED_MODES = ["simulated", "synthetic_employer"] as const;

/**
 * Phase 6 item 6C's one-time approval grant — the only route that can ever
 * create an Approval row. `mode: "live"` is rejected here before it ever
 * reaches lib/approval/service.ts (which rejects it again independently),
 * and there is no third option this endpoint accepts.
 */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/approve">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { reviewId?: string; payloadDigest?: string; mode?: string };
  if (!body.reviewId || !body.payloadDigest) return badRequest("reviewId and payloadDigest are required.");
  if (!ALLOWED_MODES.includes(body.mode as (typeof ALLOWED_MODES)[number])) {
    return badRequest(`mode must be one of: ${ALLOWED_MODES.join(", ")}.`);
  }
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  try {
    const { approval, state } = await grantApproval({
      applicationId,
      ownerId,
      reviewId: body.reviewId,
      payloadDigest: body.payloadDigest,
      mode: body.mode as "simulated" | "synthetic_employer",
    });
    return Response.json({ approval, state });
  } catch (err) {
    if (err instanceof ApprovalError) return badRequest(err.message);
    throw err;
  }
}, "Could not grant approval.");

export const DELETE = route(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/approve">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { approvalId?: string; reason?: string };
  if (!body.approvalId) return badRequest("approvalId is required.");
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  try {
    const { approval, state } = await revokeApproval({ applicationId, ownerId, approvalId: body.approvalId, reason: body.reason });
    return Response.json({ approval, state });
  } catch (err) {
    if (err instanceof ApprovalError) return badRequest(err.message);
    throw err;
  }
}, "Could not revoke approval.");
