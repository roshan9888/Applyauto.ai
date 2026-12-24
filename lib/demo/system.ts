import { findDemoJob } from "./dataset";
import { getDemoApplications } from "./store";

export function demoAiHealth() {
  return {
    providers: { openai: { healthy: false, detail: "Demo Mode never calls a real provider." }, anthropic: { healthy: false, detail: "Demo Mode never calls a real provider." }, ollama: { healthy: false, detail: "Not configured." }, mock: { healthy: true, detail: "Deterministic mock provider — used throughout Demo Mode." } },
    tasks: [
      { task: "job_analysis", provider: "mock", model: "mock-analysis-v1" },
      { task: "matching", provider: "mock", model: "mock-match-v1" },
      { task: "resume_tailoring", provider: "mock", model: "mock-tailor-v1" },
      { task: "screening", provider: "mock", model: "mock-screen-v1" },
    ],
    fallbackEnabled: false,
    fallbackProviders: [],
    dailyBudgetUsd: 5,
    maxCostPerApplicationUsd: 0.5,
  };
}

export function demoAiCostSummary(sinceHours: number) {
  const scale = Math.max(1, sinceHours / 24);
  return {
    summary: {
      sinceHours,
      totalUsd: 0,
      totalInr: 0,
      byTask: [
        { taskType: "job_analysis", provider: "mock", calls: Math.round(6 * scale), costUsd: 0 },
        { taskType: "matching", provider: "mock", calls: Math.round(6 * scale), costUsd: 0 },
        { taskType: "resume_tailoring", provider: "mock", calls: Math.round(4 * scale), costUsd: 0 },
        { taskType: "screening", provider: "mock", calls: Math.round(3 * scale), costUsd: 0 },
      ],
    },
  };
}

export function demoAiAnalytics(sinceHours: number) {
  const scale = Math.max(1, sinceHours / 24);
  return {
    analytics: {
      sinceHours,
      totalCalls: Math.round(19 * scale),
      totalInputTokens: Math.round(182_400 * scale),
      totalOutputTokens: Math.round(54_200 * scale),
      totalCostUsd: 0,
      totalCostInr: 0,
      avgLatencyMs: 410,
      p95LatencyMs: 980,
      cacheHitRate: 0.31,
      retryCount: Math.round(2 * scale),
      errorRate: 0.03,
      validationFailureRate: 0.05,
      budgetUtilizationPct: 0,
      byProvider: [{ provider: "mock", model: "mock-v1", calls: Math.round(19 * scale), costUsd: 0 }],
      note: "Demo Mode only ever exercises the deterministic mock provider — these numbers describe mock-call volume and shape, never real production LLM cost or quality.",
    },
  };
}

export function demoReady() {
  return {
    ready: true,
    database: { ok: true, latencyMs: 4 },
    redis: { ok: true, latencyMs: 2 },
    queues: {
      job_ingestion: { waiting: 0, active: 0, delayed: 0, failed: 0 },
      job_extraction: { waiting: 0, active: 0, delayed: 0, failed: 0 },
      resume_parsing: { waiting: 0, active: 0, delayed: 0, failed: 0 },
      document_preparation: { waiting: 0, active: 1, delayed: 0, failed: 0 },
      ai_pipeline: { waiting: 1, active: 0, delayed: 0, failed: 0 },
      browser_automation: { waiting: 0, active: 1, delayed: 0, failed: 0 },
    },
    workerHealth: { tasksByStatus: { pending: 1, running: 2, completed: 41, failed: 1 }, averageProcessingDurationMs: 2300 },
    recentFailures: [],
    recentWorkflowTransitions: getDemoApplications()
      .slice(0, 5)
      .map((a) => ({ applicationId: a.applicationId, reason: `${findDemoJob(a.jobId)?.title} → ${a.state}`, occurredAt: a.lastActivityAt })),
    aiProviders: demoAiHealth().providers,
  };
}

export function demoBrowserTelemetry() {
  const apps = getDemoApplications();
  const inspected = apps.filter((a) => a.matchScore != null);
  return {
    summary: {
      totalEvents: inspected.length * 3,
      byKind: { session_opened: inspected.length, inspection_completed: inspected.length, session_closed: inspected.length },
      avgDurationMs: 2150,
      crashes: 0,
    },
    sessions: inspected.slice(0, 3).map((a, i) => ({
      id: `demo-session-${i}`,
      applicationId: a.applicationId,
      status: i === 0 ? "inspecting" : "closed",
      openedAt: a.lastActivityAt,
      closedAt: i === 0 ? null : a.lastActivityAt,
    })),
  };
}

export function demoReconciliation() {
  return {
    attempts: getDemoApplications()
      .filter((a) => a.state === "UNKNOWN")
      .map((a) => {
        const job = findDemoJob(a.jobId);
        return { id: `demo-attempt-${a.applicationId}`, applicationId: a.applicationId, startedAt: a.lastActivityAt, application: { job: { title: job?.title, company: job?.company } } };
      }),
  };
}
