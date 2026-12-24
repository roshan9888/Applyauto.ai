import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import type { Profile, ResumeData } from "../lib/types";
import { runAiPipeline } from "../lib/ai/orchestrator";

const resume: ResumeData = {
  name: "Riley Candidate",
  headline: "Backend Engineer",
  contact: { email: "riley@example.com", phone: "", location: "Remote", linkedin: "", github: "", website: "" },
  summary: "Backend engineer who builds reliable APIs.",
  skills: [{ category: "Languages", items: ["Python", "SQL"] }],
  experience: [{ title: "Backend Engineer", company: "ServiceCo", location: "Remote", start: "2019-01", end: "present", bullets: ["Operated a Python API serving internal tools."] }],
  projects: [],
  education: [{ school: "State University", degree: "B.S.", field: "Computer Science", start: "2015", end: "2019", details: [] }],
  certifications: [],
  achievements: [],
};
const resumeText = "Riley Candidate Backend Engineer at ServiceCo Python API internal tools SQL State University B.S. Computer Science";

async function makeApplicationWithJob(description: string) {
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
      title: "Backend Engineer",
      company: "Example Co",
      location: "Remote",
      description,
      fetchedAt: new Date(),
    },
  });
  const importRow = await prisma.importRow.create({
    data: { ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: `https://example.com/jobs/${jobId}`, decision: "accepted", jobId },
  });
  const application = await prisma.application.create({ data: { ownerId, jobId, acceptedRowId: importRow.id, state: "IMPORTED" } });
  await prisma.workflowCheckpoint.create({ data: { applicationId: application.id, state: "IMPORTED", version: 0, context: {} } });
  return { ownerId, applicationId: application.id, jobId };
}

const COMPLETE_PREFERENCES = {
  ...emptyPreferences,
  workAuthorization: "US Citizen",
  requiresSponsorship: "No",
  noticePeriod: "2 weeks",
  expectedCompensation: "$140,000",
  willingToRelocate: "No",
  yearsOfExperience: "5",
};

test.describe("AI pipeline orchestration (end-to-end, mock provider)", () => {
  test("a complete profile reaches READY_FOR_REVIEW with persisted match, draft, documents and answers", async () => {
    const profile: Profile = { resume, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: COMPLETE_PREFERENCES, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const { ownerId, applicationId } = await makeApplicationWithJob("Backend Engineer role at Example Co. We value reliability and craftsmanship.");

    const result = await runAiPipeline({ applicationId, ownerId });

    expect(result.finalState).toBe("READY_FOR_REVIEW");
    expect(result.missingInformation).toEqual([]);

    const matchResult = await prisma.matchResult.findUniqueOrThrow({ where: { applicationId } });
    expect(matchResult.score).toBe(result.match.score);

    const draft = await prisma.draft.findUniqueOrThrow({ where: { id: result.draftId }, include: { documents: true, answers: true } });
    expect(draft.documents.some((d) => d.kind === "resume")).toBe(true);
    expect(draft.answers.length).toBeGreaterThan(0);
    expect(draft.validationStatus).toBeTruthy();

    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    expect(checkpoint.state).toBe("READY_FOR_REVIEW");

    const usageEvents = await prisma.aiUsageEvent.findMany({ where: { ownerId, applicationId } });
    const taskTypes = new Set(usageEvents.map((e) => e.taskType));
    expect(taskTypes.has("job_analysis")).toBe(true);
    expect(taskTypes.has("resume_tailoring")).toBe(true);
    expect(taskTypes.has("screening_answer")).toBe(true);
  });

  test("an incomplete profile (missing required preference fields) lands in NEEDS_INPUT, never READY_FOR_REVIEW", async () => {
    const incompletePreferences = { ...emptyPreferences }; // everything blank
    const profile: Profile = { resume, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: incompletePreferences, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const { ownerId, applicationId } = await makeApplicationWithJob("Backend Engineer role at Example Co.");

    const result = await runAiPipeline({ applicationId, ownerId });

    expect(result.finalState).toBe("NEEDS_INPUT");
    expect(result.missingInformation.length).toBeGreaterThan(0);
  });

  test("re-running the pipeline from READY_FOR_REVIEW is allowed (re-analysis) and produces a new Draft revision", async () => {
    const profile: Profile = { resume, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: COMPLETE_PREFERENCES, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const { ownerId, applicationId } = await makeApplicationWithJob("Backend Engineer role at Example Co.");

    const first = await runAiPipeline({ applicationId, ownerId });
    const second = await runAiPipeline({ applicationId, ownerId });

    expect(second.finalState).toBe("READY_FOR_REVIEW");
    const firstDraft = await prisma.draft.findUniqueOrThrow({ where: { id: first.draftId } });
    const secondDraft = await prisma.draft.findUniqueOrThrow({ where: { id: second.draftId } });
    expect(secondDraft.revision).toBeGreaterThan(firstDraft.revision);
  });

  test("the pipeline refuses to run for an application that belongs to a different owner", async () => {
    const profile: Profile = { resume, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: COMPLETE_PREFERENCES, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const { applicationId } = await makeApplicationWithJob("Backend Engineer role.");
    const intruder = await prisma.user.create({ data: { authSubject: `intruder-${randomUUID()}` } });
    await expect(runAiPipeline({ applicationId, ownerId: intruder.id })).rejects.toThrow();
  });
});
