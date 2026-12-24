"use client";
import { ArrowUpRight, Bot, Check, ChevronDown, Download, FileText, Gauge, Info, MessageCircleQuestion, Plus, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { Job, ResumeVersion } from "@/lib/types";
import type { MatchEngineResult } from "@/lib/ai/matching";
import type { ValidationReport } from "@/lib/ai/validate";
import type { AnswerResult } from "@/lib/ai/screening";
import { api, errorText, timeAgo } from "./api";
import { BrowserInspectionPanel } from "./BrowserInspectionPanel";
import { ReviewCenterPanel } from "./ReviewCenterPanel";
import { Button, Card, Notice, SourceBadge, Spinner } from "./ui";

type Tailored = { version: ResumeVersion; gaps: string[]; validation: ValidationReport; draftId: string };

const VALIDATION_STYLES: Record<ValidationReport["status"], string> = {
  VERIFIED: "bg-legacy-soft text-legacy-accent-dark",
  NEEDS_REVIEW: "bg-legacy-warn-soft text-legacy-warn",
  UNSUPPORTED: "bg-legacy-danger-soft text-legacy-danger",
  CONTRADICTORY: "bg-legacy-danger-soft text-legacy-danger",
};
const VALIDATION_LABEL: Record<ValidationReport["status"], string> = {
  VERIFIED: "Verified against your facts",
  NEEDS_REVIEW: "Needs your review",
  UNSUPPORTED: "Unsupported claim found",
  CONTRADICTORY: "Contradicts your resume",
};

export function JobPanel({
  job,
  hasResume,
  versions,
  originalId,
  agentBusy,
  onVersionsChanged,
  onStart,
}: {
  job: Job;
  hasResume: boolean;
  versions: ResumeVersion[];
  originalId: string | null;
  agentBusy: boolean;
  onVersionsChanged: () => Promise<void>;
  onStart: (jobId: string, versionId: string) => Promise<void>;
}) {
  // Keyed by job id in the parent, so state resets per job.
  const [detail, setDetail] = useState<Job>(job);
  const [loading, setLoading] = useState(true);
  const [match, setMatch] = useState<MatchEngineResult | null>(null);
  const [matching, setMatching] = useState(false);
  const [tailored, setTailored] = useState<Tailored | null>(null);
  const [tailoring, setTailoring] = useState(false);
  const [showDesc, setShowDesc] = useState(false);
  const [showLetter, setShowLetter] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<AnswerResult[] | null>(null);
  const [answering, setAnswering] = useState(false);
  const [editedAnswers, setEditedAnswers] = useState<Record<string, string>>({});

  const existing = versions.find((v) => v.jobId === job.id);
  const tailoredVersion = tailored?.version ?? existing;
  const [useTailored, setUseTailored] = useState(true);
  const chosenVersion = useTailored && tailoredVersion ? tailoredVersion.id : originalId;

  const jobId = job.id;
  useEffect(() => {
    let alive = true;
    api<{ job: Job }>(`/api/jobs/${encodeURIComponent(jobId)}`)
      .then(({ job: full }) => alive && setDetail(full))
      .catch((err) => alive && setError(errorText(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [jobId]);

  const runMatch = async () => {
    setMatching(true);
    setError("");
    try {
      setMatch((await api<{ match: MatchEngineResult }>(`/api/jobs/${encodeURIComponent(job.id)}/match`, { method: "POST" })).match);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setMatching(false);
    }
  };

  const runScreening = async () => {
    setAnswering(true);
    setError("");
    try {
      const { answers: out } = await api<{ answers: AnswerResult[] }>(`/api/jobs/${encodeURIComponent(job.id)}/screening`, { method: "POST" });
      setAnswers(out);
      setEditedAnswers(Object.fromEntries(out.map((a) => [a.question, a.answer])));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setAnswering(false);
    }
  };

  const runTailor = async () => {
    setTailoring(true);
    setError("");
    try {
      const out = await api<Tailored>(`/api/jobs/${encodeURIComponent(job.id)}/tailor`, { method: "POST" });
      setTailored(out);
      setUseTailored(true);
      await onVersionsChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setTailoring(false);
    }
  };

  const start = async () => {
    if (!chosenVersion) return;
    setStarting(true);
    setError("");
    try {
      await onStart(job.id, chosenVersion);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Card className="enter lg:sticky lg:top-5 lg:max-h-[calc(100vh-2.5rem)] lg:overflow-y-auto">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SourceBadge source={detail.source} />
            {detail.postedAt && <span className="text-xs text-legacy-muted">Posted {timeAgo(detail.postedAt)}</span>}
          </div>
          <h2 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{detail.title || "Job posting"}</h2>
          <p className="mt-1 text-sm text-legacy-muted">
            {[detail.company, detail.location, detail.employmentType, detail.seniority].filter(Boolean).join(" · ")}
          </p>
        </div>
        <a href={detail.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-legacy-line px-3 py-2 text-sm text-legacy-muted hover:border-legacy-accent hover:text-legacy-accent">
          Open <ArrowUpRight size={14} />
        </a>
      </div>

      {detail.applyNote && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-legacy-paper px-3 py-2 text-xs text-legacy-muted">
          <Info size={14} className="mt-0.5 shrink-0" />
          {detail.applyNote}
        </p>
      )}

      {loading ? (
        <div className="mt-5"><Spinner label="Loading the full job description…" /></div>
      ) : detail.description ? (
        <div className="mt-4">
          <button onClick={() => setShowDesc(!showDesc)} className="flex items-center gap-1 text-sm font-semibold text-legacy-accent" aria-expanded={showDesc}>
            Job description <ChevronDown className={`h-4 w-4 transition ${showDesc ? "rotate-180" : ""}`} />
          </button>
          {showDesc && <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-line rounded-xl bg-legacy-paper p-3 text-sm leading-relaxed text-[#45443f]">{detail.description}</div>}
        </div>
      ) : (
        <div className="mt-4"><Notice tone="warn">The description couldn&apos;t be fetched from the server. The agent can still open and apply on the original page.</Notice></div>
      )}

      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}

      {!hasResume && (
        <div className="mt-5"><Notice tone="warn">Upload your resume above to analyze the match, tailor a resume and apply.</Notice></div>
      )}

      <div className="mt-6 border-t border-legacy-line pt-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Gauge size={17} className="text-legacy-accent" />
            <h3 className="font-semibold">Match analysis</h3>
          </div>
          {!match && (
            <Button variant="secondary" onClick={runMatch} busy={matching} disabled={!hasResume || loading || !detail.description}>
              Analyze
            </Button>
          )}
        </div>
        {match && (
          <div className="enter mt-3">
            <div className="flex items-end gap-3">
              <span className="text-4xl font-semibold tracking-tight text-legacy-accent">{match.score}</span>
              <span className="mb-1 text-xs text-legacy-muted">/ 100 · {match.confidence} confidence, an estimate not a verdict</span>
            </div>
            <p className="mt-2 text-sm text-[#45443f]">{match.explanation}</p>
            <div className="mt-3 grid gap-2">
              {match.components.map((c) => (
                <div key={c.key} className="flex items-center gap-2 text-xs">
                  <span className="w-36 shrink-0 text-legacy-muted">{c.label}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-legacy-paper">
                    <div className="h-full rounded-full bg-legacy-accent" style={{ width: `${Math.round(c.score * 100)}%` }} />
                  </div>
                  <span className="w-9 shrink-0 text-right font-semibold text-legacy-ink">{Math.round(c.score * 100)}%</span>
                </div>
              ))}
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Matched</p>
                {match.matchedRequirements.length ? (
                  match.matchedRequirements.map((x) => (
                    <p key={x} className="mt-1.5 flex gap-1.5 text-sm text-legacy-accent-dark"><Check size={15} className="mt-0.5 shrink-0" />{x}</p>
                  ))
                ) : (
                  <p className="mt-1.5 text-sm text-legacy-muted">None stated in the posting.</p>
                )}
                {match.transferableSkills.length > 0 && (
                  <p className="mt-2 text-xs text-legacy-muted"><strong className="text-legacy-ink">Transferable skills:</strong> {match.transferableSkills.join(", ")}</p>
                )}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-legacy-muted">Gaps</p>
                {match.missingRequirements.length ? (
                  match.missingRequirements.map((x) => (
                    <p key={x} className="mt-1.5 flex gap-1.5 text-sm text-legacy-muted"><Plus size={15} className="mt-0.5 shrink-0" />{x}</p>
                  ))
                ) : (
                  <p className="mt-1.5 text-sm text-legacy-muted">No gaps detected.</p>
                )}
                {match.experienceGaps.map((x) => (
                  <p key={x} className="mt-1.5 text-xs text-legacy-muted">{x}</p>
                ))}
              </div>
            </div>
            {match.eligibilityConcerns.length > 0 && (
              <div className="mt-3 rounded-xl bg-legacy-warn-soft px-3 py-2 text-sm text-legacy-warn">
                <strong>Worth confirming ({match.eligibilityStatus === "blocked" ? "blocked" : "needs confirmation"}):</strong>{" "}
                {match.eligibilityConcerns.join(" ")}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-legacy-line pt-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wand2 size={17} className="text-legacy-accent" />
            <h3 className="font-semibold">Tailored resume</h3>
          </div>
          <Button variant="secondary" onClick={runTailor} busy={tailoring} disabled={!hasResume || loading || !detail.description}>
            {tailoredVersion ? "Re-tailor" : "Tailor for this job"}
          </Button>
        </div>
        {tailoring && <p className="mt-3 text-sm text-legacy-muted">Rewriting your resume for this job description and rendering a PDF — about 20–40 seconds.</p>}
        {!tailoredVersion && !tailoring && (
          <p className="mt-2 text-sm text-legacy-muted">Reorders and rephrases your real experience for this job, checks every skill against your original resume, and writes a cover letter.</p>
        )}
        {tailoredVersion && (
          <div className="enter mt-3 grid gap-3">
            {tailoredVersion.changes && tailoredVersion.changes.length > 0 && (
              <ul className="grid gap-2">
                {tailoredVersion.changes.map((c, i) => (
                  <li key={i} className="rounded-xl bg-legacy-paper px-3 py-2 text-sm">
                    <span className="font-semibold">{c.section}:</span> {c.change}
                    <span className="block text-xs text-legacy-muted">{c.reason}</span>
                  </li>
                ))}
              </ul>
            )}
            {tailored?.gaps && tailored.gaps.length > 0 && (
              <p className="text-xs text-legacy-muted"><strong className="text-legacy-ink">Not claimed (not in your resume):</strong> {tailored.gaps.join("; ")}</p>
            )}
            {tailored?.validation && (
              <div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${VALIDATION_STYLES[tailored.validation.status]}`}>
                  {VALIDATION_LABEL[tailored.validation.status]}
                </span>
                {tailored.validation.checks.length > 0 && (
                  <ul className="mt-2 grid gap-1 text-xs text-legacy-muted">
                    {tailored.validation.checks.map((c, i) => (
                      <li key={i}>
                        <strong className="text-legacy-ink">{c.status}:</strong> {c.claim} — {c.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <iframe title="Tailored resume preview" src={`/api/resume/${tailoredVersion.id}#view=FitH`} className="h-[520px] w-full rounded-xl border border-legacy-line bg-white" />
            <div className="flex flex-wrap gap-2">
              <a href={`/api/resume/${tailoredVersion.id}?download`} className="inline-flex items-center gap-1.5 rounded-xl border border-legacy-line-strong px-3 py-2 text-sm font-semibold hover:border-legacy-accent hover:text-legacy-accent">
                <Download size={15} /> Resume PDF
              </a>
              {tailoredVersion.coverLetterFile && (
                <a href={`/api/resume/${tailoredVersion.id}?file=cover&download`} className="inline-flex items-center gap-1.5 rounded-xl border border-legacy-line-strong px-3 py-2 text-sm font-semibold hover:border-legacy-accent hover:text-legacy-accent">
                  <FileText size={15} /> Cover letter PDF
                </a>
              )}
              {tailoredVersion.coverLetter && (
                <button onClick={() => setShowLetter(!showLetter)} className="rounded-xl px-3 py-2 text-sm text-legacy-muted hover:text-legacy-ink">
                  {showLetter ? "Hide" : "Read"} cover letter
                </button>
              )}
            </div>
            {showLetter && <p className="whitespace-pre-line rounded-xl bg-legacy-paper p-3 text-sm leading-relaxed">{tailoredVersion.coverLetter}</p>}
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-legacy-line pt-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageCircleQuestion size={17} className="text-legacy-accent" />
            <h3 className="font-semibold">Screening answers</h3>
          </div>
          <Button variant="secondary" onClick={runScreening} busy={answering} disabled={!hasResume || loading}>
            {answers ? "Regenerate" : "Generate answers"}
          </Button>
        </div>
        {!answers && !answering && (
          <p className="mt-2 text-sm text-legacy-muted">Drafts answers to the standard screening questions from your approved facts — salary, notice period, sponsorship and similar fields always come verbatim from your saved preferences, never a guess.</p>
        )}
        {answers && (
          <div className="enter mt-3 grid gap-3">
            {answers.map((a) => (
              <div key={a.question} className="rounded-xl border border-legacy-line px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{a.question}</p>
                  <span className="shrink-0 text-xs text-legacy-muted">
                    {a.source === "missing_information" ? "needs your input" : a.source === "profile_field" ? "from your saved preferences" : a.source === "approved_memory" ? "reused approved answer" : `generated · ${Math.round(a.confidence * 100)}% confidence`}
                  </span>
                </div>
                {a.source === "missing_information" ? (
                  <p className="mt-1.5 text-sm text-legacy-warn">Add your {a.missingField} above to answer this question.</p>
                ) : (
                  <textarea
                    className="mt-1.5 w-full rounded-lg border border-legacy-line-strong bg-white px-2.5 py-2 text-sm outline-none focus:border-legacy-accent"
                    rows={2}
                    value={editedAnswers[a.question] ?? a.answer}
                    onChange={(e) => setEditedAnswers((all) => ({ ...all, [a.question]: e.target.value }))}
                  />
                )}
                {a.citedFactIds.length > 0 && <p className="mt-1 text-xs text-legacy-muted">Evidence: {a.citedFactIds.length} cited fact{a.citedFactIds.length === 1 ? "" : "s"}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      <BrowserInspectionPanel job={detail} />
      <ReviewCenterPanel job={detail} />

      <div id="apply" className="mt-6 border-t border-legacy-line pt-5">
        <div className="flex items-center gap-2">
          <Bot size={17} className="text-legacy-accent" />
          <h3 className="font-semibold">Apply with the browser agent</h3>
        </div>
        <p className="mt-2 text-sm text-legacy-muted">
          Opens the real application in a visible Chrome window, fills it from your resume and details, uploads your resume, and always
          stops for your explicit approval before the final submit click.
        </p>
        <fieldset className="mt-4 grid gap-2 text-sm">
          <legend className="mb-1 font-medium">Resume to upload</legend>
          {tailoredVersion && (
            <label className="flex items-center gap-2 rounded-xl border border-legacy-line px-3 py-2">
              <input type="radio" name={`ver-${job.id}`} checked={useTailored} onChange={() => setUseTailored(true)} />
              <span>Tailored PDF for {detail.company} <span className="text-legacy-muted">(+ cover letter)</span></span>
            </label>
          )}
          <label className="flex items-center gap-2 rounded-xl border border-legacy-line px-3 py-2">
            <input type="radio" name={`ver-${job.id}`} checked={!useTailored || !tailoredVersion} onChange={() => setUseTailored(false)} disabled={!originalId} />
            <span>Your original upload</span>
          </label>
        </fieldset>
        <Button className="mt-4 w-full py-3" onClick={start} busy={starting} disabled={!hasResume || !chosenVersion || agentBusy || loading}>
          <Bot size={17} /> {agentBusy ? "Another application is running" : "Run application agent"}
        </Button>
      </div>
    </Card>
  );
}
