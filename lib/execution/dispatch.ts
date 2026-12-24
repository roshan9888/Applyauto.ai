import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { appendAuditEvent, transitionWorkflow } from "../workflow/engine";
import { getCurrentApplicationPlan } from "../browser/plan";
import { approvalValidityReason } from "../approval/service";
import { SimulationExecutor } from "./simulationExecutor";
import { SyntheticEmployerExecutor } from "./syntheticEmployer/executor";
import { LiveExecutor } from "./liveExecutor";
import type { Executor, ExecutionOutcome } from "./types";
import type { SyntheticOutcomeKey } from "./syntheticEmployer/fixtures";

export class DispatchError extends Error {}

function isUniqueConstraintError(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

function executorFor(mode: "simulated" | "synthetic_employer" | "live", syntheticOutcomeOverride?: SyntheticOutcomeKey): Executor {
  if (mode === "simulated") return new SimulationExecutor();
  if (mode === "synthetic_employer") return new SyntheticEmployerExecutor(syntheticOutcomeOverride ?? "confirmed");
  return new LiveExecutor();
}

/**
 * Phase 6 item 6D's submission execution engine entry point. Implements
 * docs/DATABASE_DESIGN.md's transition rules 4-5: revalidates everything,
 * consumes the approval and opens the attempt in one short transaction,
 * commits, *then* runs the (always simulated or synthetic-employer, never
 * live) executor — "never hold a database transaction across browser I/O."
 * `syntheticOutcomeOverride` only exists for
 * tests/execution-engine.spec.ts/tests/approval-security.spec.ts to exercise
 * every confirmation branch deterministically — no API route exposes it.
 */
export async function dispatchAttempt(params: { applicationId: string; ownerId: string; approvalId: string; syntheticOutcomeOverride?: SyntheticOutcomeKey }) {
  const application = await prisma.application.findUniqueOrThrow({ where: { id: params.applicationId }, include: { checkpoint: true, acceptedRow: true } });
  if (application.ownerId !== params.ownerId) throw new DispatchError("Application does not belong to this owner.");
  if (!application.checkpoint) throw new DispatchError(`Application ${params.applicationId} has no workflow checkpoint.`);
  // Manual-URL provenance (CLAUDE.md rule 1): every application this engine can
  // ever touch was created from an accepted manual import row — asserted here
  // as a defensive invariant, not merely assumed.
  if (application.acceptedRow.decision !== "accepted") throw new DispatchError("This application's import row was not accepted — refusing to execute.");

  const approval = await prisma.approval.findUniqueOrThrow({ where: { id: params.approvalId }, include: { review: true } });
  if (approval.ownerId !== params.ownerId) throw new DispatchError("Approval does not belong to this owner.");
  if (approval.review.applicationId !== params.applicationId) throw new DispatchError("Approval does not belong to this application.");
  if (application.currentReviewId !== approval.reviewId) throw new DispatchError("The approved review is no longer current — a fresh review and approval are required.");

  const validity = approvalValidityReason(approval);
  if (validity !== "valid") throw new DispatchError(`Approval is not valid (${validity}) — a fresh review and approval are required.`);
  if (application.checkpoint.state !== "APPROVED") throw new DispatchError(`Application must be APPROVED to execute (current state: ${application.checkpoint.state}).`);
  if ((approval.mode as string) === "live") throw new DispatchError("Live execution is permanently disabled.");

  const currentPlan = await getCurrentApplicationPlan(params.applicationId);
  if (!currentPlan || currentPlan.id !== approval.review.planId) {
    throw new DispatchError("The application plan has changed since this review was approved — a fresh review and approval are required.");
  }
  if ((currentPlan.missingInformation as unknown[]).length || (currentPlan.validationErrors as unknown[]).length) {
    throw new DispatchError("The approved plan still has missing information or validation errors.");
  }

  const review = approval.review;
  const mode = approval.mode as "simulated" | "synthetic_employer";

  let attemptId: string;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const consumed = await tx.approval.updateMany({ where: { id: approval.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (consumed.count === 0) throw new DispatchError("This approval has already been consumed.");

      const attempt = await tx.attempt.create({
        data: { applicationId: params.applicationId, approvalId: approval.id, executionMode: mode, status: "dispatching" },
      });

      const { state } = await transitionWorkflow({
        applicationId: params.applicationId,
        to: "SUBMITTING",
        expectedVersion: application.checkpoint!.version,
        actorType: "candidate",
        reason: `execution dispatched (${mode})`,
        tx,
      });
      await appendAuditEvent(tx, {
        applicationId: params.applicationId,
        ownerId: params.ownerId,
        actorType: "candidate",
        event: "execution_initiated",
        payload: { attemptId: attempt.id, mode },
      });
      return { attemptId: attempt.id, state };
    });
    attemptId = result.attemptId;
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new DispatchError("An execution attempt is already in progress for this application.");
    throw err;
  }

  const executor = executorFor(mode, params.syntheticOutcomeOverride);
  let outcome: ExecutionOutcome;
  try {
    outcome = await executor.execute({
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      reviewId: review.id,
      destination: review.destination,
      finalAnswers: review.finalAnswers as unknown as { fieldId: string; question: string; answer: string }[],
    });
  } catch (err) {
    // An executor crash mid-flight is exactly the "uncertain send" case —
    // treat it as UNKNOWN, never retry automatically, never assume failure
    // (the synthetic action may or may not have landed).
    outcome = { status: "unknown", reason: err instanceof Error ? err.message : String(err) };
  }

  return resolveAttempt({ applicationId: params.applicationId, ownerId: params.ownerId, attemptId, outcome });
}

async function resolveAttempt(params: { applicationId: string; ownerId: string; attemptId: string; outcome: ExecutionOutcome }) {
  const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId: params.applicationId } });
  const to = params.outcome.status === "confirmed" ? "SUBMITTED" : params.outcome.status === "unknown" ? "UNKNOWN" : "FAILED";
  const attemptStatus = params.outcome.status === "confirmed" ? "confirmed" : params.outcome.status === "unknown" ? "unknown" : params.outcome.status === "rejected" ? "rejected" : "failed";

  return prisma.$transaction(async (tx) => {
    const attempt = await tx.attempt.update({
      where: { id: params.attemptId },
      data: {
        status: attemptStatus,
        receiptRef: params.outcome.receiptRef,
        reason: params.outcome.reason,
        evidence: params.outcome.evidence as Prisma.InputJsonValue,
      },
    });
    const { state } = await transitionWorkflow({
      applicationId: params.applicationId,
      to,
      expectedVersion: checkpoint.version,
      actorType: "system",
      reason: params.outcome.reason ?? `execution ${params.outcome.status}`,
      tx,
    });
    await appendAuditEvent(tx, {
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      actorType: "system",
      event: to === "UNKNOWN" ? "unknown_outcome" : "confirmation_received",
      payload: { attemptId: attempt.id, status: attemptStatus, receiptRef: params.outcome.receiptRef },
    });
    return { attempt, state };
  });
}
