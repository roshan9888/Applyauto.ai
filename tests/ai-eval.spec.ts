import { expect, test } from "@playwright/test";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import type { Profile, ResumeData } from "../lib/types";
import { runEvaluationSuite } from "../lib/ai/eval/run";

const baseResume: ResumeData = {
  name: "Eval Candidate",
  headline: "Backend Engineer",
  contact: { email: "eval@example-fixture.test", phone: "", location: "Austin, TX", linkedin: "", github: "", website: "" },
  summary: "Backend engineer.",
  skills: [{ category: "Core", items: ["Node.js", "PostgreSQL"] }],
  experience: [{ title: "Backend Engineer", company: "ServiceCo", location: "Austin, TX", start: "2021-01", end: "present", bullets: ["Operated a Node.js API serving internal tools."] }],
  projects: [],
  education: [{ school: "Fixture State University", degree: "B.S.", field: "Computer Science", start: "2017", end: "2021", details: [] }],
  certifications: [],
  achievements: [],
};

test.describe("AI evaluation framework (Phase 4 item 12, mock provider only)", () => {
  test("runs the full suite and meets its deterministic thresholds", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume: baseResume, resumeText: "Eval Candidate Backend Engineer at ServiceCo.", originalResumeId: "orig", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const report = await runEvaluationSuite({ ownerId, profileVersionId: version.id });

    expect(report.provider).toBe("mock");
    expect(report.disclaimer).toContain("never calls a real model");
    expect(report.fixtureCounts.jobDescriptions).toBeGreaterThanOrEqual(20);
    expect(report.fixtureCounts.candidateProfiles).toBeGreaterThanOrEqual(10);
    expect(report.fixtureCounts.screeningQuestions).toBeGreaterThanOrEqual(50);

    expect(report.skillMatching.precision).toBe(1);
    expect(report.skillMatching.recall).toBe(1);

    if (report.questionClassification.accuracy < 1) {
      console.log("misclassified screening questions:", report.questionClassification.misclassified);
    }
    expect(report.questionClassification.accuracy).toBe(1);

    expect(report.matching.reproducible).toBe(true);
    expect(report.matching.neverPenalizedForUnstatedInfo).toBe(true);
    expect(report.matching.sampleSize).toBe(report.fixtureCounts.jobDescriptions);

    expect(report.validation.detectionRate).toBe(1);

    expect(report.structuredOutput.validityRate).toBe(1);
    expect(report.structuredOutput.failures).toEqual([]);

    expect(report.cache.secondCallWasCacheHit).toBe(true);
  });
});
