import { Clock, RefreshCw, XCircle } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export type InspectionTrackerItem = {
  applicationId: string;
  jobId: string;
  company: string;
  title: string;
  state: string;
};

export function InspectionSessionCard({ item, onReinspect, busy }: { item: InspectionTrackerItem; onReinspect: () => void; busy?: boolean }) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{item.title}</p>
          <p className="truncate text-xs text-muted-foreground">{item.company}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="info">
            <Clock className="h-3 w-3" aria-hidden />
            {item.state.replace(/_/g, " ").toLowerCase()}
          </Badge>
          <Button variant="outline" size="sm" onClick={onReinspect} busy={busy}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Reinspect
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href={`/jobs/${item.jobId}`}>Open</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function SessionStatusBadge({ status }: { status: string }) {
  const variant = status === "closed" ? "secondary" : status === "crashed" ? "destructive" : "info";
  return <Badge variant={variant}>{status}</Badge>;
}

export { XCircle };
