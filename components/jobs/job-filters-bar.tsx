"use client";

import type { WorkflowState } from "@prisma/client";
import { LayoutGrid, List, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WORKFLOW_STATE_META } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import type { JobsFilters, JobsView } from "./types";

const WORKFLOW_STATES = Object.keys(WORKFLOW_STATE_META) as WorkflowState[];
const SCORE_BUCKETS: { label: string; min: number; max: number }[] = [
  { label: "Any score", min: 0, max: 100 },
  { label: "80-100 (strong)", min: 80, max: 100 },
  { label: "60-79 (good)", min: 60, max: 79 },
  { label: "40-59 (partial)", min: 40, max: 59 },
  { label: "Below 40", min: 0, max: 39 },
];

export function JobFiltersBar({
  filters,
  onChange,
  view,
  onViewChange,
  sort,
  onSortChange,
}: {
  filters: JobsFilters;
  onChange: (next: JobsFilters) => void;
  view: JobsView;
  onViewChange: (view: JobsView) => void;
  sort: string;
  onSortChange: (sort: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            placeholder="Search company or title…"
            className="pl-8"
            aria-label="Search jobs by company or title"
          />
        </div>

        <Select value={filters.state} onValueChange={(v) => onChange({ ...filters, state: v as JobsFilters["state"] })}>
          <SelectTrigger className="w-[170px]" aria-label="Filter by workflow state">
            <SelectValue placeholder="All states" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All states</SelectItem>
            {WORKFLOW_STATES.map((s) => (
              <SelectItem key={s} value={s}>
                {WORKFLOW_STATE_META[s].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={`${filters.minScore}-${filters.maxScore}`}
          onValueChange={(v) => {
            const bucket = SCORE_BUCKETS.find((b) => `${b.min}-${b.max}` === v) ?? SCORE_BUCKETS[0];
            onChange({ ...filters, minScore: bucket.min, maxScore: bucket.max });
          }}
        >
          <SelectTrigger className="w-[160px]" aria-label="Filter by compatibility score">
            <SelectValue placeholder="Any score" />
          </SelectTrigger>
          <SelectContent>
            {SCORE_BUCKETS.map((b) => (
              <SelectItem key={`${b.min}-${b.max}`} value={`${b.min}-${b.max}`}>
                {b.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sort} onValueChange={onSortChange}>
          <SelectTrigger className="w-[160px]" aria-label="Sort jobs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="updatedAt">Last activity</SelectItem>
            <SelectItem value="createdAt">Date imported</SelectItem>
            <SelectItem value="matchScore">Compatibility score</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex shrink-0 items-center gap-1 rounded-md border border-border p-0.5">
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-7 w-7", view === "table" && "bg-accent text-accent-foreground")}
          aria-pressed={view === "table"}
          aria-label="Table view"
          onClick={() => onViewChange("table")}
        >
          <List className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-7 w-7", view === "grid" && "bg-accent text-accent-foreground")}
          aria-pressed={view === "grid"}
          aria-label="Grid view"
          onClick={() => onViewChange("grid")}
        >
          <LayoutGrid className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
