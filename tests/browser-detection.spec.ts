import { expect, test } from "@playwright/test";
import { detectPlatformFromUrl } from "../lib/browser/detection";
import { classifyField } from "../lib/browser/mapping/classify";
import { classifyAction } from "../lib/browser/policies/actionPolicy";
import { takeSnapshot } from "../lib/agent/snapshot";
import type { SnapElement } from "../lib/agent/snapshot";

test.describe("ATS platform detection (Phase 5 item 3)", () => {
  test("recognizes greenhouse/lever/ashby by URL, same as the existing import-time check", () => {
    expect(detectPlatformFromUrl("https://job-boards.greenhouse.io/acme/jobs/123")).toBe("greenhouse");
    expect(detectPlatformFromUrl("https://jobs.lever.co/acme/abc-123")).toBe("lever");
    expect(detectPlatformFromUrl("https://jobs.ashbyhq.com/acme/abc-123")).toBe("ashby");
  });

  test("recognizes the two platforms the existing check doesn't cover", () => {
    expect(detectPlatformFromUrl("https://acme.wd1.myworkdayjobs.com/External/job/1")).toBe("workday");
    expect(detectPlatformFromUrl("https://careers.smartrecruiters.com/Acme/123")).toBe("smartrecruiters");
  });

  test("falls back to generic for an unrecognized career portal, not unsupported", () => {
    expect(detectPlatformFromUrl("https://careers.acme-synthetic.example/job/123")).toBe("generic");
  });

  test("an unparseable URL is unsupported, not a crash", () => {
    expect(detectPlatformFromUrl("not a url")).toBe("unsupported");
  });
});

test.describe("field classification (Phase 5 item 5)", () => {
  const el = (over: Partial<SnapElement>): SnapElement => ({ id: "f1", kind: "input", label: "", ...over });

  test("classifies common fields by label wording", () => {
    expect(classifyField(el({ label: "First name" })).category).toBe("first_name");
    expect(classifyField(el({ label: "Email address", type: "email" })).category).toBe("email");
    expect(classifyField(el({ label: "LinkedIn URL" })).category).toBe("linkedin_url");
    expect(classifyField(el({ label: "Expected salary" })).category).toBe("expected_compensation");
    expect(classifyField(el({ label: "Current salary" })).category).toBe("current_compensation");
  });

  test("never guesses a sensitive category without an explicit keyword match", () => {
    expect(classifyField(el({ label: "Describe your ideal team" })).category).not.toBe("demographic_info");
    expect(classifyField(el({ group: "Gender identity (voluntary)", label: "Male" })).category).toBe("demographic_info");
  });

  test("type attribute is a fallback signal when wording is ambiguous", () => {
    expect(classifyField(el({ label: "Contact", type: "email" })).category).toBe("email");
    expect(classifyField(el({ label: "Contact", type: "tel" })).category).toBe("phone");
  });

  test("file inputs are resume vs cover letter by wording, never 'unknown'", () => {
    expect(classifyField(el({ kind: "file", label: "Resume/CV" })).category).toBe("resume_upload");
    expect(classifyField(el({ kind: "file", label: "Cover letter (optional)" })).category).toBe("cover_letter");
  });
});

test.describe("browser action policy (Phase 5 item 9)", () => {
  test("a final submit click requires approval regardless of wording alone", async ({ page }) => {
    await page.setContent(`<!doctype html><html><body><form><button>Go</button></form></body></html>`);
    const snap = await takeSnapshot(page);
    const go = snap.elements.find((e) => e.label === "Go")!;
    const decision = classifyAction({ type: "click", snap, elementId: go.id });
    expect(decision.category).toBe("FINAL_SUBMISSION");
    expect(decision.requiresApproval).toBe(true);
  });

  test("a demographic or consent field mutation is CONSENT, never a silent FIELD_MUTATION", () => {
    const field = { id: "f1", element: { id: "f1", kind: "select" as const, label: "Gender" }, category: "demographic_info" as const, confidence: 0.9, source: "label_match" as const, required: false, reviewRequired: true, validation: {} };
    expect(classifyAction({ type: "fill", field }).category).toBe("CONSENT");
  });

  test("cross-origin navigation pauses for a human decision", () => {
    const decision = classifyAction({ type: "navigate", targetUrl: "https://unexpected.example.com", currentUrl: "https://boards.greenhouse.io/acme" });
    expect(decision.category).toBe("UNKNOWN");
    expect(decision.requiresApproval).toBe(true);
  });

  test("same-origin navigation is a normal NAVIGATION, not a pause", () => {
    const decision = classifyAction({ type: "navigate", targetUrl: "https://boards.greenhouse.io/acme/step2", currentUrl: "https://boards.greenhouse.io/acme" });
    expect(decision.category).toBe("NAVIGATION");
    expect(decision.requiresApproval).toBe(false);
  });
});
