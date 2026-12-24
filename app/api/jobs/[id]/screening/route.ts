import { badRequest, route } from "@/lib/api";
import { jobWithDetails } from "@/lib/jobs/details";
import { getApplicationForJob } from "@/lib/repo/applications";
import { ensureCurrentProfileVersion } from "@/lib/repo/profile";
import { getCurrentOwnerId } from "@/lib/owner";
import { getProfile } from "@/lib/store";
import { answerScreeningQuestion, STANDARD_SCREENING_QUESTIONS } from "@/lib/ai/screening";

/** Minimal frontend integration (Phase 4 item 13): generates the standard screening answers for one job for interactive preview/editing. Not persisted here — the full pipeline (lib/ai/orchestrator.ts) persists ApplicationAnswer rows against a Draft. */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/jobs/[id]/screening">) => {
  const job = await jobWithDetails((await ctx.params).id);
  if (!job) return badRequest("Job not found.", 404);
  const profile = await getProfile();
  if (!profile.resume) return badRequest("Upload your resume first.");
  const ownerId = await getCurrentOwnerId();
  const { applicationId } = await getApplicationForJob(ownerId, job.id);
  const profileVersion = await ensureCurrentProfileVersion(ownerId);

  const answers = await Promise.all(
    STANDARD_SCREENING_QUESTIONS.map((question) =>
      answerScreeningQuestion({ question, job, profile, profileVersionId: profileVersion.id, ownerId, applicationId }),
    ),
  );
  return Response.json({ answers });
}, "Screening answer generation failed. Please retry.");
