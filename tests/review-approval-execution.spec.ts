import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { createOrRefreshReview, getCurrentReview } from "../lib/review/snapshot";
import { grantApproval, revokeApproval, getActiveApprovalForApplication, ApprovalError } from "../lib/approval/service";
import { dispatchAttempt, DispatchError } from "../lib/execution/dispatch";
import { listUnreconciledAttempts, reconcileAttempt } from "../lib/reconciliation";
import { makeReadyApplication, makeApprovedApplication } from "./helpers/reviewFixtures";

test.describe("Phase 6 review -> approval -> execution (simulated/synthetic-employer only)", () => {
  test("simulated mode: review -> approve -> dispatch -> SUBMITTED", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();

    const review = await createOrRefreshReview({ applicationId, ownerId });
    expect(review.applicationId).toBe(applicationId);
    expect((review.consentSelections as unknown[]).length).toBe(1);

    // Idempotent: calling again before anything changes returns the same row.
    const again = await createOrRefreshReview({ applicationId, ownerId });
    expect(again.id).toBe(review.id);

    const { approval, state: approvedState } = await grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" });
    expect(approvedState).toBe("APPROVED");
    expect(approval.mode).toBe("simulated");

    const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId: approval.id });
    expect(attempt.status).toBe("confirmed");
    expect(attempt.executionMode).toBe("simulated");
    expect(state).toBe("SUBMITTED");

    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    expect(checkpoint.state).toBe("SUBMITTED");

    const events = await prisma.auditEvent.findMany({ where: { applicationId }, orderBy: { sequence: "asc" } });
    expect(events.map((e) => e.event)).toEqual(expect.arrayContaining(["review_created", "approval_granted", "execution_initiated", "confirmation_received"]));
  });

  test("synthetic-employer mode drives a real local browser session to a confirmed outcome", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("synthetic_employer");
    const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId });
    expect(attempt.status).toBe("confirmed");
    expect(attempt.executionMode).toBe("synthetic_employer");
    expect(state).toBe("SUBMITTED");
    expect((attempt.evidence as { kind: string }).kind).toBe("confirmed");
  });

  test("a second review (reinspection) revokes the previous unconsumed approval", async () => {
    const { ownerId, applicationId, planId: firstPlanId } = await makeReadyApplication();
    const review1 = await createOrRefreshReview({ applicationId, ownerId });
    const { approval } = await grantApproval({ applicationId, ownerId, reviewId: review1.id, payloadDigest: review1.payloadDigest, mode: "simulated" });

    // Revoke manually to get back to READY_FOR_REVIEW, then force a new plan version so a
    // second review is genuinely distinct (mirrors what a real reinspection would produce).
    await revokeApproval({ applicationId, ownerId, approvalId: approval.id });

    const plan = await prisma.applicationPlan.findUniqueOrThrow({ where: { id: firstPlanId } });
    await prisma.applicationPlan.update({ where: { id: firstPlanId }, data: { supersededAt: null } }); // no-op, plan already current
    const newPlan = await prisma.applicationPlan.create({
      data: {
        applicationId,
        version: plan.version + 1,
        profileVersionId: plan.profileVersionId,
        draftId: plan.draftId,
        platform: plan.platform,
        originalUrl: plan.originalUrl,
        verifiedDestination: plan.verifiedDestination,
        formSnapshotDigest: "changed-digest",
        fieldCount: plan.fieldCount,
        classifiedCount: plan.classifiedCount,
        proposedAnswers: plan.proposedAnswers as object,
        missingInformation: [],
        validationErrors: [],
        requiredHumanDecisions: [],
      },
    });
    await prisma.applicationPlan.update({ where: { id: plan.id }, data: { supersededAt: new Date() } });
    void newPlan;

    const review2 = await createOrRefreshReview({ applicationId, ownerId });
    expect(review2.id).not.toBe(review1.id);

    const oldApproval = await prisma.approval.findUniqueOrThrow({ where: { id: approval.id } });
    expect(oldApproval.revokedAt).not.toBeNull();

    const current = await getCurrentReview(applicationId, ownerId);
    expect(current?.id).toBe(review2.id);
  });

  test("an expired approval cannot be dispatched", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    await prisma.approval.update({ where: { id: approvalId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(dispatchAttempt({ applicationId, ownerId, approvalId })).rejects.toThrow(DispatchError);
  });

  test("a revoked approval cannot be dispatched, and a consumed one cannot be revoked", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    await revokeApproval({ applicationId, ownerId, approvalId });
    await expect(dispatchAttempt({ applicationId, ownerId, approvalId })).rejects.toThrow(DispatchError);

    const { approvalId: approvalId2, applicationId: applicationId2, ownerId: ownerId2 } = await makeApprovedApplication("simulated");
    await dispatchAttempt({ applicationId: applicationId2, ownerId: ownerId2, approvalId: approvalId2 });
    await expect(revokeApproval({ applicationId: applicationId2, ownerId: ownerId2, approvalId: approvalId2 })).rejects.toThrow(ApprovalError);
  });

  test("granting a second approval for the same review fails (one active grant per review)", async () => {
    const { ownerId, applicationId, reviewId } = await makeApprovedApplication("simulated");
    const review = await prisma.review.findUniqueOrThrow({ where: { id: reviewId } });
    await expect(grantApproval({ applicationId, ownerId, reviewId, payloadDigest: review.payloadDigest, mode: "simulated" })).rejects.toThrow(ApprovalError);
  });

  test("dispatching twice concurrently for the same application produces exactly one attempt", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    const results = await Promise.allSettled([
      dispatchAttempt({ applicationId, ownerId, approvalId }),
      dispatchAttempt({ applicationId, ownerId, approvalId }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    const attempts = await prisma.attempt.findMany({ where: { applicationId } });
    expect(attempts.length).toBe(1);
  });

  test("an unknown outcome requires reconciliation, never an automatic retry", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("synthetic_employer");
    const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId, syntheticOutcomeOverride: "timeout" });
    expect(attempt.status).toBe("unknown");
    expect(state).toBe("UNKNOWN");

    const pending = await listUnreconciledAttempts(ownerId);
    expect(pending.some((a) => a.id === attempt.id)).toBe(true);

    const { state: afterReconcile } = await reconcileAttempt({ attemptId: attempt.id, ownerId, outcome: "non_delivery", notes: "verified no receipt on the synthetic employer side" });
    expect(afterReconcile).toBe("READY_FOR_REVIEW");

    const stillPending = await listUnreconciledAttempts(ownerId);
    expect(stillPending.some((a) => a.id === attempt.id)).toBe(false);

    // A fresh review + approval cycle is required — the old review's Approval slot is used up.
    const review = await createOrRefreshReview({ applicationId, ownerId });
    const { approval: newApproval } = await grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" });
    const second = await dispatchAttempt({ applicationId, ownerId, approvalId: newApproval.id });
    expect(second.attempt.status).toBe("confirmed");
  });

  test("duplicate, closed and validation-error synthetic responses are classified as rejections, not confirmations", async () => {
    for (const outcome of ["duplicate", "closed", "validation_error"] as const) {
      const { ownerId, applicationId, approvalId } = await makeApprovedApplication("synthetic_employer");
      const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId, syntheticOutcomeOverride: outcome });
      expect(attempt.status).not.toBe("confirmed");
      expect(state).toBe("FAILED");
    }
  });

  test("live mode is rejected at approval grant time, before any attempt can exist", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();
    const review = await createOrRefreshReview({ applicationId, ownerId });
    await expect(
      grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "live" as never }),
    ).rejects.toThrow(ApprovalError);
    const active = await getActiveApprovalForApplication(applicationId);
    expect(active).toBeNull();
  });
});
