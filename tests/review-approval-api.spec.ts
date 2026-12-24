import { expect, test } from "@playwright/test";
import { GET as getReview, POST as postReview } from "../app/api/jobs/[id]/review/route";
import { POST as postApprove, DELETE as deleteApprove } from "../app/api/jobs/[id]/approve/route";
import { POST as postExecute } from "../app/api/jobs/[id]/execute/route";
import { GET as getTracker } from "../app/api/tracker/route";
import { GET as getReconciliation } from "../app/api/reconciliation/route";
import { makeReadyApplication } from "./helpers/reviewFixtures";

function ctx(id: string) {
  return { params: Promise.resolve({ id }) } as never;
}

/**
 * Phase 6 item 6I's route-level wiring tests — distinct from
 * tests/review-approval-execution.spec.ts, which calls lib/review,
 * lib/approval and lib/execution directly. These exercise the actual
 * Next.js route handlers (request parsing, mode validation, error-to-
 * badRequest mapping, ownership resolution via getCurrentOwnerId), the same
 * way tests/approval-gate.spec.ts already does for app/api/applications.
 */
test.describe("Phase 6 API routes (item 6I)", () => {
  test("review -> approve -> execute through the actual route handlers", async () => {
    const { jobId } = await makeReadyApplication();

    const prepareRes = await postReview(new Request(`http://localhost/api/jobs/${jobId}/review`, { method: "POST" }), ctx(jobId));
    expect(prepareRes.status).toBe(200);
    const { review } = (await prepareRes.json()) as { review: { id: string; payloadDigest: string } };
    expect(review.id).toBeTruthy();

    const getRes = await getReview(new Request(`http://localhost/api/jobs/${jobId}/review`), ctx(jobId));
    const { review: fetched, approval: noApproval } = (await getRes.json()) as { review: { id: string }; approval: unknown };
    expect(fetched.id).toBe(review.id);
    expect(noApproval).toBeNull();

    const approveRes = await postApprove(
      new Request(`http://localhost/api/jobs/${jobId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" }),
      }),
      ctx(jobId),
    );
    expect(approveRes.status).toBe(200);
    const { approval, state: approvedState } = (await approveRes.json()) as { approval: { id: string }; state: string };
    expect(approvedState).toBe("APPROVED");

    const executeRes = await postExecute(
      new Request(`http://localhost/api/jobs/${jobId}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId: approval.id }),
      }),
      ctx(jobId),
    );
    expect(executeRes.status).toBe(200);
    const { attempt, state: finalState } = (await executeRes.json()) as { attempt: { status: string }; state: string };
    expect(attempt.status).toBe("confirmed");
    expect(finalState).toBe("SUBMITTED");
  });

  test("the approve route rejects mode 'live' with 400, never reaching lib/approval/service.ts", async () => {
    const { jobId } = await makeReadyApplication();
    const prepareRes = await postReview(new Request(`http://localhost/api/jobs/${jobId}/review`, { method: "POST" }), ctx(jobId));
    const { review } = (await prepareRes.json()) as { review: { id: string; payloadDigest: string } };

    const res = await postApprove(
      new Request(`http://localhost/api/jobs/${jobId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId: review.id, payloadDigest: review.payloadDigest, mode: "live" }),
      }),
      ctx(jobId),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/mode must be one of/i);
  });

  test("routes for a job that doesn't exist return 404, not a 500", async () => {
    const res = await postReview(new Request("http://localhost/api/jobs/does-not-exist/review", { method: "POST" }), ctx("does-not-exist"));
    expect(res.status).toBe(404);
  });

  test("revoking an approval through the route returns the application to READY_FOR_REVIEW", async () => {
    const { jobId } = await makeReadyApplication();
    const prepareRes = await postReview(new Request(`http://localhost/api/jobs/${jobId}/review`, { method: "POST" }), ctx(jobId));
    const { review } = (await prepareRes.json()) as { review: { id: string; payloadDigest: string } };
    const approveRes = await postApprove(
      new Request(`http://localhost/api/jobs/${jobId}/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" }) }),
      ctx(jobId),
    );
    const { approval } = (await approveRes.json()) as { approval: { id: string } };

    const revokeRes = await deleteApprove(
      new Request(`http://localhost/api/jobs/${jobId}/approve`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approvalId: approval.id }) }),
      ctx(jobId),
    );
    expect(revokeRes.status).toBe(200);
    const { state } = (await revokeRes.json()) as { state: string };
    expect(state).toBe("READY_FOR_REVIEW");
  });

  test("tracker and reconciliation list routes respond 200 with well-formed empty results when nothing is pending", async () => {
    const trackerRes = await getTracker(new Request("http://localhost/api/tracker"));
    expect(trackerRes.status).toBe(200);
    const tracker = (await trackerRes.json()) as { items: unknown[]; total: number };
    expect(Array.isArray(tracker.items)).toBe(true);

    const reconciliationRes = await getReconciliation();
    expect(reconciliationRes.status).toBe(200);
    const reconciliation = (await reconciliationRes.json()) as { attempts: unknown[] };
    expect(Array.isArray(reconciliation.attempts)).toBe(true);
  });
});
