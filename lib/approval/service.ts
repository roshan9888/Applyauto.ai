import { Prisma, type ExecutionMode } from "@prisma/client";
import { prisma } from "../db";
import { config } from "../config";
import { appendAuditEvent, transitionWorkflow } from "../workflow/engine";

function isUniqueConstraintError(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

export class ApprovalError extends Error {}

/**
 * Phase 6 item 6C's one-time approval service. This is the *only* place an
 * Approval row is ever created — call it exclusively from an authenticated
 * candidate-facing API route (app/api/applications/[id]/approve/route.ts).
 * No AI agent, worker, or background job may call this: an approval is an
 * explicit, in-run candidate decision for one exact application and review
 * version, never a side effect of a generic workflow message.
 *
 * Concurrent-request protection comes from the database itself: `Approval.
 * reviewId` is `@unique`, so two simultaneous grants for the same review
 * race on a unique-constraint violation and exactly one wins — no
 * application-level locking needed.
 */
export async function grantApproval(params: {
  applicationId: string;
  ownerId: string;
  reviewId: string;
  payloadDigest: string;
  mode: Exclude<ExecutionMode, "live">;
  sessionRef?: string;
}) {
  // Defense in depth: even though the type excludes "live", a caller could
  // still pass the raw string through an unchecked API boundary — reject it
  // explicitly rather than trusting the type alone. Live execution has no
  // approval path, full stop.
  if ((params.mode as string) === "live") {
    throw new ApprovalError("Live submission is permanently disabled — approval can only be granted for simulated or synthetic-employer execution.");
  }

  const application = await prisma.application.findUniqueOrThrow({ where: { id: params.applicationId }, include: { checkpoint: true } });
  if (application.ownerId !== params.ownerId) throw new ApprovalError("Application does not belong to this owner.");
  if (!application.checkpoint) throw new ApprovalError(`Application ${params.applicationId} has no workflow checkpoint.`);
  if (application.currentReviewId !== params.reviewId) {
    throw new ApprovalError("This isn't the application's current review — reload the review before approving.");
  }
  const review = await prisma.review.findUniqueOrThrow({ where: { id: params.reviewId } });
  if (review.payloadDigest !== params.payloadDigest) {
    throw new ApprovalError("The review has changed since it was loaded — reload and review it again before approving.");
  }
  if (application.checkpoint.state !== "READY_FOR_REVIEW") {
    throw new ApprovalError(`Application must be READY_FOR_REVIEW to approve (current state: ${application.checkpoint.state}).`);
  }

  const expiresAt = new Date(Date.now() + config.approvalExpirySeconds() * 1000);

  return prisma.$transaction(async (tx) => {
    let approval;
    try {
      approval = await tx.approval.create({
        data: { reviewId: params.reviewId, ownerId: params.ownerId, mode: params.mode, sessionRef: params.sessionRef, expiresAt },
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) throw new ApprovalError("An approval already exists for this review.");
      throw err;
    }
    const { state, version } = await transitionWorkflow({
      applicationId: params.applicationId,
      to: "APPROVED",
      expectedVersion: application.checkpoint!.version,
      actorType: "candidate",
      reason: `approved for ${params.mode} execution`,
      tx,
    });
    await appendAuditEvent(tx, {
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      actorType: "candidate",
      event: "approval_granted",
      payload: { approvalId: approval.id, reviewId: params.reviewId, mode: params.mode, expiresAt: expiresAt.toISOString() },
    });
    return { approval, state, version };
  });
}

/** Explicit candidate cancellation of an unconsumed approval — returns the application to READY_FOR_REVIEW for a fresh decision. */
export async function revokeApproval(params: { applicationId: string; ownerId: string; approvalId: string; reason?: string }) {
  const approval = await prisma.approval.findUniqueOrThrow({ where: { id: params.approvalId } });
  if (approval.ownerId !== params.ownerId) throw new ApprovalError("Approval does not belong to this owner.");
  if (approval.consumedAt) throw new ApprovalError("This approval has already been consumed by an execution attempt and cannot be revoked.");

  const application = await prisma.application.findUniqueOrThrow({ where: { id: params.applicationId }, include: { checkpoint: true } });
  if (application.ownerId !== params.ownerId) throw new ApprovalError("Application does not belong to this owner.");
  if (approval.revokedAt) return { approval, state: application.checkpoint?.state };
  if (!application.checkpoint) throw new ApprovalError(`Application ${params.applicationId} has no workflow checkpoint.`);

  return prisma.$transaction(async (tx) => {
    const revoked = await tx.approval.update({ where: { id: params.approvalId }, data: { revokedAt: new Date() } });
    let state = application.checkpoint!.state;
    if (state === "APPROVED") {
      ({ state } = await transitionWorkflow({
        applicationId: params.applicationId,
        to: "READY_FOR_REVIEW",
        expectedVersion: application.checkpoint!.version,
        actorType: "candidate",
        reason: params.reason ?? "candidate revoked approval",
        tx,
      }));
    }
    await appendAuditEvent(tx, {
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      actorType: "candidate",
      event: "approval_revoked",
      reason: params.reason,
      payload: { approvalId: params.approvalId },
    });
    return { approval: revoked, state };
  });
}

/** Expired, revoked and consumed are all distinct, auditable reasons an approval can't authorize an attempt — never conflated into one boolean. */
export function approvalValidityReason(approval: { expiresAt: Date; revokedAt: Date | null; consumedAt: Date | null }): "valid" | "expired" | "revoked" | "consumed" {
  if (approval.consumedAt) return "consumed";
  if (approval.revokedAt) return "revoked";
  if (approval.expiresAt.getTime() <= Date.now()) return "expired";
  return "valid";
}

export async function getActiveApprovalForApplication(applicationId: string) {
  const application = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!application?.currentReviewId) return null;
  const approval = await prisma.approval.findUnique({ where: { reviewId: application.currentReviewId } });
  if (!approval) return null;
  return { approval, validity: approvalValidityReason(approval) };
}
