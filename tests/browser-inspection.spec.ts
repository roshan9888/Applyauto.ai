import { expect, test } from "@playwright/test";
import { inspectForm } from "../lib/browser/inspection/formSnapshot";

const FORM = `<!doctype html><html><head><meta name="ats-platform-marker" content="https://boards.greenhouse.io/acme"></head><body>
<form>
  <label for="fn">First name *</label><input id="fn" required>
  <label>Email <input type="email" name="email"></label>
  <fieldset><legend>Are you authorized to work in this country? *</legend>
    <label><input type="radio" name="auth" value="yes" required> Yes</label>
    <label><input type="radio" name="auth" value="no"> No</label></fieldset>
  <label><input type="checkbox" id="consent" required> I agree to the privacy policy *</label>
  <div><span id="cv-l">Resume/CV *</span><input type="file" id="cv" aria-labelledby="cv-l"></div>
  <button type="button">Submit application</button>
</form></body></html>`;

test.describe("typed FormSnapshot (Phase 5 item 4)", () => {
  test("wraps the existing snapshot engine with platform detection and field classification", async ({ page }) => {
    await page.setContent(FORM);
    const snapshot = await inspectForm(page, "https://boards.greenhouse.io/acme/jobs/1");
    expect(snapshot.meta.platform).toBe("greenhouse");
    expect(snapshot.meta.captchaPresent).toBe(false);

    const byCategory = (c: string) => snapshot.fields.find((f) => f.category === c);
    expect(byCategory("first_name")?.required).toBe(true);
    expect(byCategory("email")).toBeTruthy();
    expect(byCategory("work_authorization")?.reviewRequired).toBe(true);
    expect(byCategory("consent")?.reviewRequired).toBe(true);
    expect(byCategory("resume_upload")?.required).toBe(true);
  });

  test("the digest is stable across re-inspection of the same unchanged form", async ({ page }) => {
    await page.setContent(FORM);
    const first = await inspectForm(page, "https://boards.greenhouse.io/acme/jobs/1");
    const second = await inspectForm(page, "https://boards.greenhouse.io/acme/jobs/1");
    expect(second.meta.digest).toBe(first.meta.digest);
  });

  test("the digest changes when a required field is added — detects a material form change", async ({ page }) => {
    await page.setContent(FORM);
    const before = await inspectForm(page, "https://boards.greenhouse.io/acme/jobs/1");
    await page.evaluate(() => {
      const label = document.createElement("label");
      label.setAttribute("for", "phone");
      label.textContent = "Phone";
      const input = document.createElement("input");
      input.id = "phone";
      document.querySelector("form")!.prepend(input);
      document.querySelector("form")!.prepend(label);
    });
    const after = await inspectForm(page, "https://boards.greenhouse.io/acme/jobs/1");
    expect(after.meta.digest).not.toBe(before.meta.digest);
  });
});
