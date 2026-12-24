import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { getCurrentOwnerId } from "@/lib/owner";
import { runBrowserInspectionPipeline } from "@/lib/browser/orchestrator";
import { SessionLimitError } from "@/lib/browser/sessions/manager";
import { getCurrentApplicationPlan } from "@/lib/browser/plan";

/**
 * Phase 5 item 13's "Inspect Application" button. Follows the same direct,
 * synchronous-route pattern as the existing Phase 4 match/tailor/screening
 * routes (never autoplays into submission — see lib/browser/orchestrator.ts's
 * inspection-only guarantee).
 */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/inspect">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  try {
    const result = await runBrowserInspectionPipeline({ applicationId, ownerId });
    return Response.json({ result });
  } catch (err) {
    if (err instanceof SessionLimitError) return badRequest(err.message, 429);
    throw err;
  }
}, "Browser inspection failed. Please retry.");

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/inspect">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const plan = await getCurrentApplicationPlan(applicationId);
  return Response.json({ plan });
}, "Could not load the application plan.");
