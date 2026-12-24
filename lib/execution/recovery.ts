import { prisma } from "../db";
import { appendAuditEvent, transitionWorkflow } from "../workflow/engine";

/**
 * Phase 6 item 6E's worker-crash recovery for the execution engine —
 * deliberately separate from lib/repo/applications.ts's `recoverIfOrphaned`,
 * which exists for the *legacy* runner's model, where READY_FOR_REVIEW/
 * APPROVED themselves mean "an in-memory run is live" (so losing that memory
 * on restart really does orphan them to FAILED). Phase 6's READY_FOR_REVIEW/
 * APPROVED are durable, candidate-paced states meant to sit indefinitely —
 * only SUBMITTING represents an in-process dispatch that could die mid-flight.
 * A `dispatching` Attempt whose application is still SUBMITTING after a
 * restart is exactly the "uncertain send" case: never assumed successful or
 * failed, always routed to UNKNOWN for reconciliation, never auto-retried.
 */
export async function recoverOrphanedExecutions(ownerId: string) {
  const stuck = await prisma.attempt.findMany({
    where: { status: "dispatching", application: { ownerId, checkpoint: { state: "SUBMITTING" } } },
    include: { application: { include: { checkpoint: true } } },
  });
  for (const attempt of stuck) {
    const checkpoint = attempt.application.checkpoint;
    if (!checkpoint) continue;
    await prisma
      .$transaction(async (tx) => {
        await tx.attempt.update({ where: { id: attempt.id }, data: { status: "unknown", reason: "interrupted mid-execution — app restarted, outcome unverified" } });
        await transitionWorkflow({
          applicationId: attempt.applicationId,
          to: "UNKNOWN",
          expectedVersion: checkpoint.version,
          actorType: "system",
          reason: "interrupted mid-execution — app restarted, outcome unverified",
          tx,
        });
        await appendAuditEvent(tx, {
          applicationId: attempt.applicationId,
          ownerId,
          actorType: "system",
          event: "unknown_outcome",
          reason: "recovered from an orphaned SUBMITTING state",
          payload: { attemptId: attempt.id },
        });
      })
      // Best-effort: another concurrent recovery pass or the original
      // dispatch resolving at the last moment may have already handled this
      // exact attempt — a stale-version/already-resolved race here is not an
      // error, just a sign someone else got there first.
      .catch(() => {});
  }
}
