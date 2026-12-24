import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import type { Job, Profile, ResumeData } from "../lib/types";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { classifyQuestion, answerScreeningQuestion, FIELD_BACKED_CATEGORIES } from "../lib/ai/screening";
import { approveAnswer, findSimilarApprovedAnswers, revokeApprovedAnswer, reviseApprovedAnswer, deleteApprovedAnswer, listApprovedAnswers } from "../lib/ai/answerMemory";

const resume: ResumeData = {
  name: "Casey Candidate",
  headline: "Product Manager",
  contact: { email: "casey@example.com", phone: "", location: "Chicago, IL", linkedin: "", github: "", website: "" },
  summary: "Product manager with experience shipping B2B SaaS features.",
  skills: [{ category: "Domain", items: ["Roadmapping", "SQL"] }],
  experience: [{ title: "Product Manager", company: "SaaSCo", location: "Chicago, IL", start: "2020-01", end: "present", bullets: ["Launched a billing redesign that cut churn by 12%."] }],
  projects: [],
  education: [{ school: "Big State University", degree: "B.A.", field: "Economics", start: "2012", end: "2016", details: [] }],
  certifications: [],
  achievements: [],
};

const job: Job = {
  id: "job-screening-1",
  source: "web",
  title: "Senior Product Manager",
  company: "Target Co",
  location: "Remote",
  url: "https://example.com/jobs/1",
  applyUrl: "https://example.com/jobs/1/apply",
  description: "We are hiring a senior product manager.",
  fetchedAt: new Date().toISOString(),
};

test.describe("question classification", () => {
  test("classifies standard screening questions into their expected categories", () => {
    expect(classifyQuestion("Why do you want to join this company?")).toBe("why_company");
    expect(classifyQuestion("Why should we hire you?")).toBe("why_hire_you");
    expect(classifyQuestion("What are your salary expectations?")).toBe("expected_salary");
    expect(classifyQuestion("Are you authorized to work in the US?")).toBe("work_authorization");
    expect(classifyQuestion("What is your gender?")).toBe("demographics");
    expect(classifyQuestion("Describe a project you've worked on.")).toBe("project_explanation");
    expect(classifyQuestion("What is your favorite color?")).toBe("other");
  });

  test("every field-backed category requires explicit candidate-provided information, never a guess", () => {
    expect(FIELD_BACKED_CATEGORIES).toEqual(expect.arrayContaining(["expected_salary", "work_authorization", "sponsorship", "demographics"]));
  });
});

test.describe("ApplicationAnswerAgent", () => {
  test("a field-backed question with no saved preference returns missing_information, never a guess", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "Casey Candidate Product Manager", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences, expectedCompensation: "" }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await answerScreeningQuestion({ question: "What are your salary expectations?", job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("missing_information");
    expect(result.answer).toBe("");
    expect(result.missingField).toBeTruthy();
  });

  test("a field-backed question with a saved preference returns it verbatim, source profile_field", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "x", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences, expectedCompensation: "$150,000" }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await answerScreeningQuestion({ question: "What are your salary expectations?", job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("profile_field");
    expect(result.answer).toBe("$150,000");
    expect(result.confidence).toBe(1);
  });

  test("a narrative question with no approved-memory match falls through to generation (mock provider)", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "Casey Candidate Product Manager billing redesign churn", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await answerScreeningQuestion({ question: "Tell us about yourself.", job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("generated");
    expect(result.answer.length).toBeGreaterThan(0);
  });
});

test.describe("approved-answer memory", () => {
  test("a high-similarity approved answer is reused instead of a fresh generation", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "x", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    await approveAnswer({ ownerId, question: "Tell us about yourself.", answer: "I'm a product manager who ships things customers love.", category: "about_you" });
    const result = await answerScreeningQuestion({ question: "Tell us about yourself.", job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("approved_memory");
    expect(result.answer).toBe("I'm a product manager who ships things customers love.");
  });

  test("a company-specific answer is not returned for a different company, and is flagged needsAdaptationReview even for the same one", async () => {
    const ownerId = await getCurrentOwnerId();
    const uniqueQuestion = `Why do you want to join Acme specifically? ${randomUUID()}`;
    await approveAnswer({ ownerId, question: uniqueQuestion, answer: "Because Acme's mission resonates with me.", category: "why_company", companySpecific: true, companyName: "Acme" });

    const forAcme = await findSimilarApprovedAnswers({ ownerId, question: uniqueQuestion, company: "Acme" });
    const acmeEntry = forAcme.find((a) => a.answer === "Because Acme's mission resonates with me.");
    expect(acmeEntry?.needsAdaptationReview).toBe(true);

    // Other, unrelated non-company-specific answers from other tests may
    // still legitimately appear (findSimilarApprovedAnswers has no minimum
    // similarity floor — the caller in lib/ai/screening.ts applies that) —
    // what must never happen is the Acme-specific answer leaking into an
    // unrelated company's results.
    const forOtherCo = await findSimilarApprovedAnswers({ ownerId, question: uniqueQuestion, company: "OtherCo" });
    expect(forOtherCo.some((a) => a.answer === "Because Acme's mission resonates with me.")).toBe(false);
  });

  test("edit, revoke and delete all work, and a revoked answer is never returned again", async () => {
    const ownerId = await getCurrentOwnerId();
    const created = await approveAnswer({ ownerId, question: "What's your biggest strength?", answer: "Execution speed.", category: "achievements" });

    const revised = await reviseApprovedAnswer(ownerId, created.id, { answer: "Execution speed and clear communication." });
    expect(revised.answer).toBe("Execution speed and clear communication.");

    await revokeApprovedAnswer(ownerId, created.id);
    const afterRevoke = await findSimilarApprovedAnswers({ ownerId, question: "What's your biggest strength?" });
    expect(afterRevoke.find((a) => a.id === created.id)).toBeUndefined();

    const { deleted } = await deleteApprovedAnswer(ownerId, created.id);
    expect(deleted).toBe(true);
    const list = await listApprovedAnswers(ownerId);
    expect(list.find((a) => a.id === created.id)).toBeUndefined();
  });
});
