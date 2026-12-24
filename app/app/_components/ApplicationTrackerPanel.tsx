"use client";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Button, Card, Eyebrow, Notice } from "./ui";

type TrackerItem = {
  applicationId: string;
  jobId: string;
  company: string;
  title: string;
  state: string;
  matchScore: number | null;
  preparedAt: string;
  reviewedAt: string | null;
  approvalStatus: string | null;
  executionMode: string | null;
  confirmationStatus: string | null;
  lastActivityAt: string;
  errorReason: string | null;
};

const STATE_TONE: Record<string, string> = {
  READY_FOR_REVIEW: "bg-legacy-soft text-legacy-accent-dark",
  NEEDS_INPUT: "bg-legacy-warn-soft text-legacy-warn",
  APPROVED: "bg-legacy-soft text-legacy-accent-dark",
  SUBMITTING: "bg-legacy-warn-soft text-legacy-warn",
  SUBMITTED: "bg-legacy-accent text-white",
  UNKNOWN: "bg-legacy-danger-soft text-legacy-danger",
  FAILED: "bg-legacy-danger-soft text-legacy-danger",
  CANCELLED: "bg-legacy-paper text-legacy-muted",
  SKIPPED: "bg-legacy-paper text-legacy-muted",
};

/**
 * Phase 6 item 6G's application tracker — a functional listing, not a
 * visual redesign (left for Phase 7). `executionMode` always reads
 * "simulated"/"synthetic_employer" or is blank; there is no code path that
 * can ever populate it with "live" (lib/approval/service.ts refuses to
 * grant that mode at all), so simulated and real records can never be
 * confused here by construction.
 */
export function ApplicationTrackerPanel() {
  const [items, setItems] = useState<TrackerItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  const [sort, setSort] = useState("updatedAt");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const pageSize = 20;

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
      if (search) params.set("search", search);
      if (state) params.set("state", state);
      const data = await api<{ items: TrackerItem[]; total: number }>(`/api/tracker?${params.toString()}`);
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(errorText(err));
    }
  }, [page, search, state, sort]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function cancel(item: TrackerItem) {
    setBusyId(item.applicationId);
    try {
      await api(`/api/jobs/${encodeURIComponent(item.jobId)}/cancel`, { json: { reason: "cancelled from the tracker" } });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card id="tracker" className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Eyebrow>Tracker</Eyebrow>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">Application tracker</h2>
        </div>
        <p className="text-sm text-legacy-muted">{total} application{total === 1 ? "" : "s"}</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Search company or title"
          className="rounded-xl border border-legacy-line-strong bg-white px-3 py-2 text-sm"
        />
        <select
          value={state}
          onChange={(e) => {
            setPage(1);
            setState(e.target.value);
          }}
          className="rounded-xl border border-legacy-line-strong bg-white px-3 py-2 text-sm"
        >
          <option value="">All states</option>
          {Object.keys(STATE_TONE).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-xl border border-legacy-line-strong bg-white px-3 py-2 text-sm">
          <option value="updatedAt">Last activity</option>
          <option value="createdAt">Prepared date</option>
          <option value="matchScore">Match score</option>
        </select>
      </div>

      {error && (
        <Notice tone="error">
          <span className="mt-2 block">{error}</span>
        </Notice>
      )}

      {items.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-legacy-paper px-4 py-6 text-center text-sm text-legacy-muted">No applications match these filters.</p>
      ) : (
        <ul className="mt-4 divide-y divide-legacy-line">
          {items.map((item) => (
            <li key={item.applicationId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.title}</span>
                <span className="text-sm text-legacy-muted">{item.company}</span>
              </span>
              {item.matchScore !== null && <span className="text-xs text-legacy-muted">match {item.matchScore}%</span>}
              {item.executionMode && <span className="text-xs text-legacy-muted">{item.executionMode === "simulated" ? "simulated" : "synthetic employer"}</span>}
              {item.confirmationStatus && <span className="text-xs text-legacy-muted">outcome: {item.confirmationStatus}</span>}
              <span className="text-xs text-legacy-muted">{new Date(item.lastActivityAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATE_TONE[item.state] ?? "bg-legacy-paper text-legacy-muted"}`}>{item.state}</span>
              {!["CANCELLED", "SUBMITTED", "SKIPPED"].includes(item.state) && (
                <Button variant="ghost" onClick={() => cancel(item)} busy={busyId === item.applicationId} className="text-xs">
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center justify-between">
        <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
          Previous
        </Button>
        <span className="text-sm text-legacy-muted">
          Page {page} of {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <Button variant="secondary" disabled={page * pageSize >= total} onClick={() => setPage((p) => p + 1)}>
          Next
        </Button>
      </div>
    </Card>
  );
}
