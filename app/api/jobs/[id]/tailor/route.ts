import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { tailorForJobWithEvidence } from "@/lib/ai/resumeTailoring";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";

export const POST = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/tailor">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const { version, gaps, validation, draftId } = await tailorForJobWithEvidence(job, { ownerId, applicationId });
  return Response.json({ version, gaps, validation, draftId });
}, "Resume tailoring failed. Please retry.");
