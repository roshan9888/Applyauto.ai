/**
 * Phase 7 Demo Mode — a fully synthetic, deterministic dataset for portfolio
 * demonstration. This never touches Postgres/Redis, never calls a real LLM
 * provider, and never contacts a real employer: it's a static, in-memory
 * stand-in for the exact API response shapes documented in docs/UI_AUDIT.md
 * §3, consumed only through lib/demo/router.ts's demoFetch(). See
 * docs/DEMO_MODE.md for the full design rationale.
 */

export const DEMO_CANDIDATE_NAME = "Jordan Rivera";
export const DEMO_CANDIDATE_EMAIL = "jordan.rivera@example.com";

type WorkflowState =
  | "IMPORTED"
  | "QUEUED"
  | "PROCESSING"
  | "ANALYZED"
  | "NEEDS_INPUT"
  | "DOCUMENTS_READY"
  | "READY_FOR_REVIEW"
  | "APPROVED"
  | "SUBMITTING"
  | "SUBMITTED"
  | "UNKNOWN"
  | "FAILED"
  | "SKIPPED"
  | "CANCELLED";

type AtsPlatform = "greenhouse" | "lever" | "ashby" | "workday" | "smartrecruiters" | "generic";
type ExecutionMode = "simulated" | "synthetic_employer" | "live";

export type DemoJob = {
  id: string;
  title: string;
  company: string;
  location: string;
  source: AtsPlatform;
  url: string;
  applyUrl: string;
  description: string;
  employmentType: string;
  seniority: string;
  postedAt: string;
  fetchedAt: string;
};

export type DemoApplication = {
  applicationId: string;
  jobId: string;
  state: WorkflowState;
  matchScore: number | null;
  preparedAt: string | null;
  reviewedAt: string | null;
  approvalStatus: "consumed" | "revoked" | "active" | null;
  executionMode: ExecutionMode | null;
  confirmationStatus: "dispatching" | "unknown" | "confirmed" | "rejected" | "failed" | null;
  lastActivityAt: string;
  errorReason: string | null;
};

// Deterministic pseudo-random — same seed always produces the same dataset,
// satisfying 7O's "deterministic synthetic data" requirement.
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);
function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)];
}
function daysAgo(n: number) {
  const d = new Date("2026-12-24T12:00:00.000Z");
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

const COMPANIES: { name: string; platform: AtsPlatform }[] = [
  { name: "Northwind Analytics", platform: "greenhouse" },
  { name: "Cascade Robotics", platform: "lever" },
  { name: "Brightfield Health", platform: "ashby" },
  { name: "Lumen Logistics", platform: "workday" },
  { name: "Driftwood Studios", platform: "smartrecruiters" },
  { name: "Pinecone Systems", platform: "greenhouse" },
  { name: "Harbor Point Capital", platform: "lever" },
  { name: "Glacier Data Co.", platform: "ashby" },
  { name: "Redwood Climate", platform: "generic" },
  { name: "Solstice Security", platform: "greenhouse" },
  { name: "Anchorpoint Media", platform: "lever" },
  { name: "Fieldstone Robotics", platform: "ashby" },
  { name: "Tidewater Devices", platform: "workday" },
  { name: "Meridian Freight", platform: "smartrecruiters" },
  { name: "Crescent Biotech", platform: "greenhouse" },
  { name: "Ironwood Cloud", platform: "lever" },
  { name: "Westfall Energy", platform: "generic" },
  { name: "Bluepeak Networks", platform: "ashby" },
  { name: "Orchard Payments", platform: "greenhouse" },
  { name: "Summit Materials Lab", platform: "lever" },
];

const TITLES = [
  "Senior Backend Engineer",
  "Full-Stack Software Engineer",
  "Platform Engineer",
  "Frontend Engineer, Web Platform",
  "Senior Data Engineer",
  "Machine Learning Engineer",
  "DevOps Engineer",
  "Staff Software Engineer",
  "Software Engineer, Infrastructure",
  "Backend Engineer, Payments",
];

const LOCATIONS = ["Remote (US)", "New York, NY", "Austin, TX", "Seattle, WA", "Remote (Global)", "Denver, CO"];

const DESCRIPTION_TEMPLATE = (title: string, company: string) =>
  `${company} is hiring a ${title} to help build and scale our core platform. ` +
  "You'll work closely with product and design, own services end-to-end, and mentor other engineers. " +
  "We're looking for strong TypeScript/Node or Python experience, comfort with distributed systems, and a track record of shipping reliable software.";

export const DEMO_JOBS: DemoJob[] = COMPANIES.map((c, i) => {
  const title = TITLES[i % TITLES.length];
  const id = `demo-job-${String(i + 1).padStart(2, "0")}`;
  return {
    id,
    title,
    company: c.name,
    location: pick(LOCATIONS),
    source: c.platform,
    url: `https://example-ats.invalid/${c.platform}/${id}`,
    applyUrl: `https://example-ats.invalid/${c.platform}/${id}/apply`,
    description: DESCRIPTION_TEMPLATE(title, c.name),
    employmentType: "Full-time",
    seniority: i % 3 === 0 ? "Senior" : i % 3 === 1 ? "Mid-level" : "Staff",
    postedAt: daysAgo(20 - (i % 15)),
    fetchedAt: daysAgo(20 - (i % 15)),
  };
});

// A hand-chosen, varied spread of workflow states across the 20 jobs so every
// kanban column, tracker filter and dashboard chart has real-looking data.
const STATE_PLAN: { state: WorkflowState; score: number | null; approval: DemoApplication["approvalStatus"]; mode: ExecutionMode | null; confirmation: DemoApplication["confirmationStatus"]; error: string | null }[] = [
  { state: "SUBMITTED", score: 88, approval: "consumed", mode: "synthetic_employer", confirmation: "confirmed", error: null },
  { state: "SUBMITTED", score: 91, approval: "consumed", mode: "simulated", confirmation: "confirmed", error: null },
  { state: "SUBMITTED", score: 76, approval: "consumed", mode: "synthetic_employer", confirmation: "confirmed", error: null },
  { state: "APPROVED", score: 82, approval: "active", mode: "simulated", confirmation: null, error: null },
  { state: "READY_FOR_REVIEW", score: 79, approval: null, mode: null, confirmation: null, error: null },
  { state: "READY_FOR_REVIEW", score: 85, approval: null, mode: null, confirmation: null, error: null },
  { state: "READY_FOR_REVIEW", score: 68, approval: null, mode: null, confirmation: null, error: null },
  { state: "NEEDS_INPUT", score: 71, approval: null, mode: null, confirmation: null, error: null },
  { state: "NEEDS_INPUT", score: 58, approval: null, mode: null, confirmation: null, error: null },
  { state: "DOCUMENTS_READY", score: 74, approval: null, mode: null, confirmation: null, error: null },
  { state: "ANALYZED", score: 63, approval: null, mode: null, confirmation: null, error: null },
  { state: "PROCESSING", score: null, approval: null, mode: null, confirmation: null, error: null },
  { state: "QUEUED", score: null, approval: null, mode: null, confirmation: null, error: null },
  { state: "IMPORTED", score: null, approval: null, mode: null, confirmation: null, error: null },
  { state: "UNKNOWN", score: 80, approval: "consumed", mode: "synthetic_employer", confirmation: "unknown", error: null },
  { state: "FAILED", score: 69, approval: "revoked", mode: "simulated", confirmation: "failed", error: "Synthetic employer fixture returned a validation-error banner." },
  { state: "CANCELLED", score: 45, approval: null, mode: null, confirmation: null, error: null },
  { state: "SKIPPED", score: null, approval: null, mode: null, confirmation: null, error: null },
  { state: "READY_FOR_REVIEW", score: 93, approval: null, mode: null, confirmation: null, error: null },
  { state: "NEEDS_INPUT", score: 66, approval: null, mode: null, confirmation: null, error: null },
];

export const DEMO_APPLICATIONS: DemoApplication[] = DEMO_JOBS.map((job, i) => {
  const plan = STATE_PLAN[i];
  // Linear spread across the full 18-day window (not clamped at 0) so activity
  // doesn't pile up on "today" once i exceeds the old 14-day cap — a flat line
  // in the Overview dashboard's "activity over time" chart otherwise.
  const daysBack = Math.round(((DEMO_JOBS.length - 1 - i) / (DEMO_JOBS.length - 1)) * 18);
  const lastActivity = daysAgo(daysBack);
  return {
    applicationId: `demo-app-${String(i + 1).padStart(2, "0")}`,
    jobId: job.id,
    state: plan.state,
    matchScore: plan.score,
    preparedAt: plan.score != null ? daysAgo(daysBack) : null,
    reviewedAt: ["APPROVED", "SUBMITTING", "SUBMITTED", "UNKNOWN", "FAILED"].includes(plan.state) ? daysAgo(Math.max(0, daysBack - 1)) : null,
    approvalStatus: plan.approval,
    executionMode: plan.mode,
    confirmationStatus: plan.confirmation,
    lastActivityAt: lastActivity,
    errorReason: plan.error,
  };
});

export function findDemoJob(jobId: string) {
  return DEMO_JOBS.find((j) => j.id === jobId) ?? null;
}
