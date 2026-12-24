import { cn } from "@/lib/utils";

/** score ranges → tone, shared by every place a compatibility score is shown in the Job Workspace. */
export function scoreTone(score: number | null): "success" | "default" | "warning" | "muted" {
  if (score == null) return "muted";
  if (score >= 80) return "success";
  if (score >= 60) return "default";
  if (score >= 40) return "warning";
  return "muted";
}

const DOT_CLASSES: Record<ReturnType<typeof scoreTone>, string> = {
  success: "bg-success",
  default: "bg-primary",
  warning: "bg-warning",
  muted: "bg-muted-foreground/40",
};

const TEXT_CLASSES: Record<ReturnType<typeof scoreTone>, string> = {
  success: "text-success-text",
  default: "text-primary-text",
  warning: "text-warning-text",
  muted: "text-muted-foreground",
};

/** A compact colored dot + score chip — the one place compatibility color-coding is defined, reused by both table and grid views. */
export function CompatibilityIndicator({ score, className }: { score: number | null; className?: string }) {
  const tone = scoreTone(score);
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium tabular-nums", TEXT_CLASSES[tone], className)}>
      <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASSES[tone])} aria-hidden />
      {score != null ? `${score}%` : "—"}
    </span>
  );
}
