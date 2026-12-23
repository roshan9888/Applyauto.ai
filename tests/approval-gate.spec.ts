import { expect, test } from "@playwright/test";
import { POST } from "../app/api/applications/route";

// S1: autoSubmit must be rejected outright, not silently ignored, and rejected before any
// job lookup or browser launch — never a candidate path to bypass human approval.
test("the applications API rejects the legacy autoSubmit parameter before touching any job", async () => {
  const req = new Request("http://localhost/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId: "does-not-exist", resumeVersionId: "does-not-exist", autoSubmit: true }),
  });
  const res = await POST(req);
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error?: string };
  expect(body.error).toMatch(/removed/i);
});

test("a falsy autoSubmit value does not trigger the rejection", async () => {
  const req = new Request("http://localhost/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId: "does-not-exist", autoSubmit: false }),
  });
  const res = await POST(req);
  // Falls through to the normal "job not found" path, not the autoSubmit rejection.
  const body = (await res.json()) as { error?: string };
  expect(body.error).not.toMatch(/removed/i);
});
