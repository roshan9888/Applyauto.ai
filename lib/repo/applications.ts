import { randomUUID } from "crypto";
import { Prisma, type WorkflowState } from "@prisma/client";
import { prisma } from "../db";
import { appendAuditEvent, transitionWorkflow } from "../workflow/engine";
import { jobCreateData, mapJob } from "../store";
import type { Job } from "../types";

export class DuplicateJobError extends Error {
  constructor(public jobId: string) {
    super(`A posting with id ${jobId} already exists for this owner.`);
    this.name = "DuplicateJobError";
  }
}

function isUniqueConstraintError(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Atomically create the posting, the accepted import row and its Application
 * — resolving docs/DATABASE_DESIGN.md's transition rule 1 ("Resolve posting
 * identity and atomically create or reuse the application") as one
 * PostgreSQL transaction instead of the Phase 2 in-process import lock. The
 * posting's unique (ownerId, provider, tenant, externalId) constraint is now
 * the actual cross-process guarantee against a duplicate-import race — two
 * concurrent requests for the same posting can both reach this function, but
 * only one `tx.job.create` can win; the loser gets DuplicateJobError and the
 * caller records that row as a "duplicate" decision instead.
 *
 * A job_extraction BackgroundTask + OutboxEntry is written in the same
 * transaction, so "this posting was accepted" and "there is pending
 * background work for it" can never disagree.
 */
export async function acceptImportedJob(params: {
  ownerId: string;
  requestId: string;
  rowNo: number;
  source: "paste" | "csv";
  originalUrl: string;
  job: Job;
}): Promise<{ job: Job; importRowId: string; applicationId: string }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const jobRow = await tx.job.create({ data: jobCreateData(params.ownerId, params.job) });

      const importRow = await tx.importRow.create({
        data: {
          ownerId: params.ownerId,
          requestId: params.requestId,
          rowNo: params.rowNo,
          source: params.source,
          originalUrl: params.originalUrl,
          decision: "accepted",
          jobId: jobRow.id,
        },
      });

      const application = await tx.application.create({
        data: {
          ownerId: params.ownerId,
          jobId: jobRow.id,
          acceptedRowId: importRow.id,
          state: "IMPORTED",
        },
      });

      await tx.workflowCheckpoint.create({
        data: { applicationId: application.id, state: "IMPORTED", version: 0, context: {} },
      });

      await appendAuditEvent(tx, {
        applicationId: application.id,
        ownerId: params.ownerId,
        actorType: "system",
        event: "import_accepted",
        reason: `Accepted from ${params.source} import row ${params.rowNo}`,
        payload: { jobId: jobRow.id, importRowId: importRow.id },
      });

      const idempotencyKey = `job_extraction:${jobRow.id}`;
      const task = await tx.backgroundTask.create({
        data: { queue: "job_extraction", refId: jobRow.id, ownerId: params.ownerId, idempotencyKey },
      });
      await tx.outboxEntry.create({
        data: { taskId: task.id, queue: "job_extraction", payload: { jobId: jobRow.id, applicationId: application.id } },
      });

      return { job: mapJob(jobRow), importRowId: importRow.id, applicationId: application.id };
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new DuplicateJobError(params.job.id);
    throw err;
  }
}

export async function recordRejectedOrDuplicateRow(params: {
  ownerId: string;
  requestId: string;
  rowNo: number;
  source: "paste" | "csv";
  originalUrl: string;
  decision: "duplicate" | "rejected";
  reason: string;
  jobId?: string;
}) {
  return prisma.importRow.create({
    data: {
      ownerId: params.ownerId,
      requestId: params.requestId,
      rowNo: params.rowNo,
      source: params.source,
      originalUrl: params.originalUrl,
      decision: params.decision,
      reason: params.reason,
      jobId: params.jobId ?? null,
    },
  });
}

export const newRequestId = () => randomUUID();

/** The Application + current workflow checkpoint for a job — every job that reached this system came through acceptImportedJob, so this always exists once a posting has been accepted. */
export async function getApplicationForJob(ownerId: string, jobId: string) {
  const application = await prisma.application.findUnique({
    where: { ownerId_jobId: { ownerId, jobId } },
    include: { checkpoint: true },
  });
  if (!application?.checkpoint) throw new Error(`No application/workflow checkpoint for job ${jobId}.`);
  return { applicationId: application.id, state: application.checkpoint.state, version: application.checkpoint.version };
}

const ORPHANABLE_TO_FAILED: WorkflowState[] = ["QUEUED", "PROCESSING", "NEEDS_INPUT", "READY_FOR_REVIEW", "APPROVED"];

/**
 * Recovery after a worker crash or app restart (Phase 3 §3/§9): this app
 * runs at most one browser-agent session at a time in a single process, so
 * if the caller has no live in-memory run for this application yet its
 * checkpoint claims an "active" state, that state can only be left over
 * from a process that died mid-run. Reconcile it to a safe, resumable state
 * before anything is allowed to start again — a lease that died mid-submit
 * becomes UNKNOWN (never silently FAILED, since the real-world submission
 * may or may not have gone through), everything earlier becomes FAILED
 * (retryable — no external side effect could have happened yet).
 */
export async function recoverIfOrphaned(
  applicationId: string,
  state: WorkflowState,
  version: number,
): Promise<{ state: WorkflowState; version: number }> {
  if (ORPHANABLE_TO_FAILED.includes(state)) {
    return transitionWorkflow({ applicationId, to: "FAILED", expectedVersion: version, actorType: "system", reason: "interrupted — app restarted" });
  }
  if (state === "SUBMITTING") {
    return transitionWorkflow({ applicationId, to: "UNKNOWN", expectedVersion: version, actorType: "system", reason: "interrupted mid-submit — app restarted, outcome unverified" });
  }
  return { state, version };
}
