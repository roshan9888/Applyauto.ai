"use client";

import type { ColumnDef } from "@/components/ui/data-table";
import { WorkflowStateBadge } from "@/components/ui/status-badge";
import { CompatibilityIndicator } from "./compatibility-indicator";
import type { JobTrackerItem } from "./types";

export const jobsTableColumns: ColumnDef<JobTrackerItem, any>[] = [
  {
    accessorKey: "title",
    header: "Role",
    cell: ({ row }) => (
      <div className="min-w-0 max-w-[280px]">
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
    header: "Compatibility",
    cell: ({ row }) => <CompatibilityIndicator score={row.original.matchScore} />,
  },
  {
    accessorKey: "lastActivityAt",
    header: "Last activity",
    cell: ({ row }) => <span className="text-xs text-muted-foreground">{new Date(row.original.lastActivityAt).toLocaleDateString()}</span>,
  },
];
