import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { analyzeJobMatch } from "@/lib/ai/matching";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { getProfile } from "@/lib/store";

export const POST = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/match">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const profile = await getProfile();
  if (!profile.resume) return badRequest("Upload your resume first.");
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const match = await analyzeJobMatch(job, profile, { ownerId, applicationId });
  return Response.json({ match });
}, "Match analysis failed. Please retry.");
