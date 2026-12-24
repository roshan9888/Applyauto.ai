import { badRequest, route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { revokeApprovedAnswer } from "@/lib/ai/answerMemory";

/** Phase 7 addition — lets the candidate revoke one previously-approved screening answer (lib/ai/answerMemory.ts's revokeApprovedAnswer — never a hard delete, so the audit trail survives). */
export const DELETE = route(async (_req: Request, ctx: RouteContext<"/api/profile/answers/[id]">) => {
  const id = (await ctx.params).id;
  const ownerId = await getCurrentOwnerId();
  try {
    const answer = await revokeApprovedAnswer(ownerId, id);
    return Response.json({ answer });
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : "Could not revoke this answer.");
  }
}, "Could not revoke this answer.");
