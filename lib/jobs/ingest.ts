import { UserFacingError } from "../ai";
import { getCurrentOwnerId } from "../owner";
import { acceptImportedJob, DuplicateJobError, newRequestId, recordRejectedOrDuplicateRow } from "../repo/applications";
import { getJob, listImportRows } from "../store";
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

/**
 * Processes exactly one row. Exported so the job_ingestion background queue
 * (lib/queue/handlers.ts) can reuse the identical, already-tested logic
 * instead of a second copy — the UI's synchronous import and the async
 * queue path are the same code, just called from different places.
 */
export async function processImportRow(
  row: ImportRowInput,
  requestId: string,
  ownerId: string,
  seenInBatch: Map<string, string>,
): Promise<ImportRowResult> {
  const common = { requestId, rowNo: row.rowNo, source: row.source, originalUrl: row.rawUrl };

  let normalized: string;
  try {
    normalized = normalizeJobUrl(row.rawUrl);
  } catch (err) {
    const reason = err instanceof JobUrlError ? err.message : "That doesn't look like a valid URL.";
    const saved = await recordRejectedOrDuplicateRow({ ...common, ownerId, decision: "rejected", reason });
    return { ...common, id: saved.id, decision: "rejected", reason, createdAt: saved.createdAt.toISOString() };
  }

  // Cheap same-batch early-exit. The database's unique posting constraint
  // (see lib/repo/applications.ts's acceptImportedJob) is what actually
  // guarantees no duplicate import race across concurrent requests or
  // processes — this is just a nicer message for the common same-batch case.
  if (seenInBatch.has(normalized)) {
    const jobId = seenInBatch.get(normalized)!;
    const reason = "Already in this import.";
    const saved = await recordRejectedOrDuplicateRow({ ...common, ownerId, decision: "duplicate", reason, jobId });
    return { ...common, id: saved.id, decision: "duplicate", reason, jobId, createdAt: saved.createdAt.toISOString() };
  }

  let job: Job;
  try {
    job = await importJobFromUrl(row.rawUrl);
  } catch (err) {
    const reason = err instanceof UserFacingError ? err.message : "Couldn't load that link.";
    const saved = await recordRejectedOrDuplicateRow({ ...common, ownerId, decision: "rejected", reason });
    return { ...common, id: saved.id, decision: "rejected", reason, createdAt: saved.createdAt.toISOString() };
  }
  seenInBatch.set(normalized, job.id);

  try {
    const accepted = await acceptImportedJob({ ownerId, ...common, job });
    return { ...common, id: accepted.importRowId, decision: "accepted", jobId: accepted.job.id, job: accepted.job, createdAt: new Date().toISOString() };
  } catch (err) {
    if (err instanceof DuplicateJobError) {
      const reason = "You already imported this posting.";
      const existing = await getJob(job.id);
      const saved = await recordRejectedOrDuplicateRow({ ...common, ownerId, decision: "duplicate", reason, jobId: job.id });
      return { ...common, id: saved.id, decision: "duplicate", reason, jobId: job.id, job: existing, createdAt: saved.createdAt.toISOString() };
    }
    throw err;
  }
}

async function runImport(rows: ImportRowInput[]): Promise<ImportRowResult[]> {
  const ownerId = await getCurrentOwnerId();
  const requestId = newRequestId();
  const seen = new Map<string, string>();
  return mapLimit(rows, CONCURRENCY, (row) => processImportRow(row, requestId, ownerId, seen));
}

// A request-scoped id is enough to group one import's rows together; no
// cross-request serialization is needed anymore — see acceptImportedJob's
// doc comment for why the database itself now enforces the no-duplicate-
// posting guarantee that an in-process lock used to approximate.
export async function importJobRows(rows: ImportRowInput[]): Promise<ImportRowResult[]> {
  if (!rows.length) throw new UserFacingError("Add at least one job link.");
  if (rows.length > MAX_ROWS) throw new UserFacingError(`Import up to ${MAX_ROWS} links at a time.`);
  return runImport(rows);
}

export const listImportHistory = listImportRows;
