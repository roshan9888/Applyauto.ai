import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const SENSITIVE = new Set(["demographic_info", "consent", "work_authorization", "sponsorship"]);

export function FieldCategoryBadge({ category, reviewRequired }: { category: string; reviewRequired?: boolean }) {
  const sensitive = SENSITIVE.has(category) || reviewRequired;
  return (
    <Badge variant={sensitive ? "warning" : "secondary"} className={cn("font-normal")}>
      {category.replace(/_/g, " ")}
      {sensitive && " · review required"}
    </Badge>
  );
}

export function ConfidenceMeter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const tone = pct >= 80 ? "bg-success" : pct >= 50 ? "bg-warning" : "bg-destructive";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}
