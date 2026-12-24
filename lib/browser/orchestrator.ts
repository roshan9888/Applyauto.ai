import { config } from "../config";
import { prisma } from "../db";
import { logger } from "../log";
import { getJob, getProfile } from "../store";
import { isPublicHttpTarget } from "../url-safety";
import { transitionWorkflow } from "../workflow/engine";
import { adapterFor } from "./adapters";
import { inspectForm } from "./inspection/formSnapshot";
import { mapFields } from "./mapping/answers";
import { createApplicationPlan } from "./plan";
import { closeSession, openSession, SessionLimitError } from "./sessions/manager";
import { recordBrowserEvent } from "./telemetry";
import type { AtsPlatform } from "./types";
import { formIsReady } from "./validation/requiredFields";

export type BrowserInspectionResult = {
  applicationId: string;
  planId: string;
  planVersion: number;
  platform: AtsPlatform;
  fieldCount: number;
  classifiedCount: number;
  missingInformationCount: number;
  validationErrorCount: number;
  ready: boolean;
  transitionedTo?: string;
};

/**
 * Phase 5's browser-inspection pipeline (item 11), triggered explicitly by
 * the candidate ("Inspect Application" — item 13), never automatically
 * chained from lib/ai/orchestrator.ts's runAiPipeline. Inspection-only
 * against the real posting — "Live third-party forms must remain
 * inspection-only during Phase 5" (item 8) — it never fills or submits a
 * live form; it only reads the DOM, classifies fields, maps answers and
 * produces an ApplicationPlan preview. Fixture-mode filling (item 8) is a
 * separate capability exercised only by lib/browser/eval and tests against
 * local synthetic fixtures, never through this function.
 */
export async function runBrowserInspectionPipeline(params: { applicationId: string; ownerId: string }): Promise<BrowserInspectionResult> {
  const application = await prisma.application.findUniqueOrThrow({
    where: { id: params.applicationId },
    include: { checkpoint: true, job: true, matchResult: true },
  });
  if (application.job.ownerId !== params.ownerId) throw new Error("Application does not belong to this owner.");
  if (!application.checkpoint) throw new Error(`Application ${params.applicationId} has no workflow checkpoint.`);

  const latestDraft = await prisma.draft.findFirst({
    where: { applicationId: params.applicationId },
    orderBy: { revision: "desc" },
    include: { resumeVersion: true },
  });
  const profileVersionId = latestDraft?.profileVersionId ?? application.matchResult?.profileVersionId;
  if (!profileVersionId) throw new Error("Run the AI pipeline (match + tailor) before inspecting the application form.");

  const job = await getJob(application.jobId);
  if (!job) throw new Error(`Job ${application.jobId} not found.`);
  const profile = await getProfile();
  if (!profile.resume) throw new Error("Upload a resume before inspecting an application form.");

  const target = job.applyUrl;
  if (!(await isPublicHttpTarget(target))) throw new Error("This job's apply link isn't a public web address.");

  const started = Date.now();
  const session = await openSession(params.applicationId).catch((err) => {
    if (err instanceof SessionLimitError) throw err;
    throw err;
  });
  await recordBrowserEvent({ ownerId: params.ownerId, applicationId: params.applicationId, kind: "session_opened" });

  try {
    await session.page.goto(target, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await session.page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});

    const snapshot = await inspectForm(
      session.page,
      target,
      config.browserAiClassificationEnabled() ? { ownerId: params.ownerId, applicationId: params.applicationId } : undefined,
    );
    await recordBrowserEvent({
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      kind: "ats_detected",
      platform: snapshot.meta.platform,
    });

    const adapter = adapterFor(snapshot.meta.platform);
    const identity = await adapter.verifyPostingIdentity(session.page, { company: job.company, title: job.title });

    await recordBrowserEvent({
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      kind: "form_snapshot",
      platform: snapshot.meta.platform,
      metrics: { fieldCount: snapshot.fields.length, multiStep: snapshot.meta.multiStep, captcha: snapshot.meta.captchaPresent },
    });

    const answers = await mapFields({
      fields: snapshot.fields,
      job,
      profile,
      profileVersionId,
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      coverLetterText: latestDraft?.resumeVersion?.coverLetter ?? undefined,
    });
    const autoResolved = answers.filter((a) => a.source !== "missing_information").length;
    await recordBrowserEvent({
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      kind: "answer_mapping",
      platform: snapshot.meta.platform,
      metrics: { autoResolved, unresolved: answers.length - autoResolved },
    });

    const { plan, invalidatedPrevious } = await createApplicationPlan({
      applicationId: params.applicationId,
      profileVersionId,
      draftId: latestDraft?.id,
      platform: snapshot.meta.platform,
      originalUrl: target,
      verifiedDestination: snapshot.meta.url,
      snapshot,
      answers,
    });
    await recordBrowserEvent({
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      kind: invalidatedPrevious ? "plan_invalidated" : "plan_created",
      platform: snapshot.meta.platform,
      durationMs: Date.now() - started,
    });

    const ready = formIsReady(snapshot, answers) && identity.matched;
    let transitionedTo: string | undefined;
    if (!ready && application.checkpoint.state !== "NEEDS_INPUT") {
      const reason = !identity.matched
        ? `The loaded page doesn't look like "${job.title}" at ${job.company} — ${identity.reason}.`
        : "The application form has missing or uncertain fields — see the application plan.";
      try {
        const result = await transitionWorkflow({ applicationId: params.applicationId, to: "NEEDS_INPUT", expectedVersion: application.checkpoint.version, actorType: "system", reason });
        transitionedTo = result.state;
      } catch (err) {
        logger.warn({ applicationId: params.applicationId, err: String(err) }, "browser inspection could not move workflow to NEEDS_INPUT");
      }
    } else if (ready && application.checkpoint.state === "NEEDS_INPUT") {
      // Re-promote a previously-NEEDS_INPUT application once a reinspection
      // resolves it (Phase 6's Review Center needs this edge to exist —
      // without it, the workflow has no way back to READY_FOR_REVIEW except
      // re-running the AI pipeline). PROCESSING -> READY_FOR_REVIEW is
      // already a valid edge (see lib/workflow/engine.ts's TRANSITIONS);
      // NEEDS_INPUT only reaches it via that one-step detour.
      try {
        const processing = await transitionWorkflow({ applicationId: params.applicationId, to: "PROCESSING", expectedVersion: application.checkpoint.version, actorType: "system", reason: "re-inspection resolved missing/uncertain fields" });
        const result = await transitionWorkflow({ applicationId: params.applicationId, to: "READY_FOR_REVIEW", expectedVersion: processing.version, actorType: "system", reason: "form is ready after re-inspection" });
        transitionedTo = result.state;
      } catch (err) {
        logger.warn({ applicationId: params.applicationId, err: String(err) }, "browser inspection could not move workflow back to READY_FOR_REVIEW");
      }
    }

    logger.info({ applicationId: params.applicationId, platform: snapshot.meta.platform, fieldCount: snapshot.fields.length, ready }, "browser inspection finished");

    return {
      applicationId: params.applicationId,
      planId: plan.id,
      planVersion: plan.version,
      platform: snapshot.meta.platform,
      fieldCount: snapshot.fields.length,
      classifiedCount: plan.classifiedCount,
      missingInformationCount: (plan.missingInformation as unknown[]).length,
      validationErrorCount: (plan.validationErrors as unknown[]).length,
      ready,
      transitionedTo,
    };
  } catch (err) {
    await recordBrowserEvent({
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      kind: "session_crashed",
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  } finally {
    await closeSession(session.id);
    await recordBrowserEvent({ ownerId: params.ownerId, applicationId: params.applicationId, kind: "session_closed", durationMs: Date.now() - started });
  }
}
