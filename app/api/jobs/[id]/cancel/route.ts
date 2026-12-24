import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { prisma } from "@/lib/db";
import { transitionWorkflow, InvalidTransitionError } from "@/lib/workflow/engine";
import { revokeApproval } from "@/lib/approval/service";

/** Phase 6 item 6G's tracker cancellation action. Revokes any unconsumed approval first (so it can't be dispatched after cancellation), then cancels the application. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/cancel">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);

  const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, include: { checkpoint: true } });
  if (!application.checkpoint) return badRequest("No workflow checkpoint for this application.");

  if (application.currentReviewId) {
    const approval = await prisma.approval.findUnique({ where: { reviewId: application.currentReviewId } });
    if (approval && !approval.consumedAt && !approval.revokedAt) {
      await revokeApproval({ applicationId, ownerId, approvalId: approval.id, reason: "application cancelled" });
    }
  }

  const fresh = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
  try {
    const { state } = await transitionWorkflow({ applicationId, to: "CANCELLED", expectedVersion: fresh.version, actorType: "candidate", reason: body.reason ?? "cancelled from the application tracker" });
    return Response.json({ state });
  } catch (err) {
    if (err instanceof InvalidTransitionError) return badRequest(`Application cannot be cancelled from its current state (${fresh.state}).`);
    throw err;
  }
}, "Could not cancel this application.");
