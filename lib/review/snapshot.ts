import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { appendAuditEvent } from "../workflow/engine";
import { getCurrentApplicationPlan } from "../browser/plan";
import type { ProposedAnswer } from "../browser/types";
import { canonicalDigest } from "./digest";

/**
 * Phase 6 item 6B's immutable review snapshot. Freezes exactly what the
 * candidate is being asked to approve — destination, form digest, answers,
 * document digests, consent selections — tied to one immutable
 * ApplicationPlan version, so a later edit (reinspection, a changed answer,
 * a regenerated document) can never retroactively change what was approved.
 * Idempotent: calling this again with nothing changed returns the existing
 * current review rather than creating a duplicate; calling it when the
 * underlying plan has moved to a new version creates a fresh review and
 * explicitly revokes any unconsumed approval tied to the old one.
 */
export async function createOrRefreshReview(params: { applicationId: string; ownerId: string; actorType?: "candidate" | "system" }) {
  const actorType = params.actorType ?? "candidate";
  const application = await prisma.application.findUniqueOrThrow({
    where: { id: params.applicationId },
    include: { checkpoint: true },
  });
  if (application.ownerId !== params.ownerId) throw new Error("Application does not belong to this owner.");
  if (!application.checkpoint) throw new Error(`Application ${params.applicationId} has no workflow checkpoint.`);
  if (application.checkpoint.state !== "READY_FOR_REVIEW") {
    throw new Error(`Application must be READY_FOR_REVIEW to prepare a review (current state: ${application.checkpoint.state}).`);
  }

  const plan = await getCurrentApplicationPlan(params.applicationId);
  if (!plan) throw new Error("Run browser inspection before preparing a review — no application plan exists yet for this application.");
  if (!plan.draftId) throw new Error("The current application plan has no associated draft — re-run the AI pipeline first.");

  if (application.currentReviewId) {
    // Only short-circuit when nothing has ever been approved against this
    // exact review yet — `Approval.reviewId` is unique, so once any Approval
    // row exists for a review (consumed, revoked, or expired) a later
    // approval cycle (e.g. after an UNKNOWN attempt is reconciled back to
    // READY_FOR_REVIEW with nothing else changed) needs a fresh Review row
    // to get a fresh Approval slot, even though the plan content is identical.
    const current = await prisma.review.findUnique({ where: { id: application.currentReviewId }, include: { approval: true } });
    if (current && current.planId === plan.id && !current.approval) return current;
  }

  const draft = await prisma.draft.findUniqueOrThrow({ where: { id: plan.draftId } });
  const documents = await prisma.document.findMany({ where: { draftId: draft.id }, orderBy: { kind: "asc" } });
  const documentRefs = documents.map((d) => ({ kind: d.kind, objectRef: d.objectRef, contentDigest: d.contentDigest, mimeType: d.mimeType }));

  const answers = plan.proposedAnswers as unknown as ProposedAnswer[];
  const consentSelections = answers
    .filter((a) => a.category === "consent")
    .map((a) => ({ fieldId: a.fieldId, question: a.question, answer: a.answer }));

  const payloadDigest = canonicalDigest({
    applicationId: params.applicationId,
    ownerId: params.ownerId,
    draftId: draft.id,
    profileVersionId: plan.profileVersionId,
    planId: plan.id,
    planVersion: plan.version,
    destination: plan.verifiedDestination,
    formDigest: plan.formSnapshotDigest,
    finalAnswers: answers,
    documentRefs,
    consentSelections,
  });

  return prisma.$transaction(async (tx) => {
    const created = await tx.review.create({
      data: {
        applicationId: params.applicationId,
        ownerId: params.ownerId,
        draftId: draft.id,
        profileVersionId: plan.profileVersionId,
        planId: plan.id,
        planVersion: plan.version,
        destination: plan.verifiedDestination,
        formDigest: plan.formSnapshotDigest,
        finalAnswers: answers as unknown as Prisma.InputJsonValue,
        documentRefs: documentRefs as unknown as Prisma.InputJsonValue,
        consentSelections: consentSelections as unknown as Prisma.InputJsonValue,
        payloadDigest,
      },
    });

    // Any unconsumed approval tied to the application's previous review is now
    // stale — revoke it explicitly instead of leaving it silently orphaned, so
    // the audit trail says exactly why ("any material change invalidates the
    // previous approval").
    if (application.currentReviewId) {
      const staleApproval = await tx.approval.findUnique({ where: { reviewId: application.currentReviewId } });
      if (staleApproval && !staleApproval.revokedAt && !staleApproval.consumedAt) {
        await tx.approval.update({ where: { id: staleApproval.id }, data: { revokedAt: new Date() } });
        await appendAuditEvent(tx, {
          applicationId: params.applicationId,
          ownerId: params.ownerId,
          actorType: "system",
          event: "approval_revoked",
          reason: "superseded by a new review snapshot",
          payload: { approvalId: staleApproval.id, previousReviewId: application.currentReviewId },
        });
      }
    }

    await tx.application.update({ where: { id: params.applicationId }, data: { currentReviewId: created.id } });
    await appendAuditEvent(tx, {
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      actorType,
      event: "review_created",
      payload: { reviewId: created.id, planId: plan.id, planVersion: plan.version },
    });
    return created;
  });
}

export async function getCurrentReview(applicationId: string, ownerId: string) {
  const application = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!application || application.ownerId !== ownerId) return null;
  if (!application.currentReviewId) return null;
  return prisma.review.findUnique({ where: { id: application.currentReviewId } });
}
