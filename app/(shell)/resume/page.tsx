"use client";

import { Download, FileText, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shell/page-header";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { findDemoJob } from "@/lib/demo/dataset";
import { demoResumeVersions, demoValidation } from "@/lib/demo/details";
import { ChangeDiffBlock, type ResumeChange } from "@/components/resume/change-diff";
import { EvidenceChip } from "@/components/resume/evidence-chip";
import { HighlightedResumeText } from "@/components/resume/highlighted-text";

type ResumeVersion = {
  id: string;
  kind: "original" | "tailored";
  jobTitle?: string;
  company?: string;
  changes?: ResumeChange[];
  coverLetter?: string;
  coverLetterFile?: string;
};

type ClaimCheck = { claim: string; status: string; reason: string; source: "deterministic" | "llm_secondary"; factId?: string };
type ValidationReport = { status: "VERIFIED" | "NEEDS_REVIEW" | "UNSUPPORTED" | "CONTRADICTORY"; checks: ClaimCheck[] };

type Profile = {
  resume: { contact?: { name?: string } } | null;
  resumeText: string;
  originalResumeId: string | null;
};

const VALIDATION_BADGE: Record<ValidationReport["status"], "success" | "warning" | "destructive"> = {
  VERIFIED: "success",
  NEEDS_REVIEW: "warning",
  UNSUPPORTED: "destructive",
  CONTRADICTORY: "destructive",
};

function versionLabel(v: ResumeVersion) {
  if (v.kind === "original") return "Original (master resume)";
  if (v.jobTitle) return `${v.jobTitle}${v.company ? ` — ${v.company}` : ""}`;
  return `Tailored version (${v.id.slice(-8)})`;
}

/** Demo Mode's /api/profile only returns a thin {id, kind, jobTitle, company} per version — pull the full changes/coverLetter straight from the same pure fixture functions the demo router itself uses, no extra round-trip needed. */
function resolveDemoContent(version: ResumeVersion): ResumeVersion {
  if (version.changes || version.coverLetter) return version;
  if (version.kind !== "tailored" || !version.id.startsWith("demo-resume-")) return version;
  const jobId = version.id.replace("demo-resume-", "");
  const job = findDemoJob(jobId);
  if (!job) return version;
  const { version: full } = demoResumeVersions(job);
  return { ...version, changes: full.changes, coverLetter: full.coverLetter };
}

function resolveDemoValidation(version: ResumeVersion): ValidationReport | null {
  if (version.kind !== "tailored" || !version.id.startsWith("demo-resume-")) return null;
  const jobId = version.id.replace("demo-resume-", "");
  const job = findDemoJob(jobId);
  return job ? (demoValidation(job) as ValidationReport) : null;
}

export default function ResumeStudioPage() {
  const apiFetch = useApiFetch();
  const { enabled: demoEnabled, resetCount } = useDemoMode();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState<{ versionId: string; file?: "cover" } | null>(null);
  const [coverDraft, setCoverDraft] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch("/api/profile", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load your profile.");
        const data = await res.json();
        if (cancelled) return;
        setProfile(data.profile);
        setVersions(data.versions ?? []);
        const tailored = (data.versions ?? []).filter((v: ResumeVersion) => v.kind === "tailored");
        setSelectedId(tailored.at(-1)?.id ?? null);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Could not load your profile."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [apiFetch, resetCount]);

  const selected = useMemo(() => {
    const raw = versions.find((v) => v.id === selectedId);
    if (!raw) return null;
    return demoEnabled ? resolveDemoContent(raw) : raw;
  }, [versions, selectedId, demoEnabled]);

  const validation = useMemo(() => (selected && demoEnabled ? resolveDemoValidation(selected) : null), [selected, demoEnabled]);

  useEffect(() => {
    setCoverDraft(selected?.coverLetter ?? "");
  }, [selected?.id, selected?.coverLetter]);

  const tailoredVersions = versions.filter((v) => v.kind === "tailored");

  async function handleUpload(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("resume", file);
      const res = await apiFetch("/api/resume", { method: "POST", body: form });
      if (!res.ok) throw new Error("Upload failed.");
      const data = await res.json();
      setProfile(data.profile);
      setVersions((prev) => [{ id: data.version?.id ?? "original", kind: "original" }, ...prev.filter((v) => v.kind !== "original")]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  if (error && !profile) {
    return (
      <div>
        <PageHeader title="Resume Studio" />
        <ErrorState description={error} onRetry={() => setError(null)} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Resume Studio"
        description="Compare your master resume against every AI-tailored version, with evidence-grounded validation for every claim."
        actions={
          !demoEnabled ? (
            <Button variant="outline" size="sm" asChild busy={uploading}>
              <label className="cursor-pointer">
                <UploadCloud className="h-3.5 w-3.5" aria-hidden />
                Upload resume
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  className="sr-only"
                  onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0])}
                />
              </label>
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : !profile?.resumeText ? (
        <EmptyState
          icon={FileText}
          title="No master resume on file"
          description="Upload a resume to unlock tailoring, matching and evidence-grounded screening answers."
        />
      ) : tailoredVersions.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No tailored versions yet"
          description="Open a job in Job Workspace and generate a tailored resume for it — comparisons will appear here automatically."
          action={
            <Button asChild size="sm">
              <Link href="/jobs">Go to Job Workspace</Link>
            </Button>
          }
        />
      ) : !selected ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Select value={selectedId ?? undefined} onValueChange={setSelectedId}>
              <SelectTrigger className="w-72" aria-label="Tailored resume version">
                <SelectValue placeholder="Choose a tailored version" />
              </SelectTrigger>
              <SelectContent>
                {tailoredVersions.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {versionLabel(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {validation && (
              <Badge variant={VALIDATION_BADGE[validation.status]} className="text-xs">
                Validation: {validation.status.replace("_", " ")}
              </Badge>
            )}
          </div>

          {validation && (validation.status === "UNSUPPORTED" || validation.status === "CONTRADICTORY") && (
            <ErrorState
              className="mb-4"
              title="This tailored version needs review before use"
              description="One or more claims could not be verified against your resume evidence — resolve these before sending this document for review."
            />
          )}

          <Tabs defaultValue="comparison">
            <TabsList>
              <TabsTrigger value="comparison">Comparison</TabsTrigger>
              <TabsTrigger value="cover-letter">Cover letter</TabsTrigger>
              <TabsTrigger value="validation">Validation</TabsTrigger>
            </TabsList>

            <TabsContent value="comparison" className="mt-4">
              <Tabs defaultValue="original" className="lg:hidden">
                <TabsList>
                  <TabsTrigger value="original">Original</TabsTrigger>
                  <TabsTrigger value="tailored">Tailored</TabsTrigger>
                </TabsList>
                <TabsContent value="original">
                  <DocumentPane title="Original resume" versionId={profile.originalResumeId} onPreview={setPreviewOpen}>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{profile.resumeText}</p>
                  </DocumentPane>
                </TabsContent>
                <TabsContent value="tailored">
                  <DocumentPane title={versionLabel(selected!)} versionId={selected!.id} onPreview={setPreviewOpen}>
                    <HighlightedResumeText text={profile.resumeText} changes={selected!.changes ?? []} />
                  </DocumentPane>
                </TabsContent>
              </Tabs>

              <div className="hidden gap-4 lg:grid lg:grid-cols-2">
                <DocumentPane title="Original resume" versionId={profile.originalResumeId} onPreview={setPreviewOpen}>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{profile.resumeText}</p>
                </DocumentPane>
                <DocumentPane title={versionLabel(selected!)} versionId={selected!.id} onPreview={setPreviewOpen}>
                  <HighlightedResumeText text={profile.resumeText} changes={selected!.changes ?? []} />
                </DocumentPane>
              </div>

              <Card className="mt-4">
                <CardHeader>
                  <CardTitle className="text-sm font-medium">Modifications in this version</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {(selected?.changes ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No structured changes were recorded for this version.</p>
                  ) : (
                    selected!.changes!.map((c, i) => <ChangeDiffBlock key={i} change={c} />)
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="cover-letter" className="mt-4">
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-sm font-medium">Cover letter — {versionLabel(selected!)}</CardTitle>
                  {!demoEnabled && selected?.coverLetterFile ? (
                    <Button variant="outline" size="sm" asChild>
                      <a href={`/api/resume/${selected.id}?file=cover&download`}>
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        Download
                      </a>
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" disabled title="Demo Mode does not generate real files">
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      Download
                    </Button>
                  )}
                </CardHeader>
                <CardContent>
                  {selected?.coverLetter == null ? (
                    <p className="text-sm text-muted-foreground">No cover letter was generated for this version.</p>
                  ) : (
                    <>
                      <Textarea value={coverDraft} onChange={(e) => setCoverDraft(e.target.value)} rows={14} className="font-mono text-sm" />
                      <p className="mt-2 text-xs text-muted-foreground">
                        Edits here are local only — regenerate from Job Workspace for a new AI draft. Nothing you type is saved to the server.
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="validation" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-medium">Claim-by-claim validation</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {!validation ? (
                    <p className="text-sm text-muted-foreground">
                      Validation is computed at tailoring time and isn&apos;t persisted per saved version — re-tailor from Job Workspace to see an
                      up-to-date validation report for this resume.
                    </p>
                  ) : (
                    validation.checks.map((check, i) => (
                      <div key={i} className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{check.claim}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{check.reason}</p>
                          <Badge variant="secondary" className="mt-1.5 text-[10px]">
                            {check.source === "llm_secondary" ? "LLM secondary review" : "Deterministic check"}
                          </Badge>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {check.factId && <EvidenceChip factId={check.factId} claim={check.claim} reason={check.reason} />}
                          <Badge variant={VALIDATION_BADGE[check.status as ValidationReport["status"]] ?? "secondary"}>{check.status.replace("_", " ")}</Badge>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}

      <Dialog open={!!previewOpen} onOpenChange={(open) => !open && setPreviewOpen(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Document preview</DialogTitle>
          </DialogHeader>
          {demoEnabled ? (
            <div className="rounded-md border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
              Demo Mode renders documents inline — a real PDF preview is only available outside Demo Mode, backed by GET /api/resume/[versionId].
            </div>
          ) : previewOpen ? (
            <iframe
              title="Resume preview"
              src={`/api/resume/${previewOpen.versionId}${previewOpen.file ? "?file=cover" : ""}`}
              className="h-[70vh] w-full rounded-md border border-border"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DocumentPane({
  title,
  versionId,
  onPreview,
  children,
}: {
  title: string;
  versionId: string | null;
  onPreview: (v: { versionId: string; file?: "cover" }) => void;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <div className="flex gap-1.5">
          {versionId && (
            <Button variant="ghost" size="sm" onClick={() => onPreview({ versionId })}>
              Preview PDF
            </Button>
          )}
          {versionId && (
            <Button variant="ghost" size="sm" asChild>
              <a href={`/api/resume/${versionId}?download`} aria-label={`Download ${title} as PDF`}>
                <Download className="h-3.5 w-3.5" aria-hidden />
              </a>
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="max-h-[560px] overflow-y-auto border-t border-border bg-card pt-4">{children}</CardContent>
    </Card>
  );
}
