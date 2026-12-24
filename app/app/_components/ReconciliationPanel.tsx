"use client";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Button, Card, Eyebrow, Notice } from "./ui";

type PendingAttempt = { id: string; applicationId: string; startedAt: string; application: { job: { title: string; company: string } } };

/**
 * Phase 6 item 6F's human-facing reconciliation queue — every UNKNOWN
 * execution attempt, each requiring a deliberate, evidence-backed human
 * verdict (never an automatic retry). Hidden entirely when empty, since an
 * empty queue is the expected steady state.
 */
export function ReconciliationPanel() {
  const [attempts, setAttempts] = useState<PendingAttempt[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ attempts: PendingAttempt[] }>("/api/reconciliation");
      setAttempts(data.attempts);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function resolve(attempt: PendingAttempt, outcome: "confirmed" | "non_delivery" | "failed") {
    const notes = window.prompt(`Notes for resolving this as "${outcome}" (what evidence confirms this?):`) ?? "";
    setBusyId(attempt.id);
    try {
      await api(`/api/reconciliation/${encodeURIComponent(attempt.id)}`, { json: { outcome, notes } });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  if (attempts.length === 0) return null;

  return (
    <Card className="mt-6">
      <Eyebrow>Needs your attention</Eyebrow>
      <h2 className="mt-1 text-xl font-semibold tracking-tight">Reconciliation queue</h2>
      <Notice tone="warn">
        <span className="mt-1 block">
          These simulated executions produced an uncertain outcome — no confirmation evidence, a timeout, or ambiguous text. They are never
          retried automatically. Resolve each with verified evidence before a fresh approval can be granted.
        </span>
      </Notice>
      {error && (
        <Notice tone="error">
          <span className="mt-2 block">{error}</span>
        </Notice>
      )}
      <ul className="mt-3 divide-y divide-legacy-line">
        {attempts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{a.application.job.title}</span>
              <span className="text-sm text-legacy-muted">
                {a.application.job.company} · started {new Date(a.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              </span>
            </span>
            <Button variant="secondary" busy={busyId === a.id} onClick={() => resolve(a, "confirmed")}>
              Confirm receipt
            </Button>
            <Button variant="secondary" busy={busyId === a.id} onClick={() => resolve(a, "non_delivery")}>
              Verified non-delivery
            </Button>
            <Button variant="danger" busy={busyId === a.id} onClick={() => resolve(a, "failed")}>
              Mark failed
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
