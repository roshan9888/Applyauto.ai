import { randomUUID } from "crypto";
import { UserFacingError } from "../ai";
import { appendImportRows, getJobs, listImportRows, saveJobs } from "../store";
import type { ImportDecision, ImportRow, ImportSource, Job } from "../types";
import { importJobFromUrl } from "./ats";
import { JobUrlError, normalizeJobUrl } from "./url";

export type ImportRowInput = { rowNo: number; source: ImportSource; rawUrl: string };
export type ImportRowResult = ImportRow & { job?: Job };

const MAX_ROWS = 10;
const CONCURRENCY = 3;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function processRow(
  row: ImportRowInput,
  requestId: string,
  existing: Record<string, Job>,
  seen: Map<string, string>,
): Promise<ImportRowResult> {
  const base = {
    id: randomUUID(),
    requestId,
    rowNo: row.rowNo,
    source: row.source,
    originalUrl: row.rawUrl,
    createdAt: new Date().toISOString(),
  };
  const reject = (reason: string): ImportRowResult => ({ ...base, decision: "rejected" as ImportDecision, reason });

  let normalized: string;
  try {
    normalized = normalizeJobUrl(row.rawUrl);
  } catch (err) {
    return reject(err instanceof JobUrlError ? err.message : "That doesn't look like a valid URL.");
  }
  if (seen.has(normalized)) {
    return { ...base, decision: "duplicate", reason: "Already in this import.", jobId: seen.get(normalized) };
  }

  let job: Job;
  try {
    job = await importJobFromUrl(row.rawUrl);
  } catch (err) {
    return reject(err instanceof UserFacingError ? err.message : "Couldn't load that link.");
  }

  // Check-and-reserve with no `await` in between, so two rows in the same batch that
  // resolve to the same posting can't both think they're first.
  if (existing[job.id]) {
    seen.set(normalized, job.id);
    return { ...base, decision: "duplicate", reason: "You already imported this posting.", jobId: job.id, job: existing[job.id] };
  }
  existing[job.id] = job;
  seen.set(normalized, job.id);

  const [saved] = await saveJobs([job]);
  existing[job.id] = saved;
  return { ...base, decision: "accepted", jobId: saved.id, job: saved };
}

async function runImport(rows: ImportRowInput[]): Promise<ImportRowResult[]> {
  const requestId = randomUUID();
  const existing = await getJobs();
  const seen = new Map<string, string>();
  const results = await mapLimit(rows, CONCURRENCY, (row) => processRow(row, requestId, existing, seen));
  await appendImportRows(results.map(({ job: _job, ...r }) => r));
  return results;
}

// Serializes whole batches: the only guard this single-process, file-backed store has
// against two concurrent imports both deciding the same posting is new. Real atomicity
// across processes is deferred to the Postgres migration (see docs/DATABASE_DESIGN.md).
let importLock: Promise<unknown> = Promise.resolve();
export async function importJobRows(rows: ImportRowInput[]): Promise<ImportRowResult[]> {
  if (!rows.length) throw new UserFacingError("Add at least one job link.");
  if (rows.length > MAX_ROWS) throw new UserFacingError(`Import up to ${MAX_ROWS} links at a time.`);
  const task = importLock.then(() => runImport(rows));
  importLock = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

export const listImportHistory = listImportRows;
