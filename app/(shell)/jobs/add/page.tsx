"use client";

import { AlertCircle, CheckCircle2, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { PageHeader } from "@/components/shell/page-header";
import { CsvDropZone } from "@/components/jobs/csv-drop-zone";

const MAX_PER_REQUEST = 10;

type PreviewRow = { rowNo: number; url: string; valid: boolean; reason?: string; include: boolean };
type ImportedRow = { rowNo: number; url: string; decision: "accepted" | "duplicate" | "rejected"; reason?: string; jobId?: string };

export default function AddJobsPage() {
  const apiFetch = useApiFetch();
  const [quickUrl, setQuickUrl] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [previewRows, setPreviewRows] = useState<PreviewRow[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [imported, setImported] = useState<ImportedRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const combinedText = useMemo(() => [quickUrl, bulkText].filter(Boolean).join("\n"), [quickUrl, bulkText]);
  const includedCount = previewRows?.filter((r) => r.include && r.valid).length ?? 0;

  async function handlePreview() {
    if (!combinedText.trim()) return;
    setError(null);
    setPreviewing(true);
    setImported(null);
    try {
      const res = await apiFetch("/api/jobs/import/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: combinedText }) });
      if (!res.ok) throw new Error("Could not preview these URLs.");
      const data = await res.json();
      setPreviewRows((data.rows ?? []).map((r: Omit<PreviewRow, "include">) => ({ ...r, include: r.valid })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not preview these URLs.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleImport() {
    if (!previewRows) return;
    const urls = previewRows.filter((r) => r.include && r.valid).map((r) => r.url);
    if (urls.length === 0) return;
    setError(null);
    setImporting(true);
    setImportProgress(0);
    const results: ImportedRow[] = [];
    try {
      const batches: string[][] = [];
      for (let i = 0; i < urls.length; i += MAX_PER_REQUEST) batches.push(urls.slice(i, i + MAX_PER_REQUEST));
      for (const [index, batch] of batches.entries()) {
        const res = await apiFetch("/api/jobs/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ urls: batch, source: "paste" }) });
        if (!res.ok) throw new Error("Import failed partway through — some batches may not have been submitted.");
        const data = await res.json();
        results.push(...(data.rows ?? []));
        setImportProgress(Math.round(((index + 1) / batches.length) * 100));
      }
      setImported(results);
      setPreviewRows(null);
      setQuickUrl("");
      setBulkText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
      setImported(results.length > 0 ? results : null);
    } finally {
      setImporting(false);
    }
  }

  function clearBatch() {
    setPreviewRows(null);
    setQuickUrl("");
    setBulkText("");
    setImported(null);
    setError(null);
  }

  function toggleRow(rowNo: number) {
    setPreviewRows((rows) => rows?.map((r) => (r.rowNo === rowNo ? { ...r, include: !r.include } : r)) ?? null);
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Add Jobs" description="Paste job URLs or import a CSV — the only way a job enters ApplyPilot. Nothing is discovered automatically." />

      {!previewRows && !imported && (
        <Card>
          <CardContent className="space-y-4 p-5">
            <Tabs defaultValue="paste">
              <TabsList>
                <TabsTrigger value="paste">Paste URLs</TabsTrigger>
                <TabsTrigger value="csv">Upload CSV</TabsTrigger>
              </TabsList>
              <TabsContent value="paste" className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">Quick add one URL</label>
                  <Input value={quickUrl} onChange={(e) => setQuickUrl(e.target.value)} placeholder="https://boards.greenhouse.io/example/jobs/12345" />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium">Or paste many, one per line</label>
                  <Textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} rows={6} placeholder={"https://jobs.lever.co/example/abc\nhttps://jobs.ashbyhq.com/example/def"} />
                </div>
              </TabsContent>
              <TabsContent value="csv">
                <CsvDropZone onFile={(text) => setBulkText(text)} />
                {bulkText && <p className="mt-2 text-xs text-muted-foreground">File loaded — {bulkText.split("\n").filter(Boolean).length} row(s) ready to preview.</p>}
              </TabsContent>
            </Tabs>

            <div className="flex items-center justify-between border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">Batches larger than {MAX_PER_REQUEST} are split automatically — each request is capped server-side.</p>
              <Button size="sm" onClick={handlePreview} busy={previewing} disabled={!combinedText.trim()}>
                Preview
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive-text">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </div>
      )}

      {previewRows && (
        <Card className="mt-4">
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Preview — {previewRows.length} row(s), {includedCount} will be imported</p>
              <Button variant="ghost" size="sm" onClick={clearBatch}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Clear
              </Button>
            </div>
            <ul className="divide-y divide-border rounded-md border border-border">
              {previewRows.map((row) => (
                <li key={row.rowNo} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={row.include}
                    disabled={!row.valid}
                    onChange={() => toggleRow(row.rowNo)}
                    className="h-4 w-4 rounded-sm border-input"
                    aria-label={`Include row ${row.rowNo}`}
                  />
                  {row.valid ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden /> : <XCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />}
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{row.url}</span>
                  {row.reason && <span className="shrink-0 text-xs text-muted-foreground">{row.reason}</span>}
                </li>
              ))}
            </ul>

            {importing && <Progress value={importProgress} aria-label={`Importing jobs: ${Math.round(importProgress)}%`} />}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={clearBatch} disabled={importing}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleImport} busy={importing} disabled={includedCount === 0}>
                Import {includedCount} job{includedCount === 1 ? "" : "s"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {imported && (
        <Card className="mt-4">
          <CardContent className="space-y-3 p-5">
            <p className="text-sm font-medium">Import complete — {imported.filter((r) => r.decision === "accepted").length} accepted</p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {imported.map((row) => (
                <li key={row.rowNo} className="flex items-center gap-3 px-3 py-2 text-sm">
                  {row.decision === "accepted" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
                  ) : row.decision === "duplicate" ? (
                    <AlertCircle className="h-4 w-4 shrink-0 text-warning" aria-hidden />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{row.url}</span>
                  {row.decision === "accepted" && row.jobId ? (
                    <Button asChild variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs">
                      <Link href={`/jobs/${row.jobId}`}>View job</Link>
                    </Button>
                  ) : (
                    <span className="shrink-0 text-xs capitalize text-muted-foreground">{row.reason ?? row.decision}</span>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={clearBatch}>
                Add more jobs
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
