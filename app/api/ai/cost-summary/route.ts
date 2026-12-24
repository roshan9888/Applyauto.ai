import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { costSummary } from "@/lib/ai/budget";

export const GET = route(async (req: Request) => {
  const sinceHours = Number(new URL(req.url).searchParams.get("sinceHours") || 24);
  const ownerId = await getCurrentOwnerId();
  const summary = await costSummary(ownerId, sinceHours * 3600_000);
  return Response.json({ summary });
}, "Could not load AI cost summary.");
