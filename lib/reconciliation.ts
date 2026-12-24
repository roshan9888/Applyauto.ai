import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { appendAuditEvent, transitionWorkflow } from "./workflow/engine";
import { recoverOrphanedExecutions } from "./execution/recovery";

/** Phase 6 item 6F's reconciliation queue: every UNKNOWN attempt not yet resolved, for this owner. No automatic retry ever reads from this list — only an explicit, human-reviewed call to reconcileAttempt(). Lazily recovers any attempt orphaned by a worker/process crash before listing, same lazy-recovery-on-next-touch philosophy as lib/repo/applications.ts's recoverIfOrphaned. */
export async function listUnreconciledAttempts(ownerId: string) {
  await recoverOrphanedExecutions(ownerId);
  return prisma.attempt.findMany({
    where: { status: "unknown", reconciledAt: null, application: { ownerId } },
    include: { application: { include: { job: true } } },
    orderBy: { startedAt: "asc" },
  });
}

/**
 * Resolves one UNKNOWN attempt against verified (sanitized) evidence —
 * never automatically, always a deliberate human decision. "confirmed"
 * means the employer-side evidence later proved the application went
 * through (SUBMITTED, terminal). "non_delivery" means it's verified the
 * application never landed, so the application returns to READY_FOR_REVIEW
 * for a fresh review + approval cycle — never a direct retry of the same
 * attempt. "failed" is for an unrecoverable case (e.g. the posting is
 * confirmed gone) with nothing left to retry.
 */
export async function reconcileAttempt(params: {
  attemptId: string;
  ownerId: string;
  outcome: "confirmed" | "non_delivery" | "failed";
  notes?: string;
  evidence?: Record<string, unknown>;
}) {
  const attempt = await prisma.attempt.findUniqueOrThrow({ where: { id: params.attemptId }, include: { application: { include: { checkpoint: true } } } });
  if (attempt.application.ownerId !== params.ownerId) throw new Error("Attempt does not belong to this owner.");
  if (attempt.status !== "unknown" || attempt.reconciledAt) throw new Error("This attempt is not pending reconciliation.");
  if (!attempt.application.checkpoint) throw new Error("Application has no workflow checkpoint.");

  const to = params.outcome === "confirmed" ? "SUBMITTED" : params.outcome === "non_delivery" ? "READY_FOR_REVIEW" : "FAILED";
  const attemptStatus = params.outcome === "confirmed" ? "confirmed" : params.outcome === "non_delivery" ? "rejected" : "failed";
  const mergedEvidence = params.evidence
    ? ({ ...((attempt.evidence as Record<string, unknown> | null) ?? {}), reconciliation: params.evidence } as Prisma.InputJsonValue)
    : (attempt.evidence as Prisma.InputJsonValue | undefined);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.attempt.update({
      where: { id: params.attemptId },
      data: {
        status: attemptStatus,
        reconciledAt: new Date(),
        reconciledByActorType: "candidate",
        reconciliationNotes: params.notes,
        evidence: mergedEvidence,
      },
    });
    const { state } = await transitionWorkflow({
      applicationId: attempt.applicationId,
      to,
      expectedVersion: attempt.application.checkpoint!.version,
      actorType: "candidate",
      reason: params.notes ?? `reconciled as ${params.outcome}`,
      tx,
    });
    await appendAuditEvent(tx, {
      applicationId: attempt.applicationId,
      ownerId: params.ownerId,
      actorType: "candidate",
      event: "reconciliation_completed",
      payload: { attemptId: attempt.id, outcome: params.outcome },
    });
    return { attempt: updated, state };
  });
}
