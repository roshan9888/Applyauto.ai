"use client";
import { AlertTriangle, CheckCircle2, FileCheck2, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import type { Job } from "@/lib/types";
import { api, errorText } from "./api";
import { Button, Card, Notice } from "./ui";

type Review = {
  id: string;
  applicationId: string;
  planVersion: number;
  destination: string;
  finalAnswers: { fieldId: string; question: string; category: string; answer: string }[];
  documentRefs: { kind: string; objectRef: string }[];
  consentSelections: { fieldId: string; question: string; answer: string }[];
  payloadDigest: string;
  createdAt: string;
};

type Approval = { approval: { id: string; mode: string; expiresAt: string; revokedAt: string | null; consumedAt: string | null }; validity: "valid" | "expired" | "revoked" | "consumed" } | null;

type Attempt = { id: string; status: "dispatching" | "unknown" | "confirmed" | "rejected" | "failed"; executionMode: string; reason?: string | null; receiptRef?: string | null };

const MODE_LABEL: Record<string, string> = { simulated: "Simulated (no browser, instant)", synthetic_employer: "Synthetic employer (drives a local test page)" };

/**
 * Phase 6 item 6A's Review Center. Every action here is explicitly simulated
 * or synthetic — there is no live-submission control anywhere in this
 * component, and none of its three modes it could ever request ("simulated",
 * "synthetic_employer") reaches a real employer site (lib/execution/).
 */
export function ReviewCenterPanel({ job }: { job: Job }) {
  const [review, setReview] = useState<Review | null>(null);
  const [approval, setApproval] = useState<Approval>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [mode, setMode] = useState<"simulated" | "synthetic_employer">("simulated");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const data = await api<{ review: Review | null; approval: Approval }>(`/api/jobs/${encodeURIComponent(job.id)}/review`);
    setReview(data.review);
    setApproval(data.approval);
    setLoaded(true);
  }

  async function prepareReview() {
    setBusy(true);
    setError("");
    try {
      const { review: r } = await api<{ review: Review }>(`/api/jobs/${encodeURIComponent(job.id)}/review`, { method: "POST" });
      setReview(r);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!review) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/jobs/${encodeURIComponent(job.id)}/approve`, { json: { reviewId: review.id, payloadDigest: review.payloadDigest, mode } });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!approval) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/jobs/${encodeURIComponent(job.id)}/approve`, { method: "DELETE", json: { approvalId: approval.approval.id } });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function execute() {
    if (!approval) return;
    setBusy(true);
    setError("");
    try {
      const { attempt: a } = await api<{ attempt: Attempt }>(`/api/jobs/${encodeURIComponent(job.id)}/execute`, { json: { approvalId: approval.approval.id } });
      setAttempt(a);
      await load();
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
          <ShieldCheck size={17} className="text-legacy-accent" />
          <h3 className="font-semibold">Review &amp; approval (simulation only)</h3>
        </div>
        {!loaded && (
          <Button variant="secondary" onClick={load} busy={busy}>
            Load review
          </Button>
        )}
      </div>

      <Notice tone="info">
        <span className="mt-1 block">
          Every action in this panel is <strong>simulated or runs against a local synthetic-employer test page</strong> — nothing here ever
          submits a real application. Live submission is permanently disabled.
        </span>
      </Notice>

      {error && (
        <Notice tone="error">
          <span className="mt-2 block">{error}</span>
        </Notice>
      )}

      {loaded && !review && (
        <div className="mt-3">
          <p className="text-sm text-legacy-muted">No review has been prepared yet. Run browser inspection above first, then prepare a review.</p>
          <Button className="mt-2" onClick={prepareReview} busy={busy}>
            <FileCheck2 size={14} /> Prepare review
          </Button>
        </div>
      )}

      {review && (
        <div className="mt-3 grid gap-3">
          <div className="text-xs text-legacy-muted">
            Plan v{review.planVersion} · destination: <span className="font-mono">{review.destination}</span>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Final answers (frozen at review time)</p>
            <ul className="mt-1.5 grid gap-1.5">
              {review.finalAnswers.map((a) => (
                <li key={a.fieldId} className="rounded-lg border border-legacy-line p-2 text-sm">
                  <span className="font-medium text-legacy-ink">{a.question}</span>
                  <p className="mt-0.5 text-legacy-muted">{a.answer || "(blank)"}</p>
                </li>
              ))}
            </ul>
          </div>

          {review.consentSelections.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Consent selections</p>
              <ul className="mt-1.5 list-disc pl-4 text-sm">
                {review.consentSelections.map((c) => (
                  <li key={c.fieldId}>
                    {c.question}: {c.answer}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.documentRefs.length > 0 && (
            <p className="text-xs text-legacy-muted">Documents: {review.documentRefs.map((d) => d.kind).join(", ")}</p>
          )}

          <Button variant="ghost" onClick={prepareReview} busy={busy} className="w-fit">
            Refresh review (after a reinspection or edit)
          </Button>

          {!approval && (
            <div className="rounded-xl border border-legacy-line p-3">
              <p className="text-sm font-medium text-legacy-ink">Approve for execution</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="rounded-xl border border-legacy-line-strong bg-white px-3 py-2 text-sm">
                  <option value="simulated">{MODE_LABEL.simulated}</option>
                  <option value="synthetic_employer">{MODE_LABEL.synthetic_employer}</option>
                </select>
                <Button onClick={approve} busy={busy}>
                  Approve ({mode === "simulated" ? "simulated" : "synthetic employer"})
                </Button>
              </div>
            </div>
          )}

          {approval && (
            <div className="rounded-xl border border-legacy-line p-3">
              <p className="flex items-center gap-2 text-sm font-medium text-legacy-ink">
                {approval.validity === "valid" ? <CheckCircle2 size={14} className="text-legacy-accent" /> : <XCircle size={14} className="text-legacy-danger" />}
                Approval {approval.validity} — {MODE_LABEL[approval.approval.mode] ?? approval.approval.mode}
              </p>
              <p className="mt-1 text-xs text-legacy-muted">Expires {new Date(approval.approval.expiresAt).toLocaleString()}</p>
              {approval.validity === "valid" && (
                <div className="mt-2 flex gap-2">
                  <Button onClick={execute} busy={busy}>
                    Execute (simulate submission)
                  </Button>
                  <Button variant="danger" onClick={revoke} busy={busy}>
                    Revoke
                  </Button>
                </div>
              )}
            </div>
          )}

          {attempt && (
            <Notice tone={attempt.status === "confirmed" ? "info" : attempt.status === "unknown" ? "warn" : "error"}>
              <span className="mt-1 flex items-center gap-2 font-semibold">
                {attempt.status === "confirmed" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                Simulated execution result: {attempt.status}
              </span>
              {attempt.reason && <span className="mt-1 block">{attempt.reason}</span>}
              {attempt.receiptRef && <span className="mt-1 block font-mono text-xs">receipt: {attempt.receiptRef}</span>}
              {attempt.status === "unknown" && <span className="mt-1 block">This needs reconciliation before any further attempt — see the application tracker.</span>}
            </Notice>
          )}
        </div>
      )}
    </Card>
  );
}
