import { Building2, Clock } from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { WorkflowStateBadge } from "@/components/ui/status-badge";
import { CompatibilityIndicator } from "./compatibility-indicator";
import type { JobTrackerItem } from "./types";

export function JobCard({ item }: { item: JobTrackerItem }) {
  return (
    <Link href={`/jobs/${item.jobId}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
      <Card className="h-full transition-colors hover:bg-muted/40">
        <CardContent className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{item.title}</p>
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                <Building2 className="h-3 w-3 shrink-0" aria-hidden />
                {item.company}
              </p>
            </div>
            <CompatibilityIndicator score={item.matchScore} />
          </div>

          <div className="mt-auto flex items-center justify-between gap-2 pt-1">
            <WorkflowStateBadge state={item.state} />
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3" aria-hidden />
              {new Date(item.lastActivityAt).toLocaleDateString()}
            </span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
