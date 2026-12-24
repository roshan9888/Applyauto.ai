"use client";

import { AlertTriangle, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ProgressRing } from "@/components/ui/progress-ring";
import { cn } from "@/lib/utils";

export type MatchComponent = { key: string; label: string; score: number; weight: number; detail: string };
export type EvidenceItem = { factId?: string; text?: string; source?: string; [key: string]: unknown };
export type MatchEvidenceGroup = { requirement: string; items: EvidenceItem[] };

export type MatchEngineResult = {
  score: number;
  confidence: "low" | "medium" | "high";
  components: MatchComponent[];
  matchedRequirements: string[];
  missingRequirements: string[];
  transferableSkills: string[];
  experienceGaps: string[];
  eligibilityConcerns: string[];
  eligibilityStatus: "clear" | "needs_confirmation" | "blocked";
  evidence: MatchEvidenceGroup[];
  explanation: string;
};

const RING_COLOR = (score: number) => (score >= 80 ? "text-success" : score >= 60 ? "text-primary" : score >= 40 ? "text-warning" : "text-destructive");

export function MatchBreakdown({ match }: { match: MatchEngineResult }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center gap-4 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-start">
        <ProgressRing value={match.score} size={96} strokeWidth={8} colorClassName={RING_COLOR(match.score)} />
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-sm font-semibold">
            Compatibility score — <span className="capitalize">{match.confidence}</span> confidence
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{match.explanation}</p>
          <p className="mt-2 text-xs font-medium text-muted-foreground">
            An internal, explainable compatibility score — never an employer ATS score or interview probability.
          </p>
        </div>
      </div>

      {match.eligibilityStatus !== "clear" && (
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          <div>
            <p className="font-medium text-warning-text">{match.eligibilityStatus === "blocked" ? "Eligibility blocked" : "Needs confirmation"}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
              {match.eligibilityConcerns.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-sm font-semibold">Weighted requirement analysis</p>
        <div className="space-y-3">
          {match.components.map((c) => (
            <div key={c.key}>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium">
                  {c.label} <span className="text-muted-foreground">· weight {Math.round(c.weight * 100)}%</span>
                </span>
                <span className="tabular-nums text-muted-foreground">{Math.round(c.score)}%</span>
              </div>
              <Progress
                value={c.score}
                aria-label={`${c.label}: ${Math.round(c.score)}%`}
                indicatorClassName={c.score >= 80 ? "bg-success" : c.score >= 60 ? "bg-primary" : c.score >= 40 ? "bg-warning" : "bg-destructive"}
              />
              <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-semibold">Matched requirements</p>
          <div className="flex flex-wrap gap-1.5">
            {match.matchedRequirements.length === 0 ? (
              <p className="text-xs text-muted-foreground">None identified.</p>
            ) : (
              match.matchedRequirements.map((r) => (
                <Badge key={r} variant="success">
                  {r}
                </Badge>
              ))
            )}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">Missing requirements</p>
          <div className="flex flex-wrap gap-1.5">
            {match.missingRequirements.length === 0 ? (
              <p className="text-xs text-muted-foreground">None identified.</p>
            ) : (
              match.missingRequirements.map((r) => (
                <Badge key={r} variant="warning">
                  {r}
                </Badge>
              ))
            )}
          </div>
        </div>
      </div>

      {match.transferableSkills.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">Transferable skills</p>
          <div className="flex flex-wrap gap-1.5">
            {match.transferableSkills.map((s) => (
              <Badge key={s} variant="secondary">
                {s}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {match.experienceGaps.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">Experience gaps</p>
          <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {match.experienceGaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </div>
      )}

      {(match.missingRequirements.length > 0 || match.experienceGaps.length > 0) && (
        <div className="rounded-md border border-border bg-muted/30 p-4">
          <p className="text-sm font-semibold">Recommended resume improvements</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {match.missingRequirements.map((r) => (
              <li key={r}>Your resume doesn&apos;t yet mention <strong className="text-foreground">{r}</strong> — consider adding evidence of this experience before tailoring.</li>
            ))}
            {match.experienceGaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </div>
      )}

      {match.evidence.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">Evidence</p>
          <div className="space-y-1.5">
            {match.evidence.map((group) => (
              <EvidenceRow key={group.requirement} group={group} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EvidenceRow({ group }: { group: MatchEvidenceGroup }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-muted/40"
        aria-expanded={open}
      >
        {group.requirement}
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ul className="space-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {group.items.length === 0 ? <li>No supporting evidence found.</li> : group.items.map((item, i) => <li key={item.factId ?? i}>{item.text ?? JSON.stringify(item)}</li>)}
        </ul>
      )}
    </div>
  );
}
