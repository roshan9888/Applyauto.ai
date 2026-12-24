"use client";

import { ArrowUpRight, Briefcase, MapPin } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkflowStateBadge } from "@/components/ui/status-badge";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";
import { InspectionPanel, type InspectionPlan } from "./inspection-panel";
import { MatchBreakdown, type MatchEngineResult } from "./match-breakdown";
import { ScreeningPreviewTable, type ScreeningAnswer } from "./screening-preview-table";
import { TailorSummaryCard } from "./tailor-summary-card";

type Job = {
  id: string;
  title: string;
  company: string;
  location?: string;
  url: string;
  applyUrl?: string;
  description?: string;
  employmentType?: string;
  seniority?: string;
  postedAt?: string;
};

type WorkflowState = import("@prisma/client").WorkflowState;

export function JobDetailView({ jobId }: { jobId: string }) {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();

  const [job, setJob] = useState<Job | null>(null);
  const [jobState, setJobState] = useState<WorkflowState | null>(null);
  const [match, setMatch] = useState<MatchEngineResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [matchLoading, setMatchLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tailor, setTailor] = useState<{ gaps: string[]; validation: { status: string } } | null>(null);
  const [tailorLoading, setTailorLoading] = useState(false);

  const [screening, setScreening] = useState<ScreeningAnswer[] | null>(null);
  const [screeningLoading, setScreeningLoading] = useState(false);

  const [plan, setPlan] = useState<InspectionPlan | null>(null);
  const [inspecting, setInspecting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setNotFound(false);
      try {
        const res = await apiFetch(`/api/jobs/${jobId}`, { cache: "no-store" });
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error("Could not load this job.");
        const data = await res.json();
        if (cancelled) return;
        setJob(data.job);

        const trackerRes = await apiFetch(`/api/tracker?pageSize=200`, { cache: "no-store" });
        if (trackerRes.ok) {
          const trackerData = await trackerRes.json();
          const row = (trackerData.items ?? []).find((i: { jobId: string }) => i.jobId === jobId);
          setJobState(row?.state ?? null);
        }

        setMatchLoading(true);
        const matchRes = await apiFetch(`/api/jobs/${jobId}/match`, { method: "POST" });
        if (matchRes.ok) {
          const matchData = await matchRes.json();
          if (!cancelled) setMatch(matchData.match);
        }

        const inspectRes = await apiFetch(`/api/jobs/${jobId}/inspect`, { cache: "no-store" });
        if (inspectRes.ok) {
          const inspectData = await inspectRes.json();
          if (!cancelled) setPlan(inspectData.plan ?? null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load this job.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setMatchLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, jobId, resetCount]);

  async function generateTailoredDraft() {
    setTailorLoading(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/tailor`, { method: "POST" });
      if (!res.ok) throw new Error("Tailoring failed.");
      const data = await res.json();
      setTailor({ gaps: data.gaps ?? [], validation: data.validation });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tailoring failed.");
    } finally {
      setTailorLoading(false);
    }
  }

  async function loadScreening() {
    if (screening || screeningLoading) return;
    setScreeningLoading(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/screening`, { method: "POST" });
      if (!res.ok) throw new Error("Could not load screening preview.");
      const data = await res.json();
      setScreening(data.answers ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load screening preview.");
    } finally {
      setScreeningLoading(false);
    }
  }

  async function runInspection() {
    setInspecting(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/inspect`, { method: "POST" });
      if (!res.ok) throw new Error("Inspection failed.");
      const planRes = await apiFetch(`/api/jobs/${jobId}/inspect`, { cache: "no-store" });
      if (planRes.ok) {
        const data = await planRes.json();
        setPlan(data.plan ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Inspection failed.");
    } finally {
      setInspecting(false);
    }
  }

  if (notFound) {
    return (
      <div>
        <PageHeader title="Job not found" />
        <ErrorState title="This job doesn't exist" description="It may have been removed, or the link is incorrect." />
      </div>
    );
  }

  if (error && !job) {
    return (
      <div>
        <PageHeader title="Job detail" />
        <ErrorState description={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  if (loading || !job) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const canReview = jobState && ["READY_FOR_REVIEW", "APPROVED", "SUBMITTING", "SUBMITTED", "UNKNOWN", "FAILED"].includes(jobState);

  return (
    <div className="space-y-5">
      <PageHeader
        title={job.title}
        description={job.company}
        actions={
          <>
            {jobState && <WorkflowStateBadge state={jobState} />}
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <a href={job.url} target="_blank" rel="noreferrer">
                Original posting
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </a>
            </Button>
            {canReview && (
              <Button asChild size="sm">
                <Link href={`/review/${jobId}`}>Go to Review</Link>
              </Button>
            )}
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 p-4 text-sm text-muted-foreground">
          {job.location && (
            <span className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              {job.location}
            </span>
          )}
          {job.employmentType && (
            <span className="flex items-center gap-1.5">
              <Briefcase className="h-3.5 w-3.5" aria-hidden />
              {job.employmentType}
            </span>
          )}
          {job.seniority && <Badge variant="secondary">{job.seniority}</Badge>}
        </CardContent>
      </Card>

      {job.description && <p className="whitespace-pre-line rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">{job.description}</p>}

      <Tabs defaultValue="match" onValueChange={(v) => v === "screening" && loadScreening()}>
        <TabsList>
          <TabsTrigger value="match">Match Intelligence</TabsTrigger>
          <TabsTrigger value="resume">Resume &amp; Cover Letter</TabsTrigger>
          <TabsTrigger value="screening">Screening preview</TabsTrigger>
          <TabsTrigger value="inspection">Browser inspection</TabsTrigger>
        </TabsList>

        <TabsContent value="match">
          {matchLoading && !match ? <Skeleton className="h-80 w-full" /> : match ? <MatchBreakdown match={match} /> : <p className="text-sm text-muted-foreground">Match analysis unavailable.</p>}
        </TabsContent>

        <TabsContent value="resume">
          <TailorSummaryCard
            gaps={tailor?.gaps ?? []}
            validationStatus={(tailor?.validation.status as any) ?? null}
            onGenerate={generateTailoredDraft}
            generating={tailorLoading}
            generated={!!tailor}
          />
        </TabsContent>

        <TabsContent value="screening">
          {screeningLoading ? <Skeleton className="h-60 w-full" /> : screening ? <ScreeningPreviewTable answers={screening} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
        </TabsContent>

        <TabsContent value="inspection">
          <InspectionPanel plan={plan} onInspect={runInspection} inspecting={inspecting} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
