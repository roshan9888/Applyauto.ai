import { expect, test } from "@playwright/test";
import { detectAtsPlatform } from "../lib/jobs/ats";
import { parseJobUrlCsv } from "../lib/jobs/csv";
import { importJobRows } from "../lib/jobs/ingest";
import { JobUrlError, normalizeJobUrl, parsePostingUrl } from "../lib/jobs/url";

// All of this exercises manual, candidate-supplied URLs only — never discovery. No OpenAI
// calls are needed; ATS HTTP calls are mocked so nothing reaches a real job site.

test.describe("URL normalization", () => {
  test("equivalent links collapse to one identity", () => {
    const a = normalizeJobUrl("https://Boards.Greenhouse.io/acme/jobs/123/?utm_source=twitter&utm_campaign=x#apply");
    const b = normalizeJobUrl("https://boards.greenhouse.io/acme/jobs/123");
    expect(a).toBe(b);
  });

  test("rejects non-http(s) and malformed input before any network call", () => {
    expect(() => parsePostingUrl("javascript:alert(1)")).toThrow(JobUrlError);
    expect(() => parsePostingUrl("file:///etc/passwd")).toThrow(JobUrlError);
    expect(() => parsePostingUrl("not a url")).toThrow(JobUrlError);
    expect(() => parsePostingUrl("   ")).toThrow(JobUrlError);
  });
});

test.describe("ATS platform detection", () => {
  test("recognises Greenhouse, Lever and Ashby hosts; everything else is unsupported", () => {
    expect(detectAtsPlatform(new URL("https://job-boards.greenhouse.io/acme/jobs/1"))).toBe("greenhouse");
    expect(detectAtsPlatform(new URL("https://boards.greenhouse.io/acme/jobs/1"))).toBe("greenhouse");
    expect(detectAtsPlatform(new URL("https://jobs.lever.co/acme/1"))).toBe("lever");
    expect(detectAtsPlatform(new URL("https://jobs.eu.lever.co/acme/1"))).toBe("lever");
    expect(detectAtsPlatform(new URL("https://jobs.ashbyhq.com/acme/1"))).toBe("ashby");
    expect(detectAtsPlatform(new URL("https://example.com/careers/1"))).toBe("unsupported");
    expect(detectAtsPlatform(new URL("https://www.linkedin.com/jobs/view/1"))).toBe("unsupported");
  });
});

test.describe("CSV import preview (syntax only, no network)", () => {
  test("reads a url-header CSV and flags invalid rows", () => {
    const csv = "name,url\nAcme SWE,https://jobs.lever.co/acme/1\nBad Row,not-a-url\n";
    const rows = parseJobUrlCsv(csv);
    expect(rows).toEqual([
      { rowNo: 1, url: "https://jobs.lever.co/acme/1", valid: true },
      { rowNo: 2, url: "not-a-url", valid: false, reason: expect.any(String) },
    ]);
  });

  test("falls back to the first column with no recognisable header", () => {
    const rows = parseJobUrlCsv("https://jobs.lever.co/acme/1\nhttps://jobs.lever.co/acme/2\n");
    expect(rows.map((r) => r.valid)).toEqual([true, true]);
  });

  test("caps preview rows at the import limit", () => {
    const lines = Array.from({ length: 15 }, (_, i) => `https://jobs.lever.co/acme/${i}`).join("\n");
    expect(parseJobUrlCsv(lines, 10)).toHaveLength(10);
  });

  test("a blank row is reported, not silently dropped", () => {
    const rows = parseJobUrlCsv("url\nhttps://jobs.lever.co/acme/1\n,\n");
    expect(rows.some((r) => !r.valid && r.reason?.includes("No URL"))).toBe(true);
  });
});

test.describe("manual import ingestion (mocked ATS, no discovery)", () => {
  let originalFetch: typeof fetch;

  test.beforeEach(() => {
    originalFetch = global.fetch;
    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const m = url.match(/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs\/(\d+)/);
      if (m) {
        return new Response(
          JSON.stringify({
            id: Number(m[2]),
            title: "Software Engineer",
            company_name: "Acme",
            location: { name: "Remote" },
            absolute_url: `https://job-boards.greenhouse.io/${m[1]}/jobs/${m[2]}`,
            content: "<p>Build things.</p>",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
  });

  test.afterEach(() => {
    global.fetch = originalFetch;
  });

  test("every row gets its own disposition: accepted, duplicate and rejected", async () => {
    const results = await importJobRows([
      { rowNo: 1, source: "paste", rawUrl: "https://job-boards.greenhouse.io/acme/jobs/111" },
      { rowNo: 2, source: "paste", rawUrl: "https://job-boards.greenhouse.io/acme/jobs/111?utm_source=newsletter" },
      { rowNo: 3, source: "paste", rawUrl: "http://127.0.0.1:9999/internal" },
      { rowNo: 4, source: "paste", rawUrl: "not a url" },
    ]);
    expect(results).toHaveLength(4);
    // Rows 1 and 2 are the same posting decorated differently — run concurrently, so either
    // may resolve first, but exactly one is accepted and the other a duplicate of it.
    expect(results[0].jobId).toBe("gh-acme-111");
    expect(results[1].jobId).toBe("gh-acme-111");
    expect([results[0].decision, results[1].decision].sort()).toEqual(["accepted", "duplicate"]);
    expect(results[2].decision).toBe("rejected");
    expect(results[3].decision).toBe("rejected");
  });

  test("rejects a batch over the 10-link limit without touching the network", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      rowNo: i + 1,
      source: "paste" as const,
      rawUrl: `https://job-boards.greenhouse.io/acme/jobs/${900 + i}`,
    }));
    await expect(importJobRows(rows)).rejects.toThrow(/up to 10/i);
  });

  test("the same posting imported again in a later request is a duplicate against the store", async () => {
    const first = await importJobRows([{ rowNo: 1, source: "paste", rawUrl: "https://job-boards.greenhouse.io/acme/jobs/222" }]);
    expect(first[0].decision).toBe("accepted");
    const second = await importJobRows([{ rowNo: 1, source: "csv", rawUrl: "https://job-boards.greenhouse.io/acme/jobs/222" }]);
    expect(second[0].decision).toBe("duplicate");
  });

  test("repeating the same import concurrently never creates two postings", async () => {
    const url = "https://job-boards.greenhouse.io/acme/jobs/333";
    const [a, b] = await Promise.all([
      importJobRows([{ rowNo: 1, source: "paste", rawUrl: url }]),
      importJobRows([{ rowNo: 1, source: "paste", rawUrl: url }]),
    ]);
    expect([a[0].decision, b[0].decision].sort()).toEqual(["accepted", "duplicate"]);
  });
});
