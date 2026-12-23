import { route } from "@/lib/api";
import { checkReadiness } from "@/lib/health";

// Readiness: database/Redis connectivity, queue depth, worker health, retry
// counts, failure reasons and recent workflow transitions (Phase 3 §8). 503
// when a hard dependency (database or Redis) is down, so an orchestrator
// stops routing traffic here without restarting the process outright.
export const GET = route(async () => {
  const result = await checkReadiness();
  return Response.json(result, { status: result.ready ? 200 : 503 });
}, "Readiness check failed.");
