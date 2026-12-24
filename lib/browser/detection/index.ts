import type { Page } from "playwright";
import { detectAtsPlatform } from "../../jobs/ats";
import type { AtsPlatform } from "../types";

/**
 * Phase 5 item 3's "platform detection." Layer 1 reuses lib/jobs/ats.ts's
 * existing host-based check (already live in production for the import
 * preview/ATS badges) unchanged. Layer 2 adds the platforms that check
 * doesn't cover (Workday, SmartRecruiters) plus a DOM-marker fallback for
 * anything the URL alone can't resolve — never a new network call, only
 * markers already present on a page this session has already loaded.
 */
export function detectPlatformFromUrl(rawUrl: string): AtsPlatform {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return "unsupported";
  }
  const known = detectAtsPlatform(url);
  if (known !== "unsupported") return known;
  if (/(^|\.)myworkdayjobs\.com$/.test(url.hostname) || /(^|\.)workday\.com$/.test(url.hostname)) return "workday";
  if (/(^|\.)smartrecruiters\.com$/.test(url.hostname)) return "smartrecruiters";
  return "generic";
}

const DOM_MARKERS: { platform: AtsPlatform; pattern: RegExp }[] = [
  { platform: "greenhouse", pattern: /greenhouse\.io|gh_jid|grnhse/i },
  { platform: "lever", pattern: /lever\.co|lever-jobs/i },
  { platform: "ashby", pattern: /ashbyhq\.com/i },
  { platform: "workday", pattern: /myworkdayjobs\.com|wd\d+\.myworkday/i },
  { platform: "smartrecruiters", pattern: /smartrecruiters\.com/i },
];

/**
 * Inspection-only, read-only detection against a page already open in a
 * Playwright session: scans script/iframe/form-action origins and a few
 * known meta markers. Used when the URL itself is a generic career-portal
 * domain (e.g. a company's own careers.* subdomain proxying an ATS). Never
 * issues a new network request of its own — purely reads what the page
 * already loaded.
 */
export async function detectPlatformFromDom(page: Page): Promise<AtsPlatform> {
  const sources = await page
    .evaluate(() => {
      const urls: string[] = [];
      document.querySelectorAll("script[src]").forEach((s) => urls.push((s as HTMLScriptElement).src));
      document.querySelectorAll("iframe[src]").forEach((f) => urls.push((f as HTMLIFrameElement).src));
      document.querySelectorAll("form[action]").forEach((f) => urls.push((f as HTMLFormElement).action));
      document.querySelectorAll('link[href],meta[content]').forEach((n) => {
        const v = n.getAttribute("href") || n.getAttribute("content");
        if (v) urls.push(v);
      });
      return urls;
    })
    .catch(() => [] as string[]);
  const joined = sources.join(" ");
  for (const { platform, pattern } of DOM_MARKERS) if (pattern.test(joined)) return platform;
  return "generic";
}

export async function detectPlatform(rawUrl: string, page?: Page): Promise<AtsPlatform> {
  const byUrl = detectPlatformFromUrl(rawUrl);
  if (byUrl !== "generic" && byUrl !== "unsupported") return byUrl;
  if (page) {
    const byDom = await detectPlatformFromDom(page);
    if (byDom !== "generic") return byDom;
  }
  return byUrl;
}
