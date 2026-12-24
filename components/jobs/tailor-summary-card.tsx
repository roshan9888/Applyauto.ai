"use client";

import { ArrowRight, FileText } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type ValidationStatus = "VERIFIED" | "NEEDS_REVIEW" | "UNSUPPORTED" | "CONTRADICTORY";
const VALIDATION_TONE: Record<ValidationStatus, "success" | "warning" | "destructive"> = {
  VERIFIED: "success",
  NEEDS_REVIEW: "warning",
  UNSUPPORTED: "destructive",
  CONTRADICTORY: "destructive",
};

export function TailorSummaryCard({
  gaps,
  validationStatus,
  onGenerate,
  generating,
  generated,
}: {
  gaps: string[];
  validationStatus: ValidationStatus | null;
  onGenerate: () => void;
  generating: boolean;
  generated: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="h-4 w-4 text-primary" aria-hidden />
          Tailored resume
        </p>
        {!generated && (
          <Button size="sm" onClick={onGenerate} busy={generating}>
            Generate tailored draft
          </Button>
        )}
      </div>

      {generated ? (
        <>
          {validationStatus && (
            <p className="text-sm">
              Validation status: <Badge variant={VALIDATION_TONE[validationStatus]}>{validationStatus.replace(/_/g, " ")}</Badge>
            </p>
          )}
          {gaps.length > 0 ? (
            <div>
              <p className="text-xs font-medium text-muted-foreground">Carried over with gaps:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                {gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No content was dropped while tailoring.</p>
          )}
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/resume">
              Open in Resume Studio
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Generate an evidence-grounded, validated draft tailored to this role, then review the full side-by-side comparison in Resume Studio.</p>
      )}
    </div>
  );
}
