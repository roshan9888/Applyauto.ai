import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { createOrRefreshReview } from "../lib/review/snapshot";
import { grantApproval } from "../lib/approval/service";
import { dispatchAttempt } from "../lib/execution/dispatch";
import { listTrackedApplications } from "../lib/tracker";
import { makeReadyApplication, makeApprovedApplication } from "./helpers/reviewFixtures";

function percentile(sorted: number[], p: number) {
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

/**
 * Phase 6 item 6K's performance/reliability pass. These numbers are measured
 * from this exact run, against the real (test) Postgres instance — nothing
 * here is a fabricated or assumed figure. Scale is modest (an app for one
 * local candidate, not a multi-tenant service) but large enough to exercise
 * real concurrency: 100 application records, 10 concurrent full prep->
 * approve->dispatch cycles across distinct applications, and a genuine
 * concurrent-approval race against one shared application.
 */
test.describe("Phase 6 performance and reliability (item 6K)", () => {
  test("10 concurrent prepare->approve->dispatch (simulated) cycles across distinct applications — measured latency, zero cross-application interference", async () => {
    const durations: number[] = [];
    const results = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const started = Date.now();
        const { ownerId, applicationId } = await makeReadyApplication();
        const review = await createOrRefreshReview({ applicationId, ownerId });
        const { approval } = await grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" });
        const { attempt, state } = await dispatchAttempt({ applicationId, ownerId, approvalId: approval.id });
        durations.push(Date.now() - started);
        return { applicationId, attempt, state };
      }),
    );

    expect(results.every((r) => r.attempt.status === "confirmed" && r.state === "SUBMITTED")).toBe(true);
    const applicationIds = new Set(results.map((r) => r.applicationId));
    expect(applicationIds.size).toBe(10); // no accidental row sharing/collision between concurrent cycles

    const sorted = [...durations].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    console.log(`[phase6-performance] 10 concurrent simulated prep->approve->dispatch cycles: p50=${p50}ms p95=${p95}ms max=${sorted[sorted.length - 1]}ms`);
    expect(p95).toBeLessThan(10_000); // generous bound — this is a correctness/sanity check, not a strict SLA

    for (const r of results) {
      const attempts = await prisma.attempt.findMany({ where: { applicationId: r.applicationId } });
      expect(attempts.length).toBe(1); // no duplicate dispatch under concurrent load
    }
  });

  test("100 application records: tracker listing stays correct and reasonably fast with pagination", async () => {
    const ownerIds = new Set<string>();
    const started = Date.now();
    for (let i = 0; i < 100; i++) {
      const { ownerId } = await makeReadyApplication();
      ownerIds.add(ownerId);
    }
    const seedMs = Date.now() - started;
    console.log(`[phase6-performance] seeded 100 application records in ${seedMs}ms`);
    expect(ownerIds.size).toBe(1); // single bootstrapped owner, per CLAUDE.md's single-local-candidate target
    const ownerId = [...ownerIds][0];

    const listStarted = Date.now();
    const page1 = await listTrackedApplications({ ownerId, page: 1, pageSize: 20 });
    const listMs = Date.now() - listStarted;
    console.log(`[phase6-performance] tracker page 1 of ${page1.total} applications in ${listMs}ms`);
    expect(page1.items.length).toBe(20);
    expect(page1.total).toBeGreaterThanOrEqual(100);
    expect(listMs).toBeLessThan(2000);

    const lastPage = Math.ceil(page1.total / 20);
    const page2 = await listTrackedApplications({ ownerId, page: lastPage, pageSize: 20 });
    expect(page2.items.length).toBeGreaterThan(0);
  });

  test("20 concurrent approval attempts against one application — exactly one wins, zero duplicate simulated submissions", async () => {
    const { ownerId, applicationId } = await makeReadyApplication();
    const review = await createOrRefreshReview({ applicationId, ownerId });

    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }, () => grantApproval({ applicationId, ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode: "simulated" })),
    );
    const fulfilled = attempts.filter((a) => a.status === "fulfilled");
    expect(fulfilled.length).toBe(1);

    const approvals = await prisma.approval.count({ where: { reviewId: review.id } });
    expect(approvals).toBe(1);
  });

  test("concurrent dispatch attempts against the same approved application — exactly one Attempt row, consistent final state", async () => {
    const { ownerId, applicationId, approvalId } = await makeApprovedApplication("simulated");
    const attempts = await Promise.allSettled(Array.from({ length: 10 }, () => dispatchAttempt({ applicationId, ownerId, approvalId })));
    const fulfilled = attempts.filter((a) => a.status === "fulfilled");
    expect(fulfilled.length).toBe(1);

    const rows = await prisma.attempt.findMany({ where: { applicationId } });
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe("confirmed");
    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    expect(checkpoint.state).toBe("SUBMITTED");
  });
});
