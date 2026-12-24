import { badRequest, route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { getApplicationTimeline } from "@/lib/tracker";

/** One application's detail view — full review/approval/attempt/audit history for the tracker. */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/tracker/[applicationId]">) => {
  const ownerId = await getCurrentOwnerId();
  const applicationId = (await ctx.params).applicationId;
  try {
    const application = await getApplicationTimeline({ applicationId, ownerId });
    return Response.json({ application });
  } catch {
    return badRequest("Application not found.", 404);
  }
}, "Could not load this application's history.");
