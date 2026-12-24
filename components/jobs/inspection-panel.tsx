"use client";

import { AlertCircle, CheckCircle2, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { FieldCategory, MissingInformationItem, ProposedAnswer } from "@/lib/browser/types";

export type InspectionPlan = {
  id: string;
  version: number;
  platform: string;
  verifiedDestination: string;
  fieldCount: number;
  classifiedCount: number;
  proposedAnswers: ProposedAnswer[];
  missingInformation: MissingInformationItem[];
  validationErrors: string[];
  requiredHumanDecisions: string[];
  createdAt: string;
};

function categoryLabel(category: FieldCategory | string) {
  return category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function InspectionPanel({
  plan,
  onInspect,
  inspecting,
}: {
  plan: InspectionPlan | null;
  onInspect: () => void;
  inspecting: boolean;
}) {
  if (!plan) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-10 text-center">
        <Search className="h-6 w-6 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">No inspection on file for this job yet</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Inspection is read-only — it discovers and classifies this form&apos;s fields but never fills, clicks or submits anything on a real posting.
        </p>
        <Button size="sm" onClick={onInspect} busy={inspecting}>
          Start inspection
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <Badge variant="outline" className="capitalize">
            {plan.platform}
          </Badge>
          <span className="text-muted-foreground">
            {plan.classifiedCount} of {plan.fieldCount} fields classified
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={onInspect} busy={inspecting} className="gap-1.5">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          Re-inspect
        </Button>
      </div>

      {plan.missingInformation.length > 0 && (
        <div className="rounded-md border border-warning/30 bg-warning/5 p-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-warning-text">
            <AlertCircle className="h-4 w-4" aria-hidden />
            Missing information ({plan.missingInformation.length})
          </p>
          <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
            {plan.missingInformation.map((m) => (
              <li key={m.fieldId}>{m.question}</li>
            ))}
          </ul>
        </div>
      )}

      {plan.validationErrors.length > 0 && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive-text">{plan.validationErrors.join(" · ")}</div>
      )}

      {plan.missingInformation.length === 0 && plan.validationErrors.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs text-success-text">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          No missing information or validation errors detected.
        </p>
      )}

      <div className="overflow-hidden rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Field</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Proposed answer</TableHead>
              <TableHead>Confidence</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plan.proposedAnswers.map((a) => (
              <TableRow key={a.fieldId}>
                <TableCell className="max-w-[180px] truncate text-sm">{a.question}</TableCell>
                <TableCell>
                  <Badge variant="secondary">{categoryLabel(a.category)}</Badge>
                </TableCell>
                <TableCell className="max-w-[160px] truncate text-sm">
                  {a.reviewRequired ? <Badge variant="warning">Review required</Badge> : a.answer}
                </TableCell>
                <TableCell className="text-xs tabular-nums text-muted-foreground">{Math.round(a.confidence * 100)}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
