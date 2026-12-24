import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { listUnreconciledAttempts } from "@/lib/reconciliation";

/** Phase 6 item 6F's reconciliation queue listing — every UNKNOWN execution attempt awaiting a verified human resolution. */
export const GET = route(async () => {
  const ownerId = await getCurrentOwnerId();
  const attempts = await listUnreconciledAttempts(ownerId);
  return Response.json({ attempts });
}, "Could not load the reconciliation queue.");
