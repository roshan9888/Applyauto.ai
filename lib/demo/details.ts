import { DEMO_JOBS, type DemoJob } from "./dataset";
import { findDemoApplication } from "./store";

const SKILLS = ["TypeScript", "Node.js", "PostgreSQL", "React", "Distributed systems", "CI/CD", "GraphQL", "AWS", "Python", "Kubernetes"];

export function demoMatchResult(job: DemoJob) {
  const app = findDemoApplication(job.id);
  const score = app?.matchScore ?? 50;
  const idx = DEMO_JOBS.indexOf(job);
  const matched = SKILLS.slice(idx % 4, (idx % 4) + 5);
  const missing = SKILLS.filter((s) => !matched.includes(s)).slice(0, 2);
  return {
    score,
    confidence: score >= 80 ? "high" : score >= 60 ? "medium" : "low",
    components: [
      { key: "required_skills", label: "Required skills", score: Math.min(100, score + 6), weight: 0.35, detail: `${matched.length} of ${matched.length + missing.length} required skills found in your resume.` },
      { key: "experience", label: "Experience relevance", score: Math.max(0, score - 4), weight: 0.25, detail: "Prior role seniority and domain overlap with this posting." },
      { key: "preferred_skills", label: "Preferred skills", score: Math.max(0, score - 10), weight: 0.15, detail: "Nice-to-have skills mentioned in the posting." },
      { key: "projects", label: "Project relevance", score: Math.min(100, score + 2), weight: 0.15, detail: "Overlap between your project history and this role's responsibilities." },
      { key: "education", label: "Education fit", score: 90, weight: 0.05, detail: "Degree/field alignment, where specified." },
      { key: "location", label: "Location / work mode", score: job.location.startsWith("Remote") ? 100 : 70, weight: 0.05, detail: job.location },
    ],
    matchedRequirements: matched,
    missingRequirements: missing,
    transferableSkills: SKILLS.slice((idx + 2) % 6, (idx + 2) % 6 + 2),
    experienceGaps: missing.length > 0 ? [`Limited demonstrated experience with ${missing[0]} in your current resume.`] : [],
    eligibilityConcerns: idx % 7 === 0 ? ["This posting requires work authorization you have not yet confirmed in your profile."] : [],
    eligibilityStatus: idx % 7 === 0 ? "needs_confirmation" : "clear",
    evidence: matched.map((m) => ({
      requirement: m,
      items: [{ factId: `demo-fact-${m.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, text: `Used ${m} across 2+ roles in your resume.`, source: "resume" }],
    })),
    explanation: `This score is a deterministic, weighted combination of skill overlap, experience relevance and eligibility — never an LLM judgment call, and never the same number an employer's own ATS would show.`,
  };
}

export function demoValidation(job: DemoJob) {
  const idx = DEMO_JOBS.indexOf(job);
  const status = idx % 9 === 0 ? "NEEDS_REVIEW" : "VERIFIED";
  return {
    status,
    checks: [
      { claim: "5 years of backend engineering experience", status: "VERIFIED", reason: "Matches resume work history dates.", source: "deterministic", factId: "demo-fact-experience" },
      { claim: "Led a team of 4 engineers", status: status === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : "VERIFIED", reason: "Partially supported — resume mentions mentoring, not formal team lead title.", source: "llm_secondary" },
    ],
  };
}

export function demoResumeVersions(job: DemoJob) {
  return {
    version: {
      id: `demo-resume-${job.id}`,
      kind: "tailored",
      changes: [
        { section: "Summary", before: "Backend engineer with 5 years of experience.", after: `Backend engineer with 5 years of experience building reliable, high-throughput services — a strong fit for ${job.company}'s ${job.title} role.` },
        { section: "Skills", before: "TypeScript, Node.js, PostgreSQL", after: "TypeScript, Node.js, PostgreSQL, Distributed systems, CI/CD" },
      ],
      coverLetter: `Dear ${job.company} hiring team,\n\nI'm excited to apply for the ${job.title} role. My background in backend systems and distributed infrastructure lines up closely with what you've described, and I'd welcome the chance to bring that experience to your team.\n\nBest,\nJordan Rivera`,
    },
    gaps: [],
  };
}

export function demoInspectionPlan(job: DemoJob) {
  const idx = DEMO_JOBS.indexOf(job);
  const fieldCount = 14 + (idx % 5);
  const missingCount = idx % 4 === 0 ? 2 : idx % 3 === 0 ? 1 : 0;
  const categories = ["full_name", "email", "phone", "resume_upload", "cover_letter_upload", "years_experience", "expected_salary", "work_authorization", "notice_period", "linkedin_url"];
  return {
    id: `demo-plan-${job.id}`,
    version: 1,
    platform: job.source,
    verifiedDestination: job.applyUrl,
    fieldCount,
    classifiedCount: fieldCount - missingCount,
    proposedAnswers: categories.map((category, i) => ({
      fieldId: `field-${i}`,
      question: category.replace(/_/g, " "),
      category,
      answer: category === "full_name" ? "Jordan Rivera" : category === "email" ? "jordan.rivera@example.com" : category === "expected_salary" ? "$150,000" : "—",
      source: "profile_field",
      evidenceFactIds: [],
      confidence: 0.92,
      validationResult: "ok",
      reviewRequired: category === "work_authorization",
    })),
    missingInformation: missingCount > 0 ? [{ fieldId: "field-9", question: "Do you require visa sponsorship?", category: "sponsorship", reason: "Not present in your candidate profile." }] : [],
    validationErrors: [],
    requiredHumanDecisions: missingCount > 0 ? ["Confirm sponsorship requirement before this application can be reviewed."] : [],
    createdAt: job.fetchedAt,
  };
}

export function demoReview(job: DemoJob) {
  const app = findDemoApplication(job.id);
  if (!app || !["READY_FOR_REVIEW", "APPROVED", "SUBMITTING", "SUBMITTED", "UNKNOWN", "FAILED"].includes(app.state)) {
    return { review: null, approval: null };
  }
  const plan = demoInspectionPlan(job);
  return {
    review: {
      id: `demo-review-${job.id}`,
      applicationId: app.applicationId,
      planVersion: plan.version,
      destination: job.applyUrl,
      finalAnswers: plan.proposedAnswers.map((a) => ({ fieldId: a.fieldId, question: a.question, category: a.category, answer: a.answer })),
      documentRefs: [{ kind: "resume", objectRef: `demo-resume-${job.id}` }, { kind: "cover_letter", objectRef: `demo-cover-${job.id}` }],
      consentSelections: [{ fieldId: "field-consent", question: "I consent to this application being submitted.", answer: "yes" }],
      payloadDigest: `demo-digest-${job.id}`,
      createdAt: app.reviewedAt ?? job.fetchedAt,
    },
    approval:
      app.approvalStatus && app.executionMode
        ? {
            approval: { id: `demo-approval-${job.id}`, mode: app.executionMode, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), revokedAt: app.approvalStatus === "revoked" ? app.reviewedAt : null, consumedAt: app.approvalStatus === "consumed" ? app.reviewedAt : null },
            validity: app.approvalStatus === "consumed" ? "consumed" : app.approvalStatus === "revoked" ? "revoked" : "valid",
          }
        : null,
  };
}
