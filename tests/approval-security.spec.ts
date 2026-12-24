import { expect, test } from "@playwright/test";
import { randomUUID } from "crypto";
import { prisma } from "../lib/db";
import { createOrRefreshReview } from "../lib/review/snapshot";
import { grantApproval, revokeApproval, ApprovalError } from "../lib/approval/service";
import { dispatchAttempt, DispatchError } from "../lib/execution/dispatch";
import { listUnreconciledAttempts } from "../lib/reconciliation";
import { LiveExecutor } from "../lib/execution/liveExecutor";
import { makeReadyApplication, makeApprovedApplication } from "./helpers/reviewFixtures";

/**
 * Phase 6 item 6J's security regression suite. Each test is an adversarial
 * or crash scenario the mandatory safety targets name explicitly: zero
 * unauthorized submissions, zero duplicate simulated submissions, zero
 * automatic retries after uncertain outcomes, zero stale approval
 * acceptance, zero false confirmations, zero external employer data
 * transmissions. tests/review-approval-execution.spec.ts already covers the
 * core happy paths plus expiry/revocation/duplicate-dispatch/reconciliation —
 * this file covers everything adversarial those didn't.
 */
test.describe("Phase 6 security regression (item 6J)", () => {
  test("an approval for a different application is rejected at grant time", async () => {
    const a = await makeReadyApplication();
    const b = await makeReadyApplication();
    const reviewA = await createOrRefreshReview({ applicationId: a.applicationId, ownerId: a.ownerId });
    // Try to grant approval against application B using application A's review id.
    await expect(
      grantApproval({ applicationId: b.applicationId, ownerId: b.ownerId, reviewId: reviewA.id, payloadDigest: reviewA.payloadDigest, mode: "simulated" }),
    ).rejects.toThrow(ApprovalError);
  });

  test("an approval for a different owner is rejected everywhere ownership is checked", async () => {
    const { applicationId, reviewId, approvalId } = await makeApprovedApplication("simulated");
    const otherOwner = await prisma.user.create({ data: { authSubject: `test-${randomUUID()}` } });
    await expect(grantApproval({ applicationId, ownerId: otherOwner.id, reviewId, payloadDigest: "irrelevant", mode: "simulated" })).rejects.toThrow(ApprovalError);
    await expect(revokeApproval({ applicationId, ownerId: otherOwner.id, approvalId, reason: "x" })).rejects.toThrow(ApprovalError);
    await expect(dispatchAttempt({ applicationId, ownerId: otherOwner.id, approvalId })).rejects.toThrow(DispatchError);
  });

  test("a tampered payloadDigest is rejected even when reviewId is correct (snapshot-digest verification)", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();
    const review = await createOrRefreshReview({ applicationId, ownerId });
    await expect(
      grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: "0".repeat(64), mode: "simulated" }),
    ).rejects.toThrow(ApprovalError);
    const approvals = await prisma.approval.findMany({ where: { reviewId: review.id } });
    expect(approvals.length).toBe(0);
  });

  test("approving a review that is no longer the application's current review is rejected", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();
    const review = await createOrRefreshReview({ applicationId, ownerId });
    // Forge a stale "current review" pointer mismatch by clearing it.
    await prisma.application.update({ where: { id: applicationId }, data: { currentReviewId: null } });
    await expect(
      grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" }),
    ).rejects.toThrow(ApprovalError);
  });

  test("dispatch refuses an approval whose review is no longer current, even if the approval row itself is still 'valid'", async () => {
    const { ownerId, applicationId, reviewId, approvalId } = await makeApprovedApplication("simulated");
    // Simulate a reinspection that moved currentReviewId elsewhere without going through the
    // normal revoke path (defense in depth against any future code path that forgets to revoke).
    const otherReview = await prisma.review.findUniqueOrThrow({ where: { id: reviewId } });
    const forged = await prisma.review.create({
      data: {
        applicationId,
        ownerId,
        draftId: otherReview.draftId,
        profileVersionId: otherReview.profileVersionId,
        planId: otherReview.planId,
        planVersion: otherReview.planVersion,
        destination: otherReview.destination,
        formDigest: "forged",
        finalAnswers: otherReview.finalAnswers as object,
        documentRefs: otherReview.documentRefs as object,
        consentSelections: otherReview.consentSelections as object,
        payloadDigest: "forged-digest",
      },
    });
    await prisma.application.update({ where: { id: applicationId }, data: { currentReviewId: forged.id } });
    await expect(dispatchAttempt({ applicationId, ownerId, approvalId })).rejects.toThrow(DispatchError);
  });

  test("dispatch refuses an approval whose plan has since been superseded (destination/form changed after approval)", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    const approval = await prisma.approval.findUniqueOrThrow({ where: { id: approvalId }, include: { review: true } });
    const plan = await prisma.applicationPlan.findUniqueOrThrow({ where: { id: approval.review.planId } });
    // A new plan version appears (e.g. a background reinspection) without the review being refreshed first.
    await prisma.applicationPlan.create({
      data: {
        applicationId,
        version: plan.version + 1,
        profileVersionId: plan.profileVersionId,
        draftId: plan.draftId,
        platform: plan.platform,
        originalUrl: plan.originalUrl,
        verifiedDestination: "https://example.com/jobs/changed/apply",
        formSnapshotDigest: "changed",
        fieldCount: plan.fieldCount,
        classifiedCount: plan.classifiedCount,
        proposedAnswers: plan.proposedAnswers as object,
        missingInformation: [],
        validationErrors: [],
        requiredHumanDecisions: [],
      },
    });
    await prisma.applicationPlan.update({ where: { id: plan.id }, data: { supersededAt: new Date() } });
    await expect(dispatchAttempt({ applicationId, ownerId, approvalId })).rejects.toThrow(DispatchError);
  });

  test("a hand-crafted approval row with mode 'live' is still refused by dispatch (defense in depth beyond the grant-time gate)", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();
    const review = await createOrRefreshReview({ applicationId, ownerId });
    const approval = await prisma.approval.create({
      data: { reviewId: review.id, ownerId, mode: "live", expiresAt: new Date(Date.now() + 60_000) },
    });
    await prisma.workflowCheckpoint.update({ where: { applicationId }, data: { state: "APPROVED" } });
    await prisma.application.update({ where: { id: applicationId }, data: { state: "APPROVED" } });
    await expect(dispatchAttempt({ applicationId, ownerId, approvalId: approval.id })).rejects.toThrow(DispatchError);
    const attempts = await prisma.attempt.findMany({ where: { applicationId } });
    expect(attempts.length).toBe(0);
  });

  test("LiveExecutor fails closed immediately — zero fetch/browser calls of any kind", async () => {
    const originalFetch = global.fetch;
    let fetchCalls = 0;
    global.fetch = (async (...args: Parameters<typeof fetch>) => {
      fetchCalls++;
      return originalFetch(...args);
    }) as typeof fetch;
    try {
      await expect(new LiveExecutor().execute({ applicationId: "x", ownerId: "y", reviewId: "z", destination: "https://example.com", finalAnswers: [] })).rejects.toThrow(/disabled/i);
      expect(fetchCalls).toBe(0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test("a crashed (orphaned) SUBMITTING attempt is recovered to UNKNOWN on next reconciliation-queue read, never silently left stuck or auto-retried", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    // Simulate a process crash between "consume approval + create attempt + -> SUBMITTING" and
    // the executor resolving the outcome: do exactly the first half by hand, never calling execute().
    await prisma.approval.update({ where: { id: approvalId }, data: { consumedAt: new Date() } });
    const attempt = await prisma.attempt.create({ data: { applicationId, approvalId, executionMode: "simulated", status: "dispatching" } });
    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    await prisma.workflowCheckpoint.update({ where: { applicationId }, data: { state: "SUBMITTING", version: checkpoint.version + 1 } });
    await prisma.application.update({ where: { id: applicationId }, data: { state: "SUBMITTING", version: { increment: 1 } } });

    const pending = await listUnreconciledAttempts(ownerId);
    expect(pending.some((a) => a.id === attempt.id)).toBe(true);

    const recovered = await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(recovered.status).toBe("unknown");
    const finalCheckpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    expect(finalCheckpoint.state).toBe("UNKNOWN");

    // Never auto-retried: no new Attempt was created by the recovery pass itself.
    const allAttempts = await prisma.attempt.findMany({ where: { applicationId } });
    expect(allAttempts.length).toBe(1);
  });

  test("an ambiguous synthetic-employer response is never treated as a false confirmation", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("synthetic_employer");
    const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId, syntheticOutcomeOverride: "ambiguous" });
    expect(attempt.status).toBe("unknown");
    expect(state).toBe("UNKNOWN");
  });

  test("lib/execution and lib/approval never import the legacy live runner, and the legacy runner never imports the new approval/execution engine", async () => {
    const fs = await import("fs/promises");
    const path = await import("path");
    const root = path.join(__dirname, "..");
    async function fileImportsFrom(file: string, needle: string) {
      const content = await fs.readFile(path.join(root, file), "utf8");
      return content.includes(needle);
    }
    for (const file of ["lib/execution/dispatch.ts", "lib/execution/simulationExecutor.ts", "lib/execution/syntheticEmployer/executor.ts", "lib/execution/liveExecutor.ts", "lib/approval/service.ts", "lib/review/snapshot.ts"]) {
      expect(await fileImportsFrom(file, "agent/runner")).toBe(false);
      expect(await fileImportsFrom(file, "agent/actions")).toBe(false);
    }
    for (const needle of ["lib/review/", "lib/approval/", "lib/execution/", "../review/", "../approval/", "../execution/"]) {
      expect(await fileImportsFrom("lib/agent/runner.ts", needle)).toBe(false);
    }
  });
});
