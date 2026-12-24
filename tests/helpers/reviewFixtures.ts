import { randomUUID } from "crypto";
import { prisma } from "../../lib/db";
import { getCurrentOwnerId } from "../../lib/owner";
import { ensureCurrentProfileVersion } from "../../lib/repo/profile";
import { saveProfile, emptyPreferences } from "../../lib/store";
import { createApplicationPlan } from "../../lib/browser/plan";
import { createOrRefreshReview } from "../../lib/review/snapshot";
import { grantApproval } from "../../lib/approval/service";
import type { ExecutionMode } from "@prisma/client";
import type { ClassifiedField, FormSnapshot, ProposedAnswer } from "../../lib/browser/types";
import type { Profile, ResumeData } from "../../lib/types";

const resume: ResumeData = {
  name: "Jordan Candidate",
  headline: "Software Engineer",
  contact: { email: "jordan@example.com", phone: "", location: "Remote", linkedin: "", github: "", website: "" },
  summary: "Engineer.",
  skills: [{ category: "Languages", items: ["TypeScript"] }],
  experience: [{ title: "Engineer", company: "Acme", location: "Remote", start: "2020-01", end: "present", bullets: ["Shipped things."] }],
  projects: [],
  education: [{ school: "State University", degree: "B.S.", field: "CS", start: "2016", end: "2020", details: [] }],
  certifications: [],
  achievements: [],
};

/** Minimal valid FormSnapshot/ProposedAnswer pair for exercising the Review/Approval/Execution engine's plumbing — content realism is covered by tests/browser-*.spec.ts; this just needs to be internally consistent. */
function fakeSnapshotAndAnswers(): { snapshot: FormSnapshot; answers: ProposedAnswer[] } {
  const field: ClassifiedField = {
    id: "f1",
    element: { id: "f1", kind: "checkbox", label: "I agree to the terms" },
    category: "consent",
    confidence: 1,
    source: "label_match",
    required: true,
    reviewRequired: true,
    validation: {},
  };
  const snapshot: FormSnapshot = {
    meta: { url: "https://example.com/apply", title: "Apply", platform: "generic", multiStep: false, modalOpen: false, captchaPresent: false, errors: [], digest: "test-digest" },
    fields: [field],
  };
  const answers: ProposedAnswer[] = [
    {
      fieldId: "f1",
      question: "I agree to the terms",
      category: "consent",
      answer: "true",
      source: "profile_preference",
      evidenceFactIds: [],
      confidence: 1,
      validationResult: "verified",
      reviewRequired: true,
    },
  ];
  return { snapshot, answers };
}

/** Creates a full Job -> Application -> Draft -> Document -> ApplicationPlan chain, checkpointed at READY_FOR_REVIEW, ready for lib/review/approval/execution tests. */
export async function makeReadyApplication() {
  const ownerId = await getCurrentOwnerId();
  const profile: Profile = { resume, resumeText: "Jordan Candidate Engineer Acme TypeScript", originalResumeId: "orig", baseResumeId: null, preferences: { ...emptyPreferences, workAuthorization: "US Citizen" }, answers: [], updatedAt: new Date().toISOString() };
  await saveProfile(profile);
  const profileVersion = await ensureCurrentProfileVersion(ownerId);

  const jobId = `job-${randomUUID().slice(0, 12)}`;
  await prisma.job.create({
    data: {
      id: jobId,
      ownerId,
      source: "web",
      provider: "web",
      externalId: jobId,
      canonicalUrl: `https://example.com/jobs/${jobId}`,
      applyUrl: `https://example.com/jobs/${jobId}/apply`,
      title: "Software Engineer",
      company: "Example Co",
      location: "Remote",
      description: "Software Engineer role at Example Co.",
      fetchedAt: new Date(),
    },
  });
  const importRow = await prisma.importRow.create({
    data: { ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: `https://example.com/jobs/${jobId}`, decision: "accepted", jobId },
  });
  const application = await prisma.application.create({ data: { ownerId, jobId, acceptedRowId: importRow.id, state: "READY_FOR_REVIEW" } });
  await prisma.workflowCheckpoint.create({ data: { applicationId: application.id, state: "READY_FOR_REVIEW", version: 0, context: {} } });

  const draft = await prisma.draft.create({ data: { applicationId: application.id, revision: 1, profileVersionId: profileVersion.id } });
  await prisma.document.create({ data: { draftId: draft.id, kind: "resume", objectRef: `${draft.id}-resume.pdf`, contentDigest: "deadbeef", mimeType: "application/pdf" } });

  const { snapshot, answers } = fakeSnapshotAndAnswers();
  const { plan } = await createApplicationPlan({
    applicationId: application.id,
    profileVersionId: profileVersion.id,
    draftId: draft.id,
    platform: "generic",
    originalUrl: `https://example.com/jobs/${jobId}/apply`,
    verifiedDestination: `https://example.com/jobs/${jobId}/apply`,
    snapshot,
    answers,
  });

  return { ownerId, applicationId: application.id, jobId, planId: plan.id, draftId: draft.id };
}

/** Carries a fresh application all the way to a granted Approval, for tests that only care about dispatch/execution/reconciliation behavior. */
export async function makeApprovedApplication(mode: Exclude<ExecutionMode, "live"> = "simulated") {
  const base = await makeReadyApplication();
  const review = await createOrRefreshReview({ applicationId: base.applicationId, ownerId: base.ownerId });
  const { approval } = await grantApproval({ applicationId: base.applicationId, ownerId: base.ownerId, reviewId: review.id, payloadDigest: review.payloadDigest, mode });
  return { ...base, reviewId: review.id, approvalId: approval.id };
}
