"use client";
import { AlertTriangle, Globe2, RefreshCw, ScanSearch, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { Job } from "@/lib/types";
import { api, errorText } from "./api";
import { Button, Card, Notice } from "./ui";

type InspectResult = {
  applicationId: string;
  planId: string;
  planVersion: number;
  platform: string;
  fieldCount: number;
  classifiedCount: number;
  missingInformationCount: number;
  validationErrorCount: number;
  ready: boolean;
  transitionedTo?: string;
};

type Plan = {
  id: string;
  version: number;
  platform: string;
  verifiedDestination: string;
  fieldCount: number;
  classifiedCount: number;
  proposedAnswers: { fieldId: string; question: string; category: string; answer: string; source: string; confidence: number; reviewRequired: boolean }[];
  missingInformation: { fieldId: string; question: string }[];
  validationErrors: string[];
  requiredHumanDecisions: string[];
  createdAt: string;
};

/**
 * Phase 5 item 13's "Inspect Application" frontend integration: read-only
 * preview of what the browser automation engine discovered — never an
 * active live-submit control (Phase 5 does not add one; see
 * lib/agent/runner.ts's unchanged approval gate and LIVE_SUBMISSION_ENABLED).
 * "Reinspect" simply calls the same inspection endpoint again, which
 * naturally creates a new, independent ApplicationPlan version.
 */
export function BrowserInspectionPanel({ job }: { job: Job }) {
  const [result, setResult] = useState<InspectResult | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function inspect() {
    setBusy(true);
    setError("");
    try {
      const { result: r } = await api<{ result: InspectResult }>(`/api/jobs/${encodeURIComponent(job.id)}/inspect`, { method: "POST" });
      setResult(r);
      const { plan: p } = await api<{ plan: Plan | null }>(`/api/jobs/${encodeURIComponent(job.id)}/inspect`, { method: "GET" });
      setPlan(p);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScanSearch size={17} className="text-legacy-accent" />
          <h3 className="font-semibold">Application form (browser inspection)</h3>
        </div>
        <Button variant="secondary" onClick={inspect} busy={busy}>
          {result ? (
            <>
              <RefreshCw size={14} /> Reinspect
            </>
          ) : (
            "Inspect application"
          )}
        </Button>
      </div>

      {error && (
        <Notice tone="error">
          <span className="mt-2 block">{error}</span>
        </Notice>
      )}

      {!result && !error && (
        <p className="mt-2 text-sm text-legacy-muted">
          Opens an isolated, read-only browser session against this job&apos;s own apply page, detects the ATS platform, discovers the
          form&apos;s fields and proposes answers for review. It never fills or submits a live form.
        </p>
      )}

      {result && plan && (
        <div className="mt-3 grid gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-legacy-soft px-2.5 py-1 font-medium text-legacy-accent-dark">
              <Globe2 size={12} /> {plan.platform}
            </span>
            <span className="text-legacy-muted">
              {plan.classifiedCount}/{plan.fieldCount} fields classified · plan v{plan.version}
            </span>
            {!result.ready && (
              <span className="inline-flex items-center gap-1 rounded-full bg-legacy-danger-soft px-2.5 py-1 font-medium text-legacy-danger">
                <AlertTriangle size={12} /> needs your input
              </span>
            )}
          </div>

          {plan.proposedAnswers.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Proposed answers</p>
              <ul className="mt-1.5 grid gap-1.5">
                {plan.proposedAnswers.map((a) => (
                  <li key={a.fieldId} className="rounded-lg border border-legacy-line p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-legacy-ink">{a.question}</span>
                      {a.reviewRequired && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                          <ShieldAlert size={11} /> review
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-legacy-muted">{a.answer || "(blank)"}</p>
                    <p className="mt-0.5 text-xs text-legacy-muted">
                      source: {a.source} · confidence {Math.round(a.confidence * 100)}%
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {plan.missingInformation.length > 0 && (
            <Notice tone="warn">
              <span className="mt-1 block font-semibold">Missing information</span>
              <ul className="mt-1 list-disc pl-4">
                {plan.missingInformation.map((m) => (
                  <li key={m.fieldId}>{m.question}</li>
                ))}
              </ul>
            </Notice>
          )}

          {plan.validationErrors.length > 0 && (
            <Notice tone="error">
              <span className="mt-1 block font-semibold">Validation warnings</span>
              <ul className="mt-1 list-disc pl-4">
                {plan.validationErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      )}
    </Card>
  );
}
