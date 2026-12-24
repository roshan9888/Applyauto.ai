import { ProgressRing } from "@/components/ui/progress-ring";

export function CompletenessRing({ pct }: { pct: number }) {
  const color = pct >= 80 ? "text-success" : pct >= 50 ? "text-warning" : "text-destructive";
  return <ProgressRing value={pct} size={56} strokeWidth={5} colorClassName={color} label={<span className="text-xs font-semibold tabular-nums">{Math.round(pct)}%</span>} />;
}
