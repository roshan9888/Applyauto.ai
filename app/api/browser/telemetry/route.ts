import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { browserTelemetrySummary } from "@/lib/browser/telemetry";
import { listSessions } from "@/lib/browser/sessions/manager";

/**
 * Phase 7 addition (docs/UI_AUDIT.md §4 gap #2) — read-only aggregation over
 * the existing Phase 5 telemetry/session infrastructure, for the Browser
 * Agent Monitor page. Never serializes a session's raw Playwright
 * context/page — only sanitized accounting fields, matching
 * docs/BROWSER_SAFETY.md's "no credentials, cookies, screenshots" guarantee.
 */
export const GET = route(async (req: Request) => {
  const ownerId = await getCurrentOwnerId();
  const sinceHours = Number(new URL(req.url).searchParams.get("sinceHours") || 24);
  const summary = await browserTelemetrySummary(ownerId, sinceHours * 3600_000);
  const sessions = listSessions().map((s) => ({
    id: s.id,
    applicationId: s.applicationId,
    status: s.status,
    openedAt: s.openedAt,
    closedAt: s.closedAt ?? null,
  }));
  return Response.json({ summary, sessions });
}, "Could not load browser telemetry.");
