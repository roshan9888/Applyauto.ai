"use client";

import type { ColumnDef } from "@/components/ui/data-table";
import { ExecutionModeBadge, WorkflowStateBadge } from "@/components/ui/status-badge";
import type { TrackerItem } from "./types";

function scoreTone(score: number | null) {
  if (score == null) return "text-muted-foreground";
  if (score >= 80) return "text-success-text";
  if (score >= 60) return "text-foreground";
  if (score >= 40) return "text-warning-text";
  return "text-destructive-text";
}

export const trackerTableColumns: ColumnDef<TrackerItem, any>[] = [
  {
    accessorKey: "title",
    header: "Role",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.original.title}</p>
        <p className="truncate text-xs text-muted-foreground">{row.original.company}</p>
      </div>
    ),
  },
  {
    accessorKey: "state",
    header: "Status",
    cell: ({ row }) => <WorkflowStateBadge state={row.original.state} />,
  },
  {
    accessorKey: "matchScore",
    header: "Match",
    cell: ({ row }) => <span className={`text-sm font-semibold tabular-nums ${scoreTone(row.original.matchScore)}`}>{row.original.matchScore != null ? `${row.original.matchScore}%` : "—"}</span>,
  },
  {
    accessorKey: "executionMode",
    header: "Execution",
    cell: ({ row }) => (row.original.executionMode ? <ExecutionModeBadge mode={row.original.executionMode} /> : <span className="text-xs text-muted-foreground">—</span>),
  },
  {
    accessorKey: "lastActivityAt",
    header: "Last activity",
    cell: ({ row }) => <span className="text-xs text-muted-foreground">{new Date(row.original.lastActivityAt).toLocaleString()}</span>,
  },
];
