import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { listProfileVersions } from "@/lib/repo/profile";

/** Phase 7 addition (docs/UI_AUDIT.md §4 gap #3) — read-only profile version history for the Candidate Profile page. */
export const GET = route(async () => {
  const ownerId = await getCurrentOwnerId();
  const versions = await listProfileVersions(ownerId);
  return Response.json({ versions });
}, "Could not load profile version history.");
