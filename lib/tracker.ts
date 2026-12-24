import type { Prisma, WorkflowState } from "@prisma/client";
import { prisma } from "./db";

export type TrackerSort = "updatedAt" | "createdAt" | "matchScore";

export type TrackerFilters = {
  ownerId: string;
  search?: string;
  state?: WorkflowState;
  sort?: TrackerSort;
  page?: number;
  pageSize?: number;
};

/**
 * Phase 6 item 6G's application tracker listing. Deliberately a plain,
 * paginated read model — no new table, everything here is derived from
 * existing rows (Application/Job/MatchResult/Review/Attempt) at query time.
 * Simulated and real executions are never conflated: `executionMode` and
 * `confirmationStatus` both come from the latest Attempt, whose
 * `executionMode` is always "simulated" or "synthetic_employer" today (the
 * live path has no executable attempt to report — see
 * lib/execution/liveExecutor.ts).
 */
export async function listTrackedApplications(filters: TrackerFilters) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  const where: Prisma.ApplicationWhereInput = {
    ownerId: filters.ownerId,
    ...(filters.state ? { state: filters.state } : {}),
    ...(filters.search
      ? { job: { OR: [{ title: { contains: filters.search, mode: "insensitive" } }, { company: { contains: filters.search, mode: "insensitive" } }] } }
      : {}),
  };

  const orderBy: Prisma.ApplicationOrderByWithRelationInput =
    filters.sort === "createdAt" ? { createdAt: "desc" } : filters.sort === "matchScore" ? { matchResult: { score: "desc" } } : { updatedAt: "desc" };

  const [total, rows] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        job: true,
        matchResult: true,
        reviews: { orderBy: { createdAt: "desc" }, take: 1 },
        attempts: { orderBy: { startedAt: "desc" }, take: 1, include: { approval: true } },
      },
    }),
  ]);

  const items = rows.map((app) => {
    const latestReview = app.reviews[0];
    const latestAttempt = app.attempts[0];
    return {
      applicationId: app.id,
      jobId: app.jobId,
      company: app.job.company,
      title: app.job.title,
      state: app.state,
      matchScore: app.matchResult?.score ?? null,
      preparedAt: app.createdAt,
      reviewedAt: latestReview?.createdAt ?? null,
      approvalStatus: latestAttempt?.approval ? (latestAttempt.approval.consumedAt ? "consumed" : latestAttempt.approval.revokedAt ? "revoked" : "active") : null,
      executionMode: latestAttempt?.executionMode ?? null,
      confirmationStatus: latestAttempt?.status ?? null,
      lastActivityAt: app.updatedAt,
      errorReason: latestAttempt?.reason ?? null,
    };
  });

  return { items, total, page, pageSize };
}

/** One application's full review + approval + attempt history, for the tracker's detail view. */
export async function getApplicationTimeline(params: { applicationId: string; ownerId: string }) {
  const application = await prisma.application.findUniqueOrThrow({
    where: { id: params.applicationId },
    include: {
      job: true,
      checkpoint: true,
      matchResult: true,
      reviews: { orderBy: { createdAt: "desc" }, include: { approval: { include: { attempt: true } } } },
      auditEvents: { orderBy: { sequence: "asc" } },
    },
  });
  if (application.ownerId !== params.ownerId) throw new Error("Application does not belong to this owner.");
  return application;
}
