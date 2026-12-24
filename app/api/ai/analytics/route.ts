import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { analyticsSummary } from "@/lib/ai/budget";

/** Phase 7 addition (docs/UI_AUDIT.md §4 gap #1) — the AI Analytics Dashboard's richer read, alongside the existing /api/ai/cost-summary. */
export const GET = route(async (req: Request) => {
  const sinceHours = Number(new URL(req.url).searchParams.get("sinceHours") || 24);
  const ownerId = await getCurrentOwnerId();
  const analytics = await analyticsSummary(ownerId, sinceHours * 3600_000);
  return Response.json({ analytics });
}, "Could not load AI analytics.");
