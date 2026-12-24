"use client";
import { AlertTriangle, CheckCircle2, Copy, FileSpreadsheet, Link2, Loader2, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import type { ImportRow, Job } from "@/lib/types";
import { api, errorText } from "./api";
import { Button, Notice } from "./ui";

type Mode = "paste" | "csv";
type CsvPreviewRow = { rowNo: number; url: string; valid: boolean; reason?: string };
type ImportResultRow = ImportRow & { job?: Job };

const MAX_ROWS = 10;

const DECISION_TEXT: Record<ImportRow["decision"], string> = {
  accepted: "Added",
  duplicate: "Already imported",
  rejected: "Couldn't import",
};

function DecisionIcon({ decision }: { decision: ImportRow["decision"] }) {
  if (decision === "accepted") return <CheckCircle2 size={15} className="text-legacy-accent" />;
  if (decision === "duplicate") return <Copy size={15} className="text-legacy-warn" />;
  return <XCircle size={15} className="text-legacy-danger" />;
}

export function AddJobsPanel({ onImported }: { onImported: (jobs: Job[]) => void }) {
  const [mode, setMode] = useState<Mode>("paste");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<ImportResultRow[] | null>(null);

  const [csvRows, setCsvRows] = useState<CsvPreviewRow[] | null>(null);
  const [csvFileName, setCsvFileName] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const linesFromText = () =>
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

  const commit = async (urls: string[], source: "paste" | "csv") => {
    if (!urls.length) return;
    if (urls.length > MAX_ROWS) {
      setError(`Import up to ${MAX_ROWS} links at a time — you have ${urls.length}.`);
      return;
    }
    setBusy(true);
    setError("");
    setResults(null);
    try {
      const out = await api<{ rows: ImportResultRow[] }>("/api/jobs/import", { json: { urls, source } });
      setResults(out.rows);
      const jobs = out.rows.map((r) => r.job).filter((j): j is Job => Boolean(j));
      if (jobs.length) onImported(jobs);
      if (source === "paste") setText("");
      if (source === "csv") {
        setCsvRows(null);
        setCsvFileName("");
        if (fileInput.current) fileInput.current.value = "";
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const addPasted = () => void commit(linesFromText(), "paste");

  const onCsvFile = async (file?: File) => {
    if (!file) return;
    setCsvFileName(file.name);
    setError("");
    setResults(null);
    setBusy(true);
    try {
      const text = await file.text();
      const out = await api<{ rows: CsvPreviewRow[] }>("/api/jobs/import/preview", { json: { csv: text } });
      setCsvRows(out.rows);
    } catch (err) {
      setError(errorText(err));
      setCsvRows(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmCsv = () => {
    const urls = (csvRows ?? []).filter((r) => r.valid).map((r) => r.url);
    void commit(urls, "csv");
  };

  const pasteCount = linesFromText().length;
  const validCsvCount = (csvRows ?? []).filter((r) => r.valid).length;

  return (
    <section id="add" className="enter mx-auto max-w-3xl scroll-mt-6 py-10 text-center sm:py-14">
      <p className="text-[11px] font-bold uppercase tracking-[.16em] text-legacy-accent">Add jobs</p>
      <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
        Paste the roles <span className="serif text-[1.08em] text-legacy-muted">you</span> chose.
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-[15px] text-legacy-muted">
        ApplyPilot never searches or discovers jobs on its own. Paste a Greenhouse, Lever or Ashby posting link (or any job page) — up
        to {MAX_ROWS} at a time — and it extracts the details for your review.
      </p>

      <div className="mt-6 flex justify-center gap-2" role="tablist" aria-label="How to add jobs">
        <button
          role="tab"
          aria-selected={mode === "paste"}
          onClick={() => setMode("paste")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${mode === "paste" ? "bg-legacy-ink text-white" : "border border-legacy-line-strong bg-white text-legacy-muted hover:text-legacy-ink"}`}
        >
          <Link2 size={15} /> Paste job URLs
        </button>
        <button
          role="tab"
          aria-selected={mode === "csv"}
          onClick={() => setMode("csv")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${mode === "csv" ? "bg-legacy-ink text-white" : "border border-legacy-line-strong bg-white text-legacy-muted hover:text-legacy-ink"}`}
        >
          <FileSpreadsheet size={15} /> Import CSV
        </button>
      </div>

      {mode === "paste" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addPasted();
          }}
          className="mt-6 rounded-3xl border border-legacy-line-strong bg-white p-4 text-left"
        >
          <label htmlFor="job-urls" className="text-sm font-medium text-legacy-ink">
            One job link per line
          </label>
          <textarea
            id="job-urls"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder={"https://job-boards.greenhouse.io/acme/jobs/1234\nhttps://jobs.lever.co/acme/5678\nhttps://jobs.ashbyhq.com/acme/90ab"}
            className="mt-2 w-full rounded-xl border border-legacy-line-strong bg-legacy-paper px-3 py-2.5 text-sm outline-none focus:border-legacy-accent"
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-legacy-muted">
              {pasteCount} link{pasteCount === 1 ? "" : "s"} {pasteCount > MAX_ROWS && <span className="text-legacy-danger">— over the {MAX_ROWS} limit</span>}
            </span>
            <Button type="submit" busy={busy} disabled={!pasteCount || pasteCount > MAX_ROWS}>
              Add {pasteCount || ""} job{pasteCount === 1 ? "" : "s"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-6 rounded-3xl border border-legacy-line-strong bg-white p-4 text-left">
          <input ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onCsvFile(e.target.files?.[0])} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-legacy-ink">A CSV with a “url” column (or one link per row)</p>
              {csvFileName && <p className="text-xs text-legacy-muted">{csvFileName}</p>}
            </div>
            <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()} busy={busy && !csvRows}>
              Choose file
            </Button>
          </div>

          {csvRows && (
            <div className="mt-4">
              <ul className="max-h-64 divide-y divide-legacy-line overflow-y-auto rounded-xl border border-legacy-line">
                {csvRows.map((r) => (
                  <li key={r.rowNo} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="w-6 shrink-0 text-xs text-legacy-muted">{r.rowNo}.</span>
                    {r.valid ? <CheckCircle2 size={14} className="shrink-0 text-legacy-accent" /> : <AlertTriangle size={14} className="shrink-0 text-legacy-danger" />}
                    <span className="min-w-0 flex-1 truncate">{r.url || <span className="text-legacy-muted">(empty)</span>}</span>
                    {!r.valid && <span className="shrink-0 text-xs text-legacy-danger">{r.reason}</span>}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-legacy-muted">
                  {validCsvCount} of {csvRows.length} row{csvRows.length === 1 ? "" : "s"} will be imported
                </span>
                <Button type="button" busy={busy} disabled={!validCsvCount} onClick={confirmCsv}>
                  Confirm import
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && <div className="mx-auto mt-4 max-w-xl text-left"><Notice tone="error">{error}</Notice></div>}

      {results && (
        <div className="mx-auto mt-5 max-w-xl text-left">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-legacy-muted">Processing status</p>
          <ul className="grid gap-2">
            {results.map((r) => (
              <li key={r.id} className="flex items-start gap-2.5 rounded-xl border border-legacy-line bg-legacy-card px-3 py-2.5 text-sm">
                {busy ? <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin text-legacy-muted" /> : <span className="mt-0.5 shrink-0"><DecisionIcon decision={r.decision} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.job ? `${r.job.title || "Job posting"} — ${r.job.company}` : r.originalUrl}</span>
                  <span className="block truncate text-xs text-legacy-muted">{r.reason || DECISION_TEXT[r.decision]}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
