import { expect, test } from "@playwright/test";
import { detectPlatformFromUrl } from "../lib/browser/detection";
import { classifyElements, classifyField } from "../lib/browser/mapping/classify";
import { classifyAction } from "../lib/browser/policies/actionPolicy";
import { getCurrentOwnerId } from "../lib/owner";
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

  // Phase 5.5 regression tests — docs/PHASE_5_5_REPORT.md's error taxonomy.
  // Each of these reproduces a real failure found while hardening Phase 5's
  // 93.0% classification accuracy (see tests/browser-eval.spec.ts for the
  // resulting corpus-wide numbers).
  test("a consent checkbox's own label wins even when `group` is an unrelated preceding field (lib/agent/snapshot.ts's groupOf() heuristic bug)", () => {
    // Reproduces the exact shape observed: a standalone consent checkbox with
    // no real fieldset around it can be assigned an unrelated earlier
    // field's label as `group` when the page also has a real checkbox group
    // elsewhere. The fix is to always try the element's own label first.
    const consent = el({ kind: "checkbox", label: "I agree to the processing of my data per the privacy policy *", group: "First name *" });
    expect(classifyField(consent).category).toBe("consent");
  });

  test("a free-text question mentioning 'experience' is a question, not total_experience/relevant_experience", () => {
    const question = el({ kind: "textarea", label: "Describe your relevant technical experience for this role." });
    const result = classifyField(question);
    expect(result.category).not.toBe("total_experience");
    expect(result.category).not.toBe("relevant_experience");
    expect(["technical_question", "behavioral_question"]).toContain(result.category);
  });

  test("a behavioral free-text question is classified behavioral_question, not technical_question", () => {
    const behavioral = el({ kind: "textarea", label: "Tell us about a time you faced a conflict with a teammate and how you resolved it." });
    expect(classifyField(behavioral).category).toBe("behavioral_question");
  });

  test("a short, literal total-experience field still classifies as total_experience (the textarea exclusion doesn't over-apply)", () => {
    const years = el({ kind: "select", label: "Total years of professional experience" });
    expect(classifyField(years).category).toBe("total_experience");
  });

  test("Indian CTC terminology classifies as compensation, expected before current", () => {
    expect(classifyField(el({ label: "Expected CTC (LPA)" })).category).toBe("expected_compensation");
    expect(classifyField(el({ label: "Current CTC (LPA)" })).category).toBe("current_compensation");
  });
});

test.describe("controlled AI classification fallback (Phase 5.5 item 2)", () => {
  // Phase 4's mock-vs-real test design principle (CLAUDE.md): the mock
  // provider synthesizes schema-valid but semantically arbitrary content, so
  // this test asserts plumbing only (the gateway was actually called and
  // recorded usage) — never a specific category the mock happened to return.
  test("only calls the gateway for a field the deterministic engine left unknown, and always marks the result reviewRequired", async () => {
    const { prisma } = await import("../lib/db");
    const ownerId = await getCurrentOwnerId();

    const confidentField: SnapElement = { id: "f1", kind: "input", label: "First name" };
    const unknownField: SnapElement = { id: "f2", kind: "input", label: "Favorite constellation" };
    expect(classifyField(unknownField).category).toBe("unknown"); // precondition for this test

    const before = await prisma.aiUsageEvent.count({ where: { ownerId, taskType: "field_classification" } });
    const fields = await classifyElements([confidentField, unknownField], { ownerId });
    const after = await prisma.aiUsageEvent.count({ where: { ownerId, taskType: "field_classification" } });

    expect(after).toBe(before + 1); // exactly one gateway call — only for the unknown field, never the confident one
    const confident = fields.find((f) => f.id === "f1")!;
    expect(confident.category).toBe("first_name");
    expect(confident.source).not.toBe("ai_classification");

    const previouslyUnknown = fields.find((f) => f.id === "f2")!;
    if (previouslyUnknown.source === "ai_classification") {
      expect(previouslyUnknown.reviewRequired).toBe(true); // an AI-derived category is never auto-trusted
    }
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
