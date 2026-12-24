import { expect, test } from "@playwright/test";
import { getCurrentOwnerId } from "../lib/owner";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { emptyPreferences, saveProfile } from "../lib/store";
import { inspectForm } from "../lib/browser/inspection/formSnapshot";
import { mapFields } from "../lib/browser/mapping/answers";
import { fillPlanAgainstFixture } from "../lib/browser/eval/fixtureFill";
import { generateFillableFixtures } from "../lib/browser/eval/fixtures";
import type { Job, Profile, ResumeData } from "../lib/types";

const resume: ResumeData = {
  name: "Arjun Mehta",
  headline: "Software Engineer",
  contact: { email: "arjun@example.com", phone: "+91 98765 43210", location: "Bengaluru, India", linkedin: "linkedin.com/in/arjun", github: "github.com/arjun", website: "arjunmehta.dev" },
  summary: "Software engineer.",
  skills: [{ category: "Languages", items: ["TypeScript"] }],
  experience: [{ title: "Software Engineer", company: "Acme", location: "Bengaluru, India", start: "2020-01", end: "present", bullets: ["Shipped things."] }],
  projects: [],
  education: [{ school: "BITS Pilani", degree: "B.E.", field: "Computer Science", start: "2012", end: "2016", details: [] }],
  certifications: [],
  achievements: [],
};

const job: Job = {
  id: "job-fixture-fill-1",
  source: "greenhouse",
  title: "Senior Software Engineer",
  company: "Acme Corp",
  location: "Remote",
  url: "https://boards.greenhouse.io/acme-synthetic",
  applyUrl: "https://boards.greenhouse.io/acme-synthetic",
  description: "We are hiring.",
  fetchedAt: new Date().toISOString(),
};

test.describe("fixture-mode form filling engine (Phase 5 item 8)", () => {
  test("inspects, maps and fills a synthetic Greenhouse fixture, and every filled value verifiably sticks", async ({ page }) => {
    const ownerId = await getCurrentOwnerId();
    const profile: Profile = {
      resume,
      resumeText: "Arjun Mehta software engineer",
      originalResumeId: "o",
      baseResumeId: null,
      preferences: { ...emptyPreferences, workAuthorization: "Authorized to work in India", demographics: "Decline to self-identify" },
      answers: [],
      updatedAt: new Date().toISOString(),
    };
    await saveProfile(profile);
    const profileVersion = await ensureCurrentProfileVersion(ownerId);

    const fixture = generateFillableFixtures("greenhouse").find((f) => f.scenario === "simple")!;
    await page.setContent(fixture.html);

    const snapshot = await inspectForm(page, job.applyUrl);
    expect(snapshot.meta.platform).toBe("greenhouse");

    const answers = await mapFields({ fields: snapshot.fields, job, profile, profileVersionId: profileVersion.id, ownerId });
    const result = await fillPlanAgainstFixture(page, answers);

    expect(result.failed).toEqual([]);
    expect(result.skipped.some((s) => s.reason.includes("consent"))).toBe(true); // consent never auto-filled

    await expect(page.locator("#fn")).toHaveValue("Arjun");
    await expect(page.locator("#ln")).toHaveValue("Mehta");
    await expect(page.locator("#email")).toHaveValue("arjun@example.com");
    await expect(page.locator("#consent")).not.toBeChecked();
  });
});
