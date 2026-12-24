import { DEMO_APPLICATIONS, DEMO_CANDIDATE_EMAIL, DEMO_CANDIDATE_NAME, type DemoApplication } from "./dataset";

/**
 * Mutable, in-memory, browser-tab-local overlay on top of the static demo
 * dataset — lets "Approve simulation" / "Cancel" / "Reconcile" visibly
 * change tracker state inside a demo session without writing to Postgres or
 * touching the real candidate's data in any way. Resets on reload or
 * Reset Demo Data, by design — there is nothing durable to clean up.
 */
let overlay = new Map<string, Partial<DemoApplication>>();

export function getDemoApplications(): DemoApplication[] {
  return DEMO_APPLICATIONS.map((app) => ({ ...app, ...overlay.get(app.applicationId) }));
}

/** Overlay-aware — unlike a lookup straight into DEMO_APPLICATIONS, this reflects patches applied via patchDemoApplication. */
export function findDemoApplication(jobId: string) {
  return getDemoApplications().find((a) => a.jobId === jobId) ?? null;
}

export function patchDemoApplication(applicationId: string, patch: Partial<DemoApplication>) {
  overlay.set(applicationId, { ...overlay.get(applicationId), ...patch });
}

export function resetDemoStore() {
  overlay = new Map();
  profileOverlay = { ...BASE_PROFILE };
  approvedAnswers = BASE_APPROVED_ANSWERS.map((a) => ({ ...a }));
}

type DemoProfile = {
  name: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  preferences: Record<string, unknown>;
};

const BASE_PROFILE: DemoProfile = {
  name: DEMO_CANDIDATE_NAME,
  email: DEMO_CANDIDATE_EMAIL,
  phone: "+1 (555) 017-2231",
  location: "Austin, TX",
  summary: "Backend-leaning full-stack engineer with 5 years of experience building reliable, high-throughput services.",
  preferences: {
    workAuthorization: "Authorized to work in the US",
    requiresSponsorship: "No",
    noticePeriod: "2 weeks",
    currentCompensation: "$135,000",
    expectedCompensation: "$150,000",
    willingToRelocate: "No",
    yearsOfExperience: "5",
    pronouns: "",
    demographics: "",
    extraNotes: "",
  },
};

let profileOverlay: DemoProfile = { ...BASE_PROFILE };

export function getDemoProfile(): DemoProfile {
  return profileOverlay;
}

export function patchDemoProfile(patch: Partial<DemoProfile>) {
  profileOverlay = { ...profileOverlay, ...patch };
}

type DemoApprovedAnswer = { id: string; question: string; answer: string; category: string; companySpecific: boolean; approvedAt: string; revokedAt: string | null };

const BASE_APPROVED_ANSWERS: DemoApprovedAnswer[] = [
  { id: "demo-answer-1", question: "What are your salary expectations?", answer: "$150,000", category: "expected_salary", companySpecific: false, approvedAt: "2026-12-10T00:00:00.000Z", revokedAt: null },
  { id: "demo-answer-2", question: "When can you start?", answer: "Two weeks' notice", category: "availability", companySpecific: false, approvedAt: "2026-12-12T00:00:00.000Z", revokedAt: null },
  { id: "demo-answer-3", question: "Are you authorized to work in this location?", answer: "Yes", category: "work_authorization", companySpecific: false, approvedAt: "2026-12-14T00:00:00.000Z", revokedAt: null },
];

let approvedAnswers: DemoApprovedAnswer[] = BASE_APPROVED_ANSWERS.map((a) => ({ ...a }));

export function getDemoApprovedAnswers() {
  return approvedAnswers.filter((a) => !a.revokedAt);
}

export function revokeDemoApprovedAnswer(id: string) {
  approvedAnswers = approvedAnswers.map((a) => (a.id === id ? { ...a, revokedAt: new Date().toISOString() } : a));
}
