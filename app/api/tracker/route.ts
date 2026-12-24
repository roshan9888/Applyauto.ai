import type { WorkflowState } from "@prisma/client";
import { route } from "@/lib/api";
import { getCurrentOwnerId } from "@/lib/owner";
import { listTrackedApplications, type TrackerSort } from "@/lib/tracker";

/** Phase 6 item 6G's application tracker listing — search/filter/sort/pagination over this owner's applications. */
export const GET = route(async (req: Request) => {
  const ownerId = await getCurrentOwnerId();
  const url = new URL(req.url);
  const result = await listTrackedApplications({
    ownerId,
    search: url.searchParams.get("search") || undefined,
    state: (url.searchParams.get("state") as WorkflowState) || undefined,
    sort: (url.searchParams.get("sort") as TrackerSort) || undefined,
    page: Number(url.searchParams.get("page") || 1),
    pageSize: Number(url.searchParams.get("pageSize") || 20),
  });
  return Response.json(result);
}, "Could not load the application tracker.");
