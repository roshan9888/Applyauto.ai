import { DEMO_JOBS, findDemoJob } from "./dataset";
import { demoInspectionPlan, demoMatchResult, demoResumeVersions, demoReview, demoValidation } from "./details";
import { findDemoApplication, getDemoApplications, getDemoApprovedAnswers, getDemoProfile, patchDemoApplication, patchDemoProfile, revokeDemoApprovedAnswer } from "./store";
import { demoAiAnalytics, demoAiCostSummary, demoAiHealth, demoBrowserTelemetry, demoReady, demoReconciliation } from "./system";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function notFound(message = "Not found in Demo Mode.") {
  return json({ error: message }, 404);
}

/** WorkflowState edges Demo Mode allows a user action to cross — mirrors lib/workflow/engine.ts's TRANSITIONS table closely enough for a believable demo, never a general-purpose state editor. */
function applyTrackerFilters(items: ReturnType<typeof getDemoApplications>, url: URL) {
  const state = url.searchParams.get("state");
  const search = url.searchParams.get("search")?.toLowerCase();
  let filtered = items;
  if (state) filtered = filtered.filter((a) => a.state === state);
  if (search) {
    filtered = filtered.filter((a) => {
      const job = findDemoJob(a.jobId);
      return job && (job.title.toLowerCase().includes(search) || job.company.toLowerCase().includes(search));
    });
  }
  const sort = url.searchParams.get("sort");
  filtered = [...filtered].sort((a, b) => {
    if (sort === "matchScore") return (b.matchScore ?? -1) - (a.matchScore ?? -1);
    if (sort === "createdAt") return a.applicationId.localeCompare(b.applicationId);
    return new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime();
  });
  return filtered;
}

function trackerItem(a: ReturnType<typeof getDemoApplications>[number]) {
  const job = findDemoJob(a.jobId)!;
  return {
    applicationId: a.applicationId,
    jobId: a.jobId,
    company: job.company,
    title: job.title,
    state: a.state,
    matchScore: a.matchScore,
    preparedAt: a.preparedAt,
    reviewedAt: a.reviewedAt,
    approvalStatus: a.approvalStatus,
    executionMode: a.executionMode,
    confirmationStatus: a.confirmationStatus,
    lastActivityAt: a.lastActivityAt,
    errorReason: a.errorReason,
  };
}

/**
 * A synthetic stand-in for every `/api/**` route the Phase 7 frontend calls,
 * matching docs/UI_AUDIT.md §3's documented shapes exactly. Used only when
 * Demo Mode is on (see components/demo/demo-mode-provider.tsx) — real
 * sessions always use window.fetch untouched. Never performs real I/O: no
 * network call, no database write, no LLM call of any kind.
 */
export async function demoFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input, "http://127.0.0.1");
  const method = (init?.method ?? "GET").toUpperCase();
  const path = url.pathname;
  const body = init?.body ? JSON.parse(String(init.body)) : {};

  // Simulate realistic latency so loading states are visible, never instant-pop.
  await new Promise((r) => setTimeout(r, 150 + Math.random() * 200));

  if (path === "/api/tracker" && method === "GET") {
    const page = Number(url.searchParams.get("page") || 1);
    const pageSize = Number(url.searchParams.get("pageSize") || 20);
    const filtered = applyTrackerFilters(getDemoApplications(), url);
    const items = filtered.slice((page - 1) * pageSize, page * pageSize).map(trackerItem);
    return json({ items, total: filtered.length, page, pageSize });
  }

  const trackerDetail = path.match(/^\/api\/tracker\/(.+)$/);
  if (trackerDetail && method === "GET") {
    const app = getDemoApplications().find((a) => a.applicationId === trackerDetail[1]);
    if (!app) return notFound();
    const job = findDemoJob(app.jobId)!;
    return json({
      application: {
        ...trackerItem(app),
        job,
        matchResult: app.matchScore != null ? demoMatchResult(job) : null,
        reviews: app.reviewedAt ? [{ ...demoReview(job).review, approval: demoReview(job).approval ? { ...demoReview(job).approval!.approval, attempt: app.confirmationStatus ? { id: `demo-attempt-${app.applicationId}`, status: app.confirmationStatus, executionMode: app.executionMode } : null } : null }] : [],
        auditEvents: [
          { sequence: 1, reason: "Job imported", occurredAt: job.fetchedAt },
          ...(app.preparedAt ? [{ sequence: 2, reason: "AI pipeline prepared application", occurredAt: app.preparedAt }] : []),
          ...(app.reviewedAt ? [{ sequence: 3, reason: "Review snapshot created", occurredAt: app.reviewedAt }] : []),
          ...(app.approvalStatus === "consumed" ? [{ sequence: 4, reason: "Approval granted and consumed", occurredAt: app.lastActivityAt }] : []),
        ],
      },
    });
  }

  if (path === "/api/jobs/import/preview" && method === "POST") {
    const urls = String(body.csv || "").split("\n").map((l: string) => l.trim()).filter(Boolean);
    return json({ rows: urls.map((u: string, i: number) => ({ rowNo: i + 1, url: u, valid: /^https?:\/\//.test(u), reason: /^https?:\/\//.test(u) ? undefined : "Not a valid URL" })) });
  }
  if (path === "/api/jobs/import" && method === "POST") {
    return json({ requestId: "demo-import", rows: (body.urls ?? []).map((u: string, i: number) => ({ id: `demo-row-${i}`, rowNo: i + 1, decision: "duplicate", reason: "Demo Mode uses a fixed, pre-seeded set of 20 jobs — imports are previewed but never create new demo jobs.", originalUrl: u })) });
  }

  // Matched only after the two literal /api/jobs/import* routes above, so "import" is never misread as a jobId.
  const jobMatch = path.match(/^\/api\/jobs\/([^/]+)(\/.*)?$/);
  if (jobMatch) {
    const jobId = jobMatch[1];
    const sub = jobMatch[2] ?? "";
    const job = findDemoJob(jobId);
    if (!job) return notFound(`No demo job with id ${jobId}.`);
    const app = findDemoApplication(jobId);

    if (sub === "" && method === "GET") return json({ job });
    if (sub === "/match" && method === "POST") return json({ match: demoMatchResult(job) });
    if (sub === "/tailor" && method === "POST") return json({ ...demoResumeVersions(job), validation: demoValidation(job), draftId: `demo-draft-${job.id}` });
    if (sub === "/screening" && method === "POST") {
      return json({
        answers: [
          { question: "What are your salary expectations?", category: "expected_salary", answer: "$150,000", confidence: 0.9, source: "profile_field", citedFactIds: [] },
          { question: "Are you authorized to work in this location?", category: "work_authorization", answer: "Yes", confidence: 0.95, source: "profile_field", citedFactIds: [] },
          { question: "When can you start?", category: "availability", answer: "Two weeks' notice", confidence: 0.85, source: "profile_field", citedFactIds: [] },
        ],
      });
    }
    if (sub === "/inspect" && method === "POST") {
      const plan = demoInspectionPlan(job);
      return json({ result: { applicationId: app?.applicationId ?? jobId, planId: plan.id, planVersion: plan.version, platform: plan.platform, fieldCount: plan.fieldCount, classifiedCount: plan.classifiedCount, missingInformationCount: plan.missingInformation.length, validationErrorCount: 0, ready: plan.missingInformation.length === 0 } });
    }
    if (sub === "/inspect" && method === "GET") return json({ plan: demoInspectionPlan(job) });
    if (sub === "/review" && (method === "GET" || method === "POST")) return json(demoReview(job));
    if (sub === "/approve" && method === "POST") {
      if (!app) return notFound();
      if (body.mode === "live") return json({ error: "Live execution has no working implementation." }, 400);
      patchDemoApplication(app.applicationId, { state: "APPROVED", approvalStatus: "active", executionMode: body.mode ?? "simulated", lastActivityAt: new Date().toISOString() });
      return json({ approval: { id: `demo-approval-${job.id}`, mode: body.mode ?? "simulated", expiresAt: new Date(Date.now() + 600_000).toISOString() }, state: "APPROVED" });
    }
    if (sub === "/approve" && method === "DELETE") {
      if (!app) return notFound();
      patchDemoApplication(app.applicationId, { state: "READY_FOR_REVIEW", approvalStatus: "revoked", lastActivityAt: new Date().toISOString() });
      return json({ approval: null, state: "READY_FOR_REVIEW" });
    }
    if (sub === "/execute" && method === "POST") {
      if (!app) return notFound();
      patchDemoApplication(app.applicationId, { state: "SUBMITTED", approvalStatus: "consumed", confirmationStatus: "confirmed", lastActivityAt: new Date().toISOString() });
      return json({ attempt: { id: `demo-attempt-${app.applicationId}`, status: "confirmed", executionMode: app.executionMode ?? "simulated" }, state: "SUBMITTED" });
    }
    if (sub === "/cancel" && method === "POST") {
      if (!app) return notFound();
      patchDemoApplication(app.applicationId, { state: "CANCELLED", lastActivityAt: new Date().toISOString() });
      return json({ state: "CANCELLED" });
    }
  }

  if (path === "/api/reconciliation" && method === "GET") return json(demoReconciliation());
  const reconcile = path.match(/^\/api\/reconciliation\/(.+)$/);
  if (reconcile && method === "POST") {
    const applicationId = reconcile[1].replace("demo-attempt-", "");
    const nextState = body.outcome === "confirmed" ? "SUBMITTED" : "READY_FOR_REVIEW";
    patchDemoApplication(applicationId, { state: nextState, confirmationStatus: body.outcome === "confirmed" ? "confirmed" : null, lastActivityAt: new Date().toISOString() });
    return json({ attempt: { id: reconcile[1], status: body.outcome }, state: nextState });
  }

  if (path === "/api/ai/health" && method === "GET") return json(demoAiHealth());
  if (path === "/api/ai/cost-summary" && method === "GET") return json(demoAiCostSummary(Number(url.searchParams.get("sinceHours") || 24)));
  if (path === "/api/ai/analytics" && method === "GET") return json(demoAiAnalytics(Number(url.searchParams.get("sinceHours") || 24)));
  if (path === "/api/ready" && method === "GET") return json(demoReady());
  if (path === "/api/browser/telemetry" && method === "GET") return json(demoBrowserTelemetry());

  if (path === "/api/profile" && method === "GET") {
    const profile = getDemoProfile();
    return json({
      profile: {
        resume: {
          name: profile.name,
          headline: "Senior Backend Engineer",
          contact: { email: profile.email, phone: profile.phone, location: profile.location, linkedin: "linkedin.com/in/jordanrivera", github: "github.com/jordanrivera", website: "" },
          summary: profile.summary,
          skills: [
            { category: "Languages", items: ["TypeScript", "Python", "Go"] },
            { category: "Infrastructure", items: ["PostgreSQL", "Redis", "Kubernetes", "AWS"] },
          ],
          experience: [
            { title: "Senior Backend Engineer", company: "Fernwood Data", location: "Remote", start: "2023-01", end: "", bullets: ["Led migration of the billing service to an event-driven architecture.", "Mentored 3 junior engineers."] },
            { title: "Backend Engineer", company: "Clearline Systems", location: "Austin, TX", start: "2020-06", end: "2022-12", bullets: ["Built the core payments ingestion pipeline handling 2M+ events/day."] },
          ],
          projects: [{ name: "open-source rate limiter", tech: ["TypeScript", "Redis"], link: "", bullets: ["A token-bucket rate limiter used by 3 internal services."] }],
          education: [{ school: "University of Texas at Austin", degree: "B.S.", field: "Computer Science", start: "2016", end: "2020" }],
          certifications: ["AWS Certified Solutions Architect — Associate"],
          achievements: ["Speaker, local backend engineering meetup (2025)"],
        },
        resumeText: profile.summary,
        originalResumeId: "demo-resume-original",
        baseResumeId: "demo-resume-original",
        preferences: profile.preferences,
        answers: [],
        updatedAt: new Date().toISOString(),
      },
      versions: [{ id: "demo-resume-original", kind: "original" }, ...DEMO_JOBS.slice(0, 6).map((j) => ({ id: `demo-resume-${j.id}`, kind: "tailored", jobTitle: j.title, company: j.company }))],
      openai: { configured: false, model: "mock", agentModel: "mock" },
    });
  }
  if (path === "/api/profile" && method === "PUT") {
    patchDemoProfile({
      ...(body.contact ? { name: body.name ?? getDemoProfile().name, ...body.contact } : {}),
      ...(body.preferences ? { preferences: { ...getDemoProfile().preferences, ...body.preferences } } : {}),
    });
    return json({ profile: getDemoProfile() });
  }

  if (path === "/api/profile/versions" && method === "GET") {
    return json({
      versions: [
        { id: "demo-version-3", revision: 3, createdAt: "2026-12-18T00:00:00.000Z", verifiedAt: "2026-12-18T00:05:00.000Z" },
        { id: "demo-version-2", revision: 2, createdAt: "2026-12-05T00:00:00.000Z", verifiedAt: "2026-12-05T00:05:00.000Z" },
        { id: "demo-version-1", revision: 1, createdAt: "2026-11-20T00:00:00.000Z", verifiedAt: "2026-11-20T00:05:00.000Z" },
      ],
    });
  }

  if (path === "/api/profile/answers" && method === "GET") return json({ answers: getDemoApprovedAnswers() });
  const answerMatch = path.match(/^\/api\/profile\/answers\/(.+)$/);
  if (answerMatch && method === "DELETE") {
    revokeDemoApprovedAnswer(answerMatch[1]);
    return json({ answer: { id: answerMatch[1], revokedAt: new Date().toISOString() } });
  }

  return notFound(`No demo handler for ${method} ${path}.`);
}
