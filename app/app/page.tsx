"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ApplicationRun, Job, Profile, ResumeVersion } from "@/lib/types";
import { api, errorText } from "./_components/api";
import { AddJobsPanel } from "./_components/AddJobsPanel";
import { AiStatusPanel } from "./_components/AiStatusPanel";
import { ApplicationTrackerPanel } from "./_components/ApplicationTrackerPanel";
import { History } from "./_components/History";
import { ReconciliationPanel } from "./_components/ReconciliationPanel";
import { JobList } from "./_components/JobList";
import { JobPanel } from "./_components/JobPanel";
import { ResumePanel } from "./_components/ResumePanel";
import { RunPanel } from "./_components/RunPanel";
import { Card, Eyebrow, Logo, Notice } from "./_components/ui";

type ProfileResponse = { profile: Profile; versions: ResumeVersion[]; openai: { configured: boolean; model: string; agentModel: string } };
const ACTIVE = ["running", "needs_input", "blocked", "awaiting_approval"];

export default function Workspace() {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState<Job | null>(null);
  const [runs, setRuns] = useState<ApplicationRun[]>([]);
  const [shownRun, setShownRun] = useState<ApplicationRun | null>(null);
  const [notice, setNotice] = useState("");

  const loadProfile = useCallback(async () => setData(await api<ProfileResponse>("/api/profile")), []);
  const loadRuns = useCallback(async () => {
    const { applications } = await api<{ applications: ApplicationRun[] }>("/api/applications");
    setRuns(applications);
    return applications;
  }, []);

  useEffect(() => {
    loadProfile().catch((err) => setNotice(errorText(err)));
    loadRuns()
      .then((all) => {
        const live = all.find((r) => ACTIVE.includes(r.status));
        if (live) setShownRun(live);
      })
      .catch(() => {});
  }, [loadProfile, loadRuns]);

  const start = async (jobId: string, resumeVersionId: string) => {
    const { run } = await api<{ run: ApplicationRun }>("/api/applications", { json: { jobId, resumeVersionId } });
    setShownRun(run);
    setRuns((all) => [run, ...all]);
    setTimeout(() => document.getElementById("agent")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const onRunUpdate = useCallback((run: ApplicationRun) => {
    setRuns((all) => all.map((r) => (r.id === run.id ? run : r)));
  }, []);

  const profile = data?.profile ?? null;
  const hasResume = Boolean(profile?.resume);
  const agentBusy = runs.some((r) => ACTIVE.includes(r.status));

  return (
    <main className="mx-auto min-h-screen max-w-[1240px] bg-legacy-paper px-4 pb-20 pt-5 text-legacy-ink sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-legacy-ink text-white"><Logo /></span>
          ApplyPilot AI
        </Link>
        <nav className="hidden items-center gap-1 text-sm text-legacy-muted md:flex" aria-label="Workspace">
          {[["add", "Add jobs"], ["resume", "Resume"], ["jobs", "Job queue"], ["history", "History"], ["tracker", "Tracker"]].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-lg px-3 py-1.5 hover:bg-black/[.04] hover:text-legacy-ink">{label}</a>
          ))}
        </nav>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${data?.openai.configured ? "bg-legacy-soft text-legacy-accent-dark" : "bg-legacy-danger-soft text-legacy-danger"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${data?.openai.configured ? "bg-legacy-accent" : "bg-legacy-danger"}`} />
          {data ? (data.openai.configured ? `OpenAI · ${data.openai.agentModel}` : "OpenAI key missing") : "Connecting…"}
        </span>
      </header>

      {data && !data.openai.configured && (
        <div className="mt-5"><Notice tone="error">Set OPENAI_API_KEY in .env.local and restart the dev server — resume parsing, matching, tailoring and the browser agent all use it.</Notice></div>
      )}
      {notice && <div className="mt-5"><Notice>{notice}</Notice></div>}

      <AddJobsPanel
        onImported={(found) => {
          setJobs((all) => {
            const byId = new Map(all.map((j) => [j.id, j]));
            for (const job of found) byId.set(job.id, job);
            return [...found.filter((j) => !all.some((a) => a.id === j.id)), ...all.map((j) => byId.get(j.id) ?? j)];
          });
          setSelected((s) => s ?? found[0] ?? null);
          if (found.length) setTimeout(() => document.getElementById("jobs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
        }}
      />

      <ResumePanel profile={profile} versions={data?.versions ?? []} onChange={loadProfile} />

      <AiStatusPanel />

      <ReconciliationPanel />

      {shownRun && (
        <div className="mt-6">
          <RunPanel
            key={shownRun.id}
            initial={shownRun}
            onUpdate={onRunUpdate}
            canRestart={!agentBusy}
            onRestart={(r) => start(r.jobId, r.resumeVersionId)}
          />
        </div>
      )}

      <section id="jobs" className="mt-6 grid scroll-mt-6 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(380px,0.95fr)]">
        <div>
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <Eyebrow>Job queue</Eyebrow>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{jobs.length ? "Jobs you've added" : "Paste a link above to get started"}</h2>
            </div>
            {jobs.length > 0 && <span className="text-sm text-legacy-muted">{jobs.length} job{jobs.length === 1 ? "" : "s"}</span>}
          </div>
          {jobs.length ? (
            <JobList jobs={jobs} selectedId={selected?.id} onSelect={setSelected} />
          ) : (
            <Card className="text-center">
              <p className="text-sm text-legacy-muted">Jobs you add above will appear here, each with its own match analysis and tailored resume.</p>
            </Card>
          )}
        </div>
        <div>
          {selected ? (
            <JobPanel
              key={selected.id}
              job={selected}
              hasResume={hasResume}
              versions={data?.versions ?? []}
              originalId={profile?.originalResumeId ?? null}
              agentBusy={agentBusy}
              onVersionsChanged={loadProfile}
              onStart={start}
            />
          ) : (
            <Card className="lg:sticky lg:top-5">
              <Eyebrow>How it works</Eyebrow>
              <ol className="mt-3 grid gap-3 text-sm text-legacy-muted">
                <li><strong className="text-legacy-ink">1. Upload your resume.</strong> Parsed into structured facts the agent is allowed to use.</li>
                <li><strong className="text-legacy-ink">2. Paste a job link or import a CSV.</strong> You choose every posting — nothing is discovered automatically.</li>
                <li><strong className="text-legacy-ink">3. Tailor.</strong> A job-specific PDF resume and cover letter, without invented experience.</li>
                <li><strong className="text-legacy-ink">4. Run the agent.</strong> It fills the real form in Chrome, asks you what it doesn&apos;t know, and waits for your explicit approval before every submission.</li>
              </ol>
            </Card>
          )}
        </div>
      </section>

      <div className="mt-6">
        <History
          runs={runs}
          selectedId={shownRun?.id}
          onOpen={(r) => {
            setShownRun(r);
            setTimeout(() => document.getElementById("agent")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
          }}
        />
      </div>

      <ApplicationTrackerPanel />
    </main>
  );
}
