import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import type { Job, Profile, ResumeData } from "../lib/types";
import { canonicalize, matchSkills, skillsEqual } from "../lib/ai/skills";
import { analyzeJob, type JobAnalysisResult } from "../lib/ai/jobAnalysis";
import { analyzeJobMatch, computeMatch } from "../lib/ai/matching";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { retrieveEvidenceForRequirements } from "../lib/ai/retrieval";

const EMPTY_ANALYSIS: JobAnalysisResult = {
  company: "Example Co",
  jobTitle: "Senior Backend Engineer",
  seniority: "senior",
  employmentType: "full-time",
  location: "Austin, TX",
  workMode: "unspecified",
  requiredSkills: [],
  preferredSkills: [],
  minimumExperienceYears: 0,
  educationRequirements: [],
  responsibilities: [],
  salaryMin: 0,
  salaryMax: 0,
  salaryCurrency: "",
  workAuthorizationRequirements: [],
  mandatoryQualifications: [],
  technicalKeywords: [],
};

const resume: ResumeData = {
  name: "Jordan Candidate",
  headline: "Senior Backend Engineer",
  contact: { email: "jordan@example.com", phone: "", location: "Austin, TX", linkedin: "", github: "", website: "" },
  summary: "Backend engineer with 6 years building distributed systems in Python and Go.",
  skills: [{ category: "Languages", items: ["Python", "Go", "SQL"] }, { category: "Infra", items: ["AWS", "Kubernetes"] }],
  experience: [
    { title: "Senior Backend Engineer", company: "Acme Corp", location: "Austin, TX", start: "2020-01", end: "present", bullets: ["Built a payments service handling 2M transactions/day."] },
    { title: "Backend Engineer", company: "Widgets Inc", location: "Remote", start: "2017-06", end: "2019-12", bullets: ["Migrated a monolith to microservices."] },
  ],
  projects: [{ name: "Order Router", tech: ["Go", "Kubernetes"], link: "", bullets: ["Reduced p99 latency by routing orders through a custom load balancer."] }],
  education: [{ school: "State University", degree: "B.S.", field: "Computer Science", start: "2013", end: "2017", details: [] }],
  certifications: [],
  achievements: [],
};

async function makeApplicationWithJob(description: string, overrides: Partial<Job> = {}) {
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
      title: overrides.title ?? "Senior Backend Engineer",
      company: overrides.company ?? "Example Co",
      location: overrides.location ?? "Austin, TX",
      description,
      fetchedAt: new Date(),
    },
  });
  const importRow = await prisma.importRow.create({
    data: { ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: `https://example.com/jobs/${jobId}`, decision: "accepted", jobId },
  });
  const application = await prisma.application.create({ data: { ownerId, jobId, acceptedRowId: importRow.id, state: "IMPORTED" } });
  await prisma.workflowCheckpoint.create({ data: { applicationId: application.id, state: "IMPORTED", version: 0, context: {} } });

  const job: Job = {
    id: jobId,
    source: "web",
    title: overrides.title ?? "Senior Backend Engineer",
    company: overrides.company ?? "Example Co",
    location: overrides.location ?? "Austin, TX",
    url: `https://example.com/jobs/${jobId}`,
    applyUrl: `https://example.com/jobs/${jobId}/apply`,
    description,
    fetchedAt: new Date().toISOString(),
  };
  return { ownerId, applicationId: application.id, job };
}

async function makeProfile(): Promise<Profile> {
  const ownerId = await getCurrentOwnerId();
  const profile: Profile = {
    resume,
    resumeText: `${resume.summary}\n${resume.experience.map((e) => `${e.title} ${e.company}`).join("\n")}\nPython Go SQL AWS Kubernetes`,
    originalResumeId: "orig-1",
    baseResumeId: null,
    preferences: { ...emptyPreferences, yearsOfExperience: "6", workAuthorization: "US Citizen", willingToRelocate: "no" },
    answers: [],
    updatedAt: new Date().toISOString(),
  };
  await saveProfile(profile);
  void ownerId;
  return profile;
}

test.describe("skill normalization", () => {
  test("aliases canonicalize to the same skill", () => {
    expect(canonicalize("JS")).toBe(canonicalize("JavaScript"));
    expect(skillsEqual("k8s", "Kubernetes")).toBe(true);
    expect(skillsEqual("Python", "Go")).toBe(false);
  });

  test("matchSkills separates matched, missing and transferable", () => {
    const { matched, missing, unmatchedCandidateSkills } = matchSkills(["Python", "Rust"], ["python", "SQL"]);
    expect(matched.map((m) => m.requirement)).toEqual(["Python"]);
    expect(missing).toEqual(["Rust"]);
    expect(unmatchedCandidateSkills).toEqual(["SQL"]);
  });
});

test.describe("JobAnalysisAgent caching", () => {
  test("re-analyzing the same unchanged description is a cache hit — no new JobAnalysis row, one logged cache-hit usage event", async () => {
    const description = "Senior Backend Engineer. Required: Python, SQL. 5+ years experience. Remote.";
    const { ownerId, applicationId, job } = await makeApplicationWithJob(description);

    const first = await analyzeJob(job, { ownerId, applicationId });
    const countAfterFirst = await prisma.jobAnalysis.count({ where: { jobId: job.id } });
    expect(countAfterFirst).toBe(1);

    const second = await analyzeJob(job, { ownerId, applicationId });
    expect(second).toEqual(first);
    const countAfterSecond = await prisma.jobAnalysis.count({ where: { jobId: job.id } });
    expect(countAfterSecond).toBe(1); // still one row — cache hit, not a second write

    const cacheHitEvent = await prisma.aiUsageEvent.findFirst({ where: { ownerId, applicationId, taskType: "job_analysis", cacheHit: true } });
    expect(cacheHitEvent).toBeTruthy();
  });

  test("a changed description re-analyzes instead of reusing the stale cache", async () => {
    const { ownerId, applicationId, job } = await makeApplicationWithJob("Required: Python.");
    const first = await analyzeJob(job, { ownerId, applicationId });
    const changedJob = { ...job, description: "Required: Rust. Completely different posting, long enough to change the digest." };
    const second = await analyzeJob(changedJob, { ownerId, applicationId });
    // The mock provider's output is a function of the input text (see
    // lib/ai/providers/mock.ts) — not identical to the first call means the
    // cache genuinely re-ran instead of silently reusing the old row. Mock
    // output is for plumbing checks only; it is never asserted to contain
    // "Rust" literally (CLAUDE.md: never present mock quality as real LLM behavior).
    expect(second).not.toEqual(first);
    const row = await prisma.jobAnalysis.findUniqueOrThrow({ where: { jobId: job.id } });
    expect(row.result).toEqual(second);
  });
});

test.describe("deterministic matching engine (pure — a hand-built JobAnalysisResult, never the mock LLM, so content assertions are meaningful)", () => {
  test("required-skill overlap and eligibility are computed deterministically from analysis + evidence, never an LLM-assigned score", async () => {
    const profile = await makeProfile();
    const profileVersion = await ensureCurrentProfileVersion(await getCurrentOwnerId());
    const analysis: JobAnalysisResult = {
      ...EMPTY_ANALYSIS,
      requiredSkills: [
        { text: "Python", mandatory: true, sourceExcerpt: "Required skills: Python, SQL, Rust." },
        { text: "SQL", mandatory: true, sourceExcerpt: "Required skills: Python, SQL, Rust." },
        { text: "Rust", mandatory: true, sourceExcerpt: "Required skills: Python, SQL, Rust." },
      ],
      minimumExperienceYears: 5,
      mandatoryQualifications: [{ text: "Must be authorized to work in the listed location", mandatory: true, sourceExcerpt: "" }],
    };
    const evidenceByRequirement = await retrieveEvidenceForRequirements({
      ownerId: await getCurrentOwnerId(),
      profileVersionId: profileVersion.id,
      requirements: analysis.requiredSkills.map((r) => r.text),
    });

    const result = await computeMatch({ analysis, profile, evidenceByRequirement });

    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    // Python and SQL are in the resume; Rust is not — matched/missing must reflect that exactly, not a model's opinion.
    expect(result.matchedRequirements).toEqual(expect.arrayContaining(["Python", "SQL"]));
    expect(result.missingRequirements).toEqual(expect.arrayContaining(["Rust"]));
    expect(result.experienceGaps).toEqual([]); // candidate has 6 years, posting wants 5+
  });

  test("missing job-description information never counts as a confirmed mismatch", async () => {
    const profile = await makeProfile();
    const result = await computeMatch({ analysis: EMPTY_ANALYSIS, profile, evidenceByRequirement: new Map() });
    const requiredSkillsComponent = result.components.find((c) => c.key === "requiredSkills")!;
    const educationComponent = result.components.find((c) => c.key === "education")!;
    expect(requiredSkillsComponent.score).toBe(1);
    expect(educationComponent.score).toBe(1);
    expect(result.confidence).toBe("low"); // nothing was stated, so the model should say so, not pretend certainty
  });

  test("end-to-end analyzeJobMatch (mock provider) persists a MatchResult row scoped to the right application and owner", async () => {
    const description = "Senior Backend Engineer at Example Co. We are hiring for our platform team.";
    const { ownerId, applicationId, job } = await makeApplicationWithJob(description);
    await makeProfile();
    const { getProfile } = await import("../lib/store");
    const result = await analyzeJobMatch(job, await getProfile(), { ownerId, applicationId });

    const persisted = await prisma.matchResult.findUniqueOrThrow({ where: { applicationId } });
    expect(persisted.score).toBe(result.score);
    expect(persisted.profileVersionId).toBe(result.profileVersionId);
  });
});
