import { getJob, saveJobs } from "../store";
import type { Job } from "../types";
import { fetchAtsJob, importJobFromUrl } from "./ats";

export async function jobWithDetails(id: string): Promise<Job | undefined> {
  const job = await getJob(id);
  if (!job || job.description) return job;
  const full = job.source === "web" ? await importJobFromUrl(job.url) : await fetchAtsJob(job.url);
  if (!full) return job;
  const [saved] = await saveJobs([{ ...job, ...full, id: job.id, quickFit: job.quickFit, quickFitReason: job.quickFitReason }]);
  return saved;
}
