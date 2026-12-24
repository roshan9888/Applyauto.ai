import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import type { Profile, ResumeData } from "../lib/types";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { validateDraft } from "../lib/ai/validate";

const baseResume: ResumeData = {
  name: "Morgan Candidate",
  headline: "Data Engineer",
  contact: { email: "morgan@example.com", phone: "", location: "Denver, CO", linkedin: "", github: "", website: "" },
  summary: "Data engineer building pipelines in Python and Spark.",
  skills: [{ category: "Languages", items: ["Python", "SQL"] }],
  experience: [{ title: "Data Engineer", company: "DataCo", location: "Denver, CO", start: "2021-03", end: "present", bullets: ["Reduced pipeline runtime by 40% using Spark."] }],
  projects: [],
  education: [{ school: "Mountain State University", degree: "B.S.", field: "Data Science", start: "2017", end: "2021", details: [] }],
  certifications: [],
  achievements: [],
};
const resumeText = "Morgan Candidate Data Engineer at DataCo 2021-03 to present. Reduced pipeline runtime by 40% using Spark. Python SQL. Mountain State University B.S. Data Science 2017 2021.";

async function makeProfileAndVersion() {
  const ownerId = await getCurrentOwnerId();
  const profile: Profile = { resume: baseResume, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() };
  await saveProfile(profile);
  const version = await ensureCurrentProfileVersion(ownerId);
  return { ownerId, profile, version };
}

test.describe("factual validation layer", () => {
  test("a tailored resume that only reorders/rephrases the original is VERIFIED", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const report = await validateDraft({
      ownerId,
      profileVersionId: version.id,
      tailoredResume: baseResume,
      baseResume,
      resumeText,
      coverLetter: "I'm excited to apply for this role given my background in data engineering.",
      answers: [],
    });
    expect(report.status).toBe("VERIFIED");
  });

  test("an invented skill not present in the original resume text is UNSUPPORTED", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const tailored: ResumeData = { ...baseResume, skills: [{ category: "Languages", items: ["Python", "Kubernetes"] }] };
    const report = await validateDraft({ ownerId, profileVersionId: version.id, tailoredResume: tailored, baseResume, resumeText, coverLetter: "", answers: [] });
    expect(report.status).toBe("UNSUPPORTED");
    expect(report.checks.some((c) => c.claim.includes("Kubernetes"))).toBe(true);
  });

  test("a changed employment title or date is CONTRADICTORY", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const tailored: ResumeData = { ...baseResume, experience: [{ ...baseResume.experience[0], title: "Senior Staff Data Engineer" }] };
    const report = await validateDraft({ ownerId, profileVersionId: version.id, tailoredResume: tailored, baseResume, resumeText, coverLetter: "", answers: [] });
    expect(report.status).toBe("CONTRADICTORY");
  });

  test("a fabricated numeric metric with no anchor in the original resume is UNSUPPORTED", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const report = await validateDraft({
      ownerId,
      profileVersionId: version.id,
      tailoredResume: baseResume,
      baseResume,
      resumeText,
      coverLetter: "I improved throughput by 97% in my last role.",
      answers: [],
    });
    expect(report.status).toBe("UNSUPPORTED");
    expect(report.checks.some((c) => c.claim.includes("97%"))).toBe(true);
  });

  test("an answer citing a fact ID that does not exist is UNSUPPORTED", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const report = await validateDraft({
      ownerId,
      profileVersionId: version.id,
      tailoredResume: baseResume,
      baseResume,
      resumeText,
      coverLetter: "",
      answers: [{ question: "Tell us about yourself.", answer: "I am a data engineer.", factId: "does-not-exist" }],
    });
    expect(report.status).toBe("UNSUPPORTED");
  });

  test("an answer grounded in a real, matching fact is VERIFIED for that claim", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    const fact = await prisma.fact.findFirstOrThrow({ where: { profileVersionId: version.id, category: "employment" } });
    const report = await validateDraft({
      ownerId,
      profileVersionId: version.id,
      tailoredResume: baseResume,
      baseResume,
      resumeText,
      coverLetter: "",
      answers: [{ question: "Describe your recent experience.", answer: fact.claim, factId: fact.id }],
    });
    const claimCheck = report.checks.find((c) => c.factId === fact.id);
    expect(claimCheck?.status).toBe("VERIFIED");
  });

  test("validating against a profile version that is no longer current is NEEDS_REVIEW, not silently ignored", async () => {
    const { ownerId, version } = await makeProfileAndVersion();
    // Edit the live profile so a newer snapshot would differ from `version`.
    await saveProfile({ resume: { ...baseResume, summary: "Updated summary." }, resumeText, originalResumeId: "orig", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() });
    await ensureCurrentProfileVersion(ownerId); // creates a newer version than `version`

    const report = await validateDraft({ ownerId, profileVersionId: version.id, tailoredResume: baseResume, baseResume, resumeText, coverLetter: "", answers: [] });
    expect(report.status).toBe("NEEDS_REVIEW");
    expect(report.checks.some((c) => c.reason.includes("changed after this draft"))).toBe(true);
  });
});
