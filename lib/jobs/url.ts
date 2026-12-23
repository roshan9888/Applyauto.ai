/** Thrown for a row that fails syntax-level validation, before any network call. */
export class JobUrlError extends Error {}

export function parsePostingUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new JobUrlError("This row is empty.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new JobUrlError("That doesn't look like a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new JobUrlError("Only http(s) links are supported.");
  return url;
}

// Tracking params that don't change which posting a link points to.
const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gh_src",
  "gh_jid",
  "lever-source",
  "lever-origin",
  "ref",
  "source",
  "src",
  "trk",
]);

/** Strips fragments, known tracking params and a trailing slash so equivalent links share one identity. */
export function normalizeJobUrl(raw: string): string {
  const url = parsePostingUrl(raw);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  const params = new URLSearchParams(url.search);
  for (const key of [...params.keys()]) if (TRACKING_PARAMS.has(key.toLowerCase())) params.delete(key);
  params.sort();
  url.search = params.toString();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}
