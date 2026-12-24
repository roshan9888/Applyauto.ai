import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { AtsPlatform, FormSnapshot, ProposedAnswer } from "./types";
import { collectMissingInformation, collectRequiredHumanDecisions, collectValidationErrors } from "./validation/requiredFields";

/**
 * Phase 5 item 7's immutable, versioned ApplicationPlan. Every call creates
 * a new row (never updates one in place, matching the existing Draft/
 * Document immutable-revision pattern) and stamps `supersededAt` on the
 * application's previous current plan — "any material change must generate
 * a new plan version and invalidate previous approval." This plan never
 * grants submission authority by itself: it is a preview record for the
 * dashboard (item 13) and NEEDS_INPUT workflow (item 10), fully independent
 * of lib/agent/runner.ts's live approval gate.
 */
export async function createApplicationPlan(params: {
  applicationId: string;
  profileVersionId: string;
  draftId?: string;
  platform: AtsPlatform;
  originalUrl: string;
  verifiedDestination: string;
  snapshot: FormSnapshot;
  answers: ProposedAnswer[];
}) {
  const missingInformation = collectMissingInformation(params.snapshot, params.answers);
  const validationErrors = collectValidationErrors(params.answers);
  const requiredHumanDecisions = collectRequiredHumanDecisions(params.answers);

  return prisma.$transaction(async (tx) => {
    const previous = await tx.applicationPlan.findFirst({
      where: { applicationId: params.applicationId, supersededAt: null },
      orderBy: { version: "desc" },
    });
    if (previous) await tx.applicationPlan.update({ where: { id: previous.id }, data: { supersededAt: new Date() } });

    const plan = await tx.applicationPlan.create({
      data: {
        applicationId: params.applicationId,
        version: (previous?.version ?? 0) + 1,
        profileVersionId: params.profileVersionId,
        draftId: params.draftId,
        platform: params.platform,
        originalUrl: params.originalUrl,
        verifiedDestination: params.verifiedDestination,
        formSnapshotDigest: params.snapshot.meta.digest,
        fieldCount: params.snapshot.fields.length,
        classifiedCount: params.snapshot.fields.filter((f) => f.category !== "unknown").length,
        proposedAnswers: params.answers as unknown as Prisma.InputJsonValue,
        missingInformation: missingInformation as unknown as Prisma.InputJsonValue,
        validationErrors: validationErrors as unknown as Prisma.InputJsonValue,
        requiredHumanDecisions: requiredHumanDecisions as unknown as Prisma.InputJsonValue,
      },
    });
    return { plan, invalidatedPrevious: Boolean(previous) };
  });
}

export async function getCurrentApplicationPlan(applicationId: string) {
  return prisma.applicationPlan.findFirst({ where: { applicationId, supersededAt: null }, orderBy: { version: "desc" } });
}

export async function listApplicationPlanVersions(applicationId: string) {
  return prisma.applicationPlan.findMany({ where: { applicationId }, orderBy: { version: "desc" } });
}
