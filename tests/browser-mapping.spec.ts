import { expect, test } from "@playwright/test";
import { getCurrentOwnerId } from "../lib/owner";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { emptyPreferences, saveProfile } from "../lib/store";
import type { ClassifiedField } from "../lib/browser/types";
import { mapField } from "../lib/browser/mapping/answers";
import type { Job, Profile, ResumeData } from "../lib/types";

const resume: ResumeData = {
  name: "Priya Sharma",
  headline: "Backend Engineer",
  contact: { email: "priya@example.com", phone: "+91 90000 00000", location: "Bengaluru, India", linkedin: "linkedin.com/in/priya", github: "github.com/priya", website: "" },
  summary: "Backend engineer with 5 years of experience building distributed systems.",
  skills: [{ category: "Languages", items: ["Go", "TypeScript"] }],
  experience: [{ title: "Backend Engineer", company: "Acme Systems", location: "Bengaluru, India", start: "2021-01", end: "present", bullets: ["Built a payments ledger service."] }],
  projects: [],
  education: [{ school: "IIT Bombay", degree: "B.Tech", field: "Computer Science", start: "2013", end: "2017", details: [] }],
  certifications: [],
  achievements: [],
};

const job: Job = {
  id: "job-mapping-1",
  source: "web",
  title: "Senior Backend Engineer",
  company: "Target Co",
  location: "Remote",
  url: "https://example.com/jobs/2",
  applyUrl: "https://example.com/jobs/2/apply",
  description: "We are hiring a senior backend engineer.",
  fetchedAt: new Date().toISOString(),
};

function field(over: Partial<ClassifiedField>): ClassifiedField {
  return {
    id: "f1",
    element: { id: "f1", kind: "input", label: over.element?.label ?? "" },
    category: "unknown",
    confidence: 0.9,
    source: "label_match",
    required: false,
    reviewRequired: false,
    validation: {},
    ...over,
  };
}

test.describe("intelligent answer mapping (Phase 5 item 6)", () => {
  test("resolves contact/profile-fact fields directly from the resume, never calling a model", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "Priya Sharma backend engineer", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences, workAuthorization: "Authorized to work in India" }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const email = await mapField({ field: field({ category: "email", element: { id: "f1", kind: "input", label: "Email" } }), job, profile, profileVersionId: version.id, ownerId });
    expect(email.answer).toBe("priya@example.com");
    expect(email.source).toBe("profile_fact");
    expect(email.confidence).toBe(1);

    const auth = await mapField({ field: field({ category: "work_authorization", required: true, reviewRequired: true, element: { id: "f1", kind: "radio", label: "Yes", group: "Work authorization" } }), job, profile, profileVersionId: version.id, ownerId });
    expect(auth.answer).toBe("Authorized to work in India");
    expect(auth.reviewRequired).toBe(true); // sensitive field — always surfaced for human review even when resolved
  });

  test("a field with no candidate-backed value and no fixed source returns missing_information, never a guess", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences, expectedCompensation: "" }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await mapField({ field: field({ category: "expected_compensation", required: true, element: { id: "f1", kind: "input", label: "Expected compensation" } }), job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("missing_information");
    expect(result.answer).toBe("");
  });

  test("consent is never auto-selected, even when a value is proposed for human review", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await mapField({ field: field({ category: "consent", required: true, reviewRequired: true, element: { id: "f1", kind: "checkbox", label: "I agree to the privacy policy" } }), job, profile, profileVersionId: version.id, ownerId });
    expect(result.source).toBe("missing_information");
  });

  test("a demographic field proposes the candidate's stated decline but always requires review", async () => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = { resume, resumeText: "", originalResumeId: "o", baseResumeId: null, preferences: { ...emptyPreferences, demographics: "" }, answers: [], updatedAt: new Date().toISOString() };
    await saveProfile(profile);
    const version = await ensureCurrentProfileVersion(ownerId);

    const result = await mapField({ field: field({ category: "demographic_info", element: { id: "f1", kind: "select", label: "Gender" } }), job, profile, profileVersionId: version.id, ownerId });
    expect(result.answer).toBe("Decline to self-identify");
    expect(result.reviewRequired).toBe(true);
  });
});
