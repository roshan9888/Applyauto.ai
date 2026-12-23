import { isPublicHttpUrl } from "../url-safety";
import { JobUrlError, parsePostingUrl } from "./url";

export type CsvPreviewRow = { rowNo: number; url: string; valid: boolean; reason?: string };

// Minimal RFC 4180 splitter: handles quoted fields and escaped quotes, no external dependency.
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const URL_HEADER = /^(url|job[_ ]?url|link|posting[_ ]?url)$/i;

/** Parses a user-supplied CSV for job links. Syntax-only: no network calls. */
export function parseJobUrlCsv(text: string, max = 10): CsvPreviewRow[] {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];

  const firstCols = splitCsvLine(lines[0]).map((c) => c.trim());
  let urlCol = firstCols.findIndex((c) => URL_HEADER.test(c));
  const hasHeader = urlCol !== -1;
  if (!hasHeader) urlCol = 0; // no recognizable header: treat the first column as the URL

  const rows: CsvPreviewRow[] = [];
  for (let i = hasHeader ? 1 : 0; i < lines.length && rows.length < max; i++) {
    const cols = splitCsvLine(lines[i]).map((c) => c.trim());
    const raw = cols[urlCol] ?? "";
    const rowNo = rows.length + 1;
    if (!raw) {
      rows.push({ rowNo, url: "", valid: false, reason: "No URL in this row." });
      continue;
    }
    try {
      const url = parsePostingUrl(raw);
      if (!isPublicHttpUrl(url.toString())) throw new JobUrlError("Not a public http(s) link.");
      rows.push({ rowNo, url: raw, valid: true });
    } catch (err) {
      rows.push({ rowNo, url: raw, valid: false, reason: err instanceof JobUrlError ? err.message : "Invalid link." });
    }
  }
  return rows;
}
