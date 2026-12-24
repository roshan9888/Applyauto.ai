import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { emptyPreferences, saveProfile } from "../lib/store";
import { createApplicationPlan, getCurrentApplicationPlan, listApplicationPlanVersions } from "../lib/browser/plan";
import type { FormSnapshot, ProposedAnswer } from "../lib/browser/types";

async function makeApplication(ownerId: string) {
  const jobId = `web-${randomUUID().slice(0, 12)}`;
  await prisma.job.create({
    data: { id: jobId, ownerId, source: "web", provider: "web", externalId: jobId, canonicalUrl: `https://example.com/jobs/${jobId}`, applyUrl: `https://example.com/jobs/${jobId}/apply`, title: "Test Role", company: "Test Co", location: "Remote", fetchedAt: new Date() },
  });
  const importRow = await prisma.importRow.create({
    data: { ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: `https://example.com/jobs/${jobId}`, decision: "accepted", jobId },
  });
  const application = await prisma.application.create({ data: { ownerId, jobId, acceptedRowId: importRow.id, state: "IMPORTED" } });
  await prisma.workflowCheckpoint.create({ data: { applicationId: application.id, state: "IMPORTED", version: 0, context: {} } });
  return application.id;
}

function snapshot(fieldCount: number): FormSnapshot {
  return {
    meta: { url: "https://example.com/apply", title: "Apply", platform: "greenhouse", multiStep: false, modalOpen: false, captchaPresent: false, errors: [], digest: `digest-${fieldCount}` },
    fields: Array.from({ length: fieldCount }, (_, i) => ({
      id: `f${i}`,
      element: { id: `f${i}`, kind: "input", label: `Field ${i}` },
      category: "unknown",
      confidence: 0.5,
      source: "label_match",
      required: false,
      reviewRequired: false,
      validation: {},
    })),
  };
}

const answers = (n: number): ProposedAnswer[] =>
  Array.from({ length: n }, (_, i) => ({ fieldId: `f${i}`, question: `Field ${i}`, category: "unknown", answer: "x", source: "profile_fact", evidenceFactIds: [], confidence: 1, validationResult: "verified", reviewRequired: false }));

test.describe("ApplicationPlan versioning (Phase 5 item 7)", () => {
  test("creating a plan twice supersedes the first and bumps the version", async () => {
    const ownerId = await getCurrentOwnerId();
    await saveProfile({ resume: null, resumeText: "", originalResumeId: null, baseResumeId: null, preferences: emptyPreferences, answers: [], updatedAt: new Date().toISOString() });
    const profileVersion = await ensureCurrentProfileVersion(ownerId);
    const applicationId = await makeApplication(ownerId);

    const first = await createApplicationPlan({
      applicationId,
      profileVersionId: profileVersion.id,
      platform: "greenhouse",
      originalUrl: "https://example.com/apply",
      verifiedDestination: "https://example.com/apply",
      snapshot: snapshot(3),
      answers: answers(3),
    });
    expect(first.plan.version).toBe(1);
    expect(first.invalidatedPrevious).toBe(false);

    const second = await createApplicationPlan({
      applicationId,
      profileVersionId: profileVersion.id,
      platform: "greenhouse",
      originalUrl: "https://example.com/apply",
      verifiedDestination: "https://example.com/apply",
      snapshot: snapshot(4),
      answers: answers(4),
    });
    expect(second.plan.version).toBe(2);
    expect(second.invalidatedPrevious).toBe(true);

    const current = await getCurrentApplicationPlan(applicationId);
    expect(current?.id).toBe(second.plan.id);
    expect(current?.supersededAt).toBeNull();

    const versions = await listApplicationPlanVersions(applicationId);
    expect(versions).toHaveLength(2);
    expect(versions.find((v) => v.id === first.plan.id)?.supersededAt).not.toBeNull();
  });
});
