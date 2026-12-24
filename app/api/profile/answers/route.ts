import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { listApprovedAnswers } from "@/lib/ai/answerMemory";

/** Phase 7 addition — exposes the existing Phase 4 approved-answer memory (lib/ai/answerMemory.ts) for the Candidate Profile page; no new persistence, just a read route over what already exists. */
export const GET = route(async () => {
  const ownerId = await getCurrentOwnerId();
  const answers = await listApprovedAnswers(ownerId);
  return Response.json({ answers });
}, "Could not load your approved-answer memory.");
