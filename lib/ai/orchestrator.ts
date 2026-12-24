import type { WorkflowState } from "@prisma/client";
import { prisma } from "../db";
import { logger } from "../log";
import { getJob, getProfile } from "../store";
import { transitionWorkflow } from "../workflow/engine";
import { aiConfig } from "./config";
import { analyzeJobMatch } from "./matching";
import { tailorForJobWithEvidence } from "./resumeTailoring";
import { answerScreeningQuestion, STANDARD_SCREENING_QUESTIONS } from "./screening";
import { validateDraft } from "./validate";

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

/** Advances the checkpoint to PROCESSING from whatever retryable/re-runnable state it's currently in, following only edges lib/workflow/engine.ts's state graph already allows. */
async function advanceToProcessing(applicationId: string, state: WorkflowState, version: number): Promise<{ state: WorkflowState; version: number }> {
  let s = state;
  let v = version;
  const go = async (to: WorkflowState, reason?: string) => {
    const r = await transitionWorkflow({ applicationId, to, expectedVersion: v, actorType: "system", reason });
    s = r.state;
    v = r.version;
  };
  if (s === "FAILED" || s === "CANCELLED" || s === "SKIPPED" || s === "IMPORTED") await go("QUEUED", "ai pipeline starting");
  if (s === "READY_FOR_REVIEW") await go("NEEDS_INPUT", "re-running ai pipeline");
  if (s === "QUEUED" || s === "NEEDS_INPUT") await go("PROCESSING");
  if (s !== "PROCESSING") throw new Error(`Cannot start the AI pipeline from workflow state ${s}.`);
  return { state: s, version: v };
}

export type AiPipelineResult = {
  applicationId: string;
  finalState: WorkflowState;
  match: Awaited<ReturnType<typeof analyzeJobMatch>>;
  draftId: string;
  resumeVersionId: string;
  validationStatus: string;
  answeredQuestions: number;
  missingInformation: string[];
};

/**
 * AI workflow orchestration (Phase 4 item 10): job analysis + matching,
 * evidence-grounded resume tailoring, standard screening answers, and a
 * combined validation pass, each step recorded against the existing
 * workflow state machine and audit trail — nothing here invents new
 * workflow states or bypasses the approval gate; it only ever reaches
 * READY_FOR_REVIEW (or NEEDS_INPUT if validation finds something
 * unsupported), never APPROVED/SUBMITTING/SUBMITTED.
 */
export async function runAiPipeline(params: { applicationId: string; ownerId: string }): Promise<AiPipelineResult> {
  const application = await prisma.application.findUniqueOrThrow({ where: { id: params.applicationId }, include: { checkpoint: true, job: true } });
  if (!application.checkpoint) throw new Error(`Application ${params.applicationId} has no workflow checkpoint.`);
  if (application.job.ownerId !== params.ownerId) throw new Error("Application does not belong to this owner.");

  let { state, version } = await advanceToProcessing(params.applicationId, application.checkpoint.state, application.checkpoint.version);

  const job = await getJob(application.jobId);
  if (!job) throw new Error(`Job ${application.jobId} not found.`);
  const profile = await getProfile();

  const match = await analyzeJobMatch(job, profile, { ownerId: params.ownerId, applicationId: params.applicationId });
  ({ state, version } = await transitionWorkflow({ applicationId: params.applicationId, to: "ANALYZED", expectedVersion: version, actorType: "system", reason: `match score ${match.score}` }));

  const { draftId, version: resumeVersion, resume: tailoredResume } = await tailorForJobWithEvidence(job, { ownerId: params.ownerId, applicationId: params.applicationId });

  const answers = await mapLimit(STANDARD_SCREENING_QUESTIONS, aiConfig.maxConcurrentTasks(), (question) =>
    answerScreeningQuestion({ question, job, profile, profileVersionId: match.profileVersionId, ownerId: params.ownerId, applicationId: params.applicationId }),
  );
  const missingInformation = answers.filter((a) => a.source === "missing_information").map((a) => a.question);
  const answered = answers.filter((a) => a.source !== "missing_information");

  await prisma.applicationAnswer.createMany({
    data: answered.map((a) => ({
      draftId,
      ownerId: params.ownerId,
      question: a.question,
      answer: a.answer,
      fieldKey: a.category,
      factId: a.citedFactIds[0],
    })),
  });

  const finalValidation = await validateDraft({
    ownerId: params.ownerId,
    applicationId: params.applicationId,
    profileVersionId: match.profileVersionId,
    tailoredResume,
    baseResume: profile.resume!,
    resumeText: profile.resumeText,
    coverLetter: resumeVersion.coverLetter ?? "",
    answers: answered.map((a) => ({ question: a.question, answer: a.answer, factId: a.citedFactIds[0] })),
    runSecondaryReview: false,
  });
  await prisma.draft.update({ where: { id: draftId }, data: { validationStatus: finalValidation.status, validationReport: finalValidation as never } });

  ({ state, version } = await transitionWorkflow({ applicationId: params.applicationId, to: "DOCUMENTS_READY", expectedVersion: version, actorType: "system" }));

  const blocked = finalValidation.status === "UNSUPPORTED" || finalValidation.status === "CONTRADICTORY";
  if (blocked || missingInformation.length) {
    const reason = blocked
      ? `Validation found ${finalValidation.status.toLowerCase()} claims — review before this can be ready.`
      : `Missing information: ${missingInformation.join("; ")}`;
    ({ state, version } = await transitionWorkflow({ applicationId: params.applicationId, to: "NEEDS_INPUT", expectedVersion: version, actorType: "system", reason }));
  } else {
    ({ state, version } = await transitionWorkflow({ applicationId: params.applicationId, to: "READY_FOR_REVIEW", expectedVersion: version, actorType: "system" }));
  }

  logger.info({ applicationId: params.applicationId, finalState: state, score: match.score, validationStatus: finalValidation.status }, "ai pipeline finished");

  return {
    applicationId: params.applicationId,
    finalState: state,
    match,
    draftId,
    resumeVersionId: resumeVersion.id,
    validationStatus: finalValidation.status,
    answeredQuestions: answered.length,
    missingInformation,
  };
}
