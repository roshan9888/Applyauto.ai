import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { createOrRefreshReview, getCurrentReview } from "@/lib/review/snapshot";
import { getActiveApprovalForApplication } from "@/lib/approval/service";

/**
 * Phase 6 item 6A's Review Center backing route. POST prepares (or
 * idempotently returns) the current immutable Review snapshot for this
 * job's application — the candidate action that turns a READY_FOR_REVIEW
 * application's current ApplicationPlan into something approvable. GET
 * returns the current review plus any approval already granted against it,
 * for the Review Center UI to render.
 */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/review">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const review = await createOrRefreshReview({ applicationId, ownerId });
  return Response.json({ review });
}, "Could not prepare the review. Make sure browser inspection has run for this application.");

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/review">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const review = await getCurrentReview(applicationId, ownerId);
  const active = review ? await getActiveApprovalForApplication(applicationId) : null;
  return Response.json({ review, approval: active });
}, "Could not load the review.");
