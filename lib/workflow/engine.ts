import type { Prisma, WorkflowState } from "@prisma/client";
import { prisma } from "../db";
import { logger } from "../log";

// Typed, database-backed state machine (docs/DATABASE_DESIGN.md's "Transition
// rules"). WorkflowCheckpoint holds the current state + an optimistic-
// concurrency version; every transition is also appended to AuditEvent so
// the full history survives a worker crash or app restart and recovery can
// replay from the last checkpoint instead of guessing.

const TRANSITIONS: Record<WorkflowState, WorkflowState[]> = {
  IMPORTED: ["QUEUED", "CANCELLED", "SKIPPED"],
  QUEUED: ["PROCESSING", "CANCELLED", "SKIPPED"],
  // PROCESSING -> READY_FOR_REVIEW is a direct edge, not just via
  // ANALYZED/DOCUMENTS_READY: Phase 3's browser-agent runner (lib/agent/runner.ts)
  // asks for approval directly once it reaches a submittable form — the
  // matching/tailoring pipeline that would populate ANALYZED/DOCUMENTS_READY
  // as distinct stops is Phase 4 scope (evidence-linked matching/tailoring,
  // docs/IMPLEMENTATION_PLAN.md Week 4) and isn't wired to this state
  // machine yet. Both routes are valid so Phase 4 can add the longer one
  // without a schema change.
  PROCESSING: ["ANALYZED", "NEEDS_INPUT", "READY_FOR_REVIEW", "FAILED", "CANCELLED", "SKIPPED"],
  ANALYZED: ["DOCUMENTS_READY", "NEEDS_INPUT", "FAILED", "CANCELLED", "SKIPPED"],
  NEEDS_INPUT: ["PROCESSING", "CANCELLED", "SKIPPED"],
  DOCUMENTS_READY: ["READY_FOR_REVIEW", "NEEDS_INPUT", "FAILED", "CANCELLED", "SKIPPED"],
  READY_FOR_REVIEW: ["APPROVED", "READY_FOR_REVIEW", "NEEDS_INPUT", "CANCELLED", "SKIPPED"],
  APPROVED: ["SUBMITTING", "READY_FOR_REVIEW", "CANCELLED"],
  SUBMITTING: ["SUBMITTED", "UNKNOWN", "FAILED"],
  // Reconciliation only (docs/DATABASE_DESIGN.md transition rule 6) — never
  // a direct retry straight back into the agent run.
  UNKNOWN: ["SUBMITTED", "READY_FOR_REVIEW", "FAILED"],
  // SUBMITTED is the one truly terminal state: never re-enterable, so a
  // confirmed submission can never be replayed (the mandatory safety gate
  // in docs/TESTING_STRATEGY.md — "zero ... duplicate sends").
  SUBMITTED: [],
  // Everything else that ends a run without submitting is retryable — the
  // candidate can simply apply again.
  FAILED: ["QUEUED"],
  SKIPPED: ["QUEUED"],
  CANCELLED: ["QUEUED"],
};

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export class InvalidTransitionError extends Error {
  constructor(
    public from: WorkflowState,
    public to: WorkflowState,
  ) {
    super(`Cannot transition application workflow from ${from} to ${to}.`);
    this.name = "InvalidTransitionError";
  }
}

export class StaleCheckpointError extends Error {
  constructor() {
    super("The application's workflow state changed since it was last read — reload and retry.");
    this.name = "StaleCheckpointError";
  }
}

type ActorType = "candidate" | "system" | "worker";

export async function appendAuditEvent(
  tx: Prisma.TransactionClient,
  params: {
    applicationId?: string;
    ownerId: string;
    actorType: ActorType;
    event: string;
    reason?: string;
    payload?: Prisma.InputJsonValue;
  },
) {
  const sequence =
    (await tx.auditEvent.count({ where: { applicationId: params.applicationId ?? null, ownerId: params.ownerId } })) + 1;
  return tx.auditEvent.create({
    data: {
      applicationId: params.applicationId,
      ownerId: params.ownerId,
      sequence,
      actorType: params.actorType,
      event: params.event,
      reason: params.reason,
      payload: params.payload,
    },
  });
}

/**
 * Validate and apply one state transition, atomically bumping the
 * checkpoint's optimistic-concurrency version, mirroring the state onto
 * Application.state for cheap querying, and recording the transition in
 * AuditEvent. Throws InvalidTransitionError for an illegal edge and
 * StaleCheckpointError if `expectedVersion` no longer matches (someone else
 * transitioned this application first — reload and retry).
 */
export async function transitionWorkflow(params: {
  applicationId: string;
  to: WorkflowState;
  expectedVersion: number;
  actorType: ActorType;
  reason?: string;
  context?: Prisma.InputJsonValue;
  tx?: Prisma.TransactionClient;
}): Promise<{ state: WorkflowState; version: number }> {
  const run = async (tx: Prisma.TransactionClient) => {
    const [checkpoint, application] = await Promise.all([
      tx.workflowCheckpoint.findUnique({ where: { applicationId: params.applicationId } }),
      tx.application.findUnique({ where: { id: params.applicationId }, select: { ownerId: true } }),
    ]);
    if (!checkpoint || !application) throw new Error(`No workflow checkpoint for application ${params.applicationId}.`);
    if (checkpoint.version !== params.expectedVersion) throw new StaleCheckpointError();
    if (!canTransition(checkpoint.state, params.to)) throw new InvalidTransitionError(checkpoint.state, params.to);

    const updated = await tx.workflowCheckpoint.updateMany({
      where: { applicationId: params.applicationId, version: params.expectedVersion },
      data: {
        state: params.to,
        version: { increment: 1 },
        context: params.context ?? (checkpoint.context as Prisma.InputJsonValue),
      },
    });
    // Someone else won the race between our read and this write.
    if (updated.count === 0) throw new StaleCheckpointError();

    await tx.application.update({ where: { id: params.applicationId }, data: { state: params.to, version: { increment: 1 } } });
    await appendAuditEvent(tx, {
      applicationId: params.applicationId,
      ownerId: application.ownerId,
      actorType: params.actorType,
      event: "workflow_transition",
      reason: params.reason ?? `${checkpoint.state} -> ${params.to}`,
      payload: { from: checkpoint.state, to: params.to },
    });
    logger.info(
      { applicationId: params.applicationId, from: checkpoint.state, to: params.to, actorType: params.actorType },
      "workflow transition",
    );
    return { state: params.to, version: checkpoint.version + 1 };
  };
  return params.tx ? run(params.tx) : prisma.$transaction(run);
}

export async function getCheckpoint(applicationId: string) {
  return prisma.workflowCheckpoint.findUnique({ where: { applicationId } });
}
