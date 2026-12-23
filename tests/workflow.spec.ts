import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { recoverIfOrphaned } from "../lib/repo/applications";
import { InvalidTransitionError, StaleCheckpointError, getCheckpoint, transitionWorkflow } from "../lib/workflow/engine";

// Real Postgres (tests/global-setup.ts) — these exercise the actual state
// machine, optimistic-concurrency version bump and audit trail, not a mock.

async function makeApplication() {
  const ownerId = await getCurrentOwnerId();
  const jobId = `web-${randomUUID().slice(0, 12)}`;
  await prisma.job.create({
    data: {
      id: jobId,
      ownerId,
      source: "web",
      provider: "web",
      externalId: jobId,
      canonicalUrl: `https://example.com/jobs/${jobId}`,
      applyUrl: `https://example.com/jobs/${jobId}/apply`,
      title: "Test Role",
      company: "Test Co",
      location: "Remote",
      fetchedAt: new Date(),
    },
  });
  const importRow = await prisma.importRow.create({
    data: { ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: `https://example.com/jobs/${jobId}`, decision: "accepted", jobId },
  });
  const application = await prisma.application.create({
    data: { ownerId, jobId, acceptedRowId: importRow.id, state: "IMPORTED" },
  });
  await prisma.workflowCheckpoint.create({ data: { applicationId: application.id, state: "IMPORTED", version: 0, context: {} } });
  return { ownerId, jobId, applicationId: application.id };
}

test.describe("workflow state machine", () => {
  test("a valid transition bumps the checkpoint version and mirrors onto Application.state", async () => {
    const { applicationId } = await makeApplication();
    const result = await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate" });
    expect(result).toEqual({ state: "QUEUED", version: 1 });

    const checkpoint = await getCheckpoint(applicationId);
    expect(checkpoint?.state).toBe("QUEUED");
    expect(checkpoint?.version).toBe(1);

    const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(application.state).toBe("QUEUED");
    expect(application.version).toBe(1);
  });

  test("an illegal edge is rejected and nothing changes", async () => {
    const { applicationId } = await makeApplication();
    await expect(transitionWorkflow({ applicationId, to: "SUBMITTED", expectedVersion: 0, actorType: "candidate" })).rejects.toThrow(InvalidTransitionError);
    const checkpoint = await getCheckpoint(applicationId);
    expect(checkpoint?.state).toBe("IMPORTED");
    expect(checkpoint?.version).toBe(0);
  });

  test("SUBMITTED is terminal — no edge leads out of it, so a confirmed submission can never be replayed", async () => {
    const { applicationId } = await makeApplication();
    let v = 0;
    for (const to of ["QUEUED", "PROCESSING", "READY_FOR_REVIEW", "APPROVED", "SUBMITTING", "SUBMITTED"] as const) {
      const result = await transitionWorkflow({ applicationId, to, expectedVersion: v, actorType: "system" });
      v = result.version;
    }
    await expect(transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: v, actorType: "candidate" })).rejects.toThrow(InvalidTransitionError);
    await expect(transitionWorkflow({ applicationId, to: "FAILED", expectedVersion: v, actorType: "system" })).rejects.toThrow(InvalidTransitionError);
  });

  test("a stale expectedVersion is rejected (optimistic concurrency)", async () => {
    const { applicationId } = await makeApplication();
    await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate" });
    // Still passing the old version 0 — someone else already moved it to version 1.
    await expect(transitionWorkflow({ applicationId, to: "PROCESSING", expectedVersion: 0, actorType: "system" })).rejects.toThrow(StaleCheckpointError);
  });

  test("two concurrent transitions from the same version: exactly one wins, the other sees a stale version", async () => {
    const { applicationId } = await makeApplication();
    const results = await Promise.allSettled([
      transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate" }),
      transitionWorkflow({ applicationId, to: "CANCELLED", expectedVersion: 0, actorType: "candidate" }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(StaleCheckpointError);
  });

  test("every transition is recorded in the audit trail", async () => {
    const { applicationId, ownerId } = await makeApplication();
    await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate", reason: "started" });
    await transitionWorkflow({ applicationId, to: "PROCESSING", expectedVersion: 1, actorType: "system" });
    const events = await prisma.auditEvent.findMany({ where: { applicationId, ownerId }, orderBy: { sequence: "asc" } });
    expect(events.map((e) => e.event)).toEqual(["workflow_transition", "workflow_transition"]);
    expect(events[0].reason).toBe("started");
    expect((events[0].payload as { from: string; to: string }).to).toBe("QUEUED");
  });

  test("retryable terminal states (FAILED, CANCELLED, SKIPPED) can go back to QUEUED; SUBMITTED cannot", async () => {
    // FAILED is only reachable from a processing-stage state in this table
    // (see lib/workflow/engine.ts), not directly from IMPORTED — advance
    // there first for that one case.
    const viaFailed = await makeApplication();
    let v = (await transitionWorkflow({ applicationId: viaFailed.applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate" })).version;
    v = (await transitionWorkflow({ applicationId: viaFailed.applicationId, to: "PROCESSING", expectedVersion: v, actorType: "system" })).version;
    const failed = await transitionWorkflow({ applicationId: viaFailed.applicationId, to: "FAILED", expectedVersion: v, actorType: "system" });
    const retryAfterFailed = await transitionWorkflow({ applicationId: viaFailed.applicationId, to: "QUEUED", expectedVersion: failed.version, actorType: "candidate" });
    expect(retryAfterFailed.state).toBe("QUEUED");

    for (const terminal of ["CANCELLED", "SKIPPED"] as const) {
      const { applicationId } = await makeApplication();
      const toTerminal = await transitionWorkflow({ applicationId, to: terminal, expectedVersion: 0, actorType: "system" });
      const retry = await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: toTerminal.version, actorType: "candidate" });
      expect(retry.state).toBe("QUEUED");
    }
  });
});

test.describe("crash recovery", () => {
  test("an application left PROCESSING by a crashed run recovers to FAILED (retryable)", async () => {
    const { applicationId } = await makeApplication();
    const queued = await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: 0, actorType: "candidate" });
    const processing = await transitionWorkflow({ applicationId, to: "PROCESSING", expectedVersion: queued.version, actorType: "system" });

    const recovered = await recoverIfOrphaned(applicationId, processing.state, processing.version);
    expect(recovered.state).toBe("FAILED");

    // And it is now retryable.
    const retry = await transitionWorkflow({ applicationId, to: "QUEUED", expectedVersion: recovered.version, actorType: "candidate" });
    expect(retry.state).toBe("QUEUED");
  });

  test("an application left SUBMITTING by a crashed run recovers to UNKNOWN, never silently FAILED or SUBMITTED", async () => {
    const { applicationId } = await makeApplication();
    let v = 0;
    for (const to of ["QUEUED", "PROCESSING", "READY_FOR_REVIEW", "APPROVED", "SUBMITTING"] as const) {
      const r = await transitionWorkflow({ applicationId, to, expectedVersion: v, actorType: "system" });
      v = r.version;
    }
    const recovered = await recoverIfOrphaned(applicationId, "SUBMITTING", v);
    expect(recovered.state).toBe("UNKNOWN");
  });

  test("a terminal or already-reconciled state is left untouched by recovery", async () => {
    const { applicationId } = await makeApplication();
    const recovered = await recoverIfOrphaned(applicationId, "IMPORTED", 0);
    expect(recovered).toEqual({ state: "IMPORTED", version: 0 });
  });
});
