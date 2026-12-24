import type { LucideIcon } from "lucide-react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "./card";
import { Skeleton } from "./skeleton";

export function MetricCard({
  label,
  value,
  icon: Icon,
  hint,
  trend,
  loading,
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: string;
  /** Positive = improving, negative = regressing — caller decides which direction is "good" for this metric. */
  trend?: { value: number; label: string };
  loading?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="mt-2 h-7 w-20" />
          ) : (
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
          )}
          {hint && !loading && <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>}
          {trend && !loading && (
            <p className={cn("mt-1.5 inline-flex items-center gap-1 text-xs font-medium", trend.value >= 0 ? "text-success-text" : "text-destructive-text")}>
              {trend.value >= 0 ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />}
              {Math.abs(trend.value)}% {trend.label}
            </p>
          )}
        </div>
        {Icon && (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <Icon className="h-4.5 w-4.5" aria-hidden />
          </span>
        )}
      </CardContent>
    </Card>
  );
}
