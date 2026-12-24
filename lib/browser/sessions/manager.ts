import { randomUUID } from "crypto";
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import { config } from "../../config";
import { isPublicHttpUrl } from "../../url-safety";

/**
 * Phase 5 item 2's isolated browser session manager.
 *
 * Deliberately NOT a reuse of lib/agent/browser.ts's agentContext(): that is
 * one shared, globalThis-cached, *persistent* context (by design — the
 * candidate's own sign-ins should carry over between live, human-supervised
 * runs). Phase 5 needs the opposite guarantee: every inspection/fixture
 * session gets its own ephemeral BrowserContext with its own cookie jar,
 * "never shared across unrelated users or applications." It reuses the
 * channel-fallback-ladder launch pattern and the per-context URL-safety
 * route guard from lib/agent/browser.ts, applied to a plain (non-persistent)
 * `chromium.launch()` + `browser.newContext()` instead.
 *
 * One shared headless Browser *process* is still reused across sessions
 * (cheaper than one process per application) — only the BrowserContext
 * (cookies/storage/cache) is per-session-isolated, which is what the
 * no-cookie-sharing requirement is actually about.
 *
 * No CAPTCHA bypass, stealth automation, fingerprint manipulation or
 * anti-bot evasion is implemented here or anywhere in lib/browser/ — a
 * CAPTCHA on a page is surfaced (snapshot.ts's `captcha` flag) for a human
 * to solve, never worked around.
 */

export type SessionStatus = "opening" | "open" | "closing" | "closed" | "crashed" | "timed_out";

export type BrowserSession = {
  id: string;
  applicationId: string;
  context: BrowserContext;
  page: Page;
  status: SessionStatus;
  openedAt: Date;
  closedAt?: Date;
  timeoutHandle?: ReturnType<typeof setTimeout>;
};

type ManagerState = { browser?: Promise<Browser>; sessions: Map<string, BrowserSession> };
const state = ((globalThis as { __browserAutomationSessions?: ManagerState }).__browserAutomationSessions ??= {
  sessions: new Map<string, BrowserSession>(),
} as ManagerState);

function channels() {
  const preferred = config.browserChannel();
  return [...new Set([preferred, "chrome", "msedge", "chromium"])];
}

async function withChannelFallback<T>(launch: (channel: string) => Promise<T>) {
  let last: unknown;
  for (const channel of channels()) {
    try {
      return await launch(channel);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

function sharedBrowser() {
  state.browser ??= withChannelFallback((channel) => chromium.launch({ channel, headless: true })).then((b) => {
    b.on("disconnected", () => {
      state.browser = undefined;
      for (const session of state.sessions.values()) if (session.status === "open") session.status = "crashed";
    });
    return b;
  });
  state.browser.catch(() => {
    state.browser = undefined;
  });
  return state.browser;
}

export class SessionLimitError extends Error {}
export class SessionCancelledError extends Error {}

function openCount() {
  return [...state.sessions.values()].filter((s) => s.status === "opening" || s.status === "open").length;
}

/**
 * Opens one isolated session for one application. Throws SessionLimitError
 * if the bounded-concurrency limit is already reached — callers (queue
 * handlers) should treat this as a retryable condition, never bypass it.
 */
export async function openSession(applicationId: string): Promise<BrowserSession> {
  if (openCount() >= config.browserMaxConcurrentSessions())
    throw new SessionLimitError(`Already at the browser-session concurrency limit (${config.browserMaxConcurrentSessions()}).`);

  const browser = await sharedBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: false });
  await context.route(
    (url: URL) => (url.protocol === "http:" || url.protocol === "https:") && !isPublicHttpUrl(url.href),
    (route: Route) => route.abort("blockedbyclient"),
  );
  const page = await context.newPage();

  const session: BrowserSession = { id: randomUUID(), applicationId, context, page, status: "open", openedAt: new Date() };
  context.on("close", () => {
    if (session.status !== "timed_out" && session.status !== "closing") session.status = "crashed";
    session.status = session.status === "crashed" ? "crashed" : "closed";
    session.closedAt ??= new Date();
    clearTimeout(session.timeoutHandle);
  });
  session.timeoutHandle = setTimeout(() => void timeoutSession(session.id), config.browserSessionTimeoutMs());
  state.sessions.set(session.id, session);
  return session;
}

async function timeoutSession(id: string) {
  const session = state.sessions.get(id);
  if (!session || session.status !== "open") return;
  session.status = "timed_out";
  await closeSession(id);
}

/** Graceful shutdown of one session: closes the context (which closes its page), releasing its concurrency slot. Idempotent. */
export async function closeSession(id: string): Promise<void> {
  const session = state.sessions.get(id);
  if (!session) return;
  clearTimeout(session.timeoutHandle);
  if (session.status === "open" || session.status === "opening") session.status = "closing";
  await session.context.close().catch(() => {});
  session.closedAt ??= new Date();
  if (session.status === "closing") session.status = "closed";
}

/** Cooperative cancellation: a session mid-inspection should stop at its next checkpoint, not be killed mid-write. Callers poll isCancelled(). */
const cancelled = new Set<string>();
export function cancelSession(id: string) {
  cancelled.add(id);
}
export function isCancelled(id: string) {
  return cancelled.has(id);
}

export function getSession(id: string) {
  return state.sessions.get(id);
}

export function listSessions() {
  return [...state.sessions.values()];
}

/** Resource cleanup for process/worker shutdown — closes every tracked session and the shared browser. */
export async function closeAllSessions() {
  await Promise.all([...state.sessions.keys()].map(closeSession));
  state.sessions.clear();
  cancelled.clear();
  const browser = await state.browser?.catch(() => undefined);
  state.browser = undefined;
  await browser?.close().catch(() => {});
}
