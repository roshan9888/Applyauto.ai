import { chromium, type Browser, type BrowserContext } from "playwright";
import { config, dataPath } from "../config";
import { isPublicHttpUrl } from "../url-safety";

type BrowserState = { context?: Promise<BrowserContext>; headless?: Promise<Browser> };
// On globalThis so dev-server reloads never launch a second browser on the same profile.
const state = ((globalThis as { __roleflowBrowser?: BrowserState }).__roleflowBrowser ??= {});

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

// Persistent profile: the user's own sign-ins (ATS accounts, employer portals) carry over between runs.
export function agentContext() {
  state.context ??= withChannelFallback((channel) =>
    chromium.launchPersistentContext(dataPath("browser-profile"), {
      channel,
      headless: config.headless(),
      viewport: { width: 1280, height: 860 },
      acceptDownloads: false,
    }),
  ).then(async (ctx) => {
    ctx.on("close", () => {
      state.context = undefined;
    });
    // A page (or a prompt-injected link) must not reach this machine or the local network.
    await ctx.route(
      (url) => (url.protocol === "http:" || url.protocol === "https:") && !isPublicHttpUrl(url.href),
      (route) => route.abort("blockedbyclient"),
    );
    return ctx;
  });
  state.context.catch(() => {
    state.context = undefined;
  });
  return state.context;
}

export function isAgentBrowserOpen() {
  return Boolean(state.context);
}

export async function closeAgentBrowser() {
  const ctx = await state.context?.catch(() => undefined);
  state.context = undefined;
  await ctx?.close().catch(() => {});
}

export function headlessBrowser() {
  state.headless ??= withChannelFallback((channel) => chromium.launch({ channel, headless: true })).then((b) => {
    b.on("disconnected", () => {
      state.headless = undefined;
    });
    return b;
  });
  state.headless.catch(() => {
    state.headless = undefined;
  });
  return state.headless;
}
