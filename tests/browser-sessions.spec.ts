import { expect, test } from "@playwright/test";
import { closeAllSessions, closeSession, openSession, SessionLimitError } from "../lib/browser/sessions/manager";

test.describe("isolated browser session manager (Phase 5 item 2)", () => {
  test.afterEach(async () => {
    await closeAllSessions();
  });

  test("two sessions for different applications never share cookies", async () => {
    const a = await openSession("app-a");
    const b = await openSession("app-b");
    await a.page.goto("data:text/html,<h1>a</h1>");
    await b.page.goto("data:text/html,<h1>b</h1>");
    await a.context.addCookies([{ name: "session", value: "a-secret", url: "https://example.com" }]);
    const bCookies = await b.context.cookies("https://example.com");
    expect(bCookies).toHaveLength(0);
    const aCookies = await a.context.cookies("https://example.com");
    expect(aCookies).toHaveLength(1);
  });

  test("closing a session releases it and a fresh session for the same application gets a clean context", async () => {
    const first = await openSession("app-c");
    await first.context.addCookies([{ name: "session", value: "x", url: "https://example.com" }]);
    await closeSession(first.id);
    const second = await openSession("app-c");
    const cookies = await second.context.cookies("https://example.com");
    expect(cookies).toHaveLength(0);
    expect(second.id).not.toBe(first.id);
  });

  test("the concurrency limit is enforced — opening past it throws a retryable error, not a crash", async () => {
    const limit = Number(process.env.BROWSER_MAX_CONCURRENT_SESSIONS || 3);
    const sessions = await Promise.all(Array.from({ length: limit }, (_, i) => openSession(`app-limit-${i}`)));
    await expect(openSession("app-over-limit")).rejects.toThrow(SessionLimitError);
    await Promise.all(sessions.map((s) => closeSession(s.id)));
  });
});
