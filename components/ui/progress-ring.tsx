import { cn } from "@/lib/utils";

/** SVG progress ring for a 0-100 score, e.g. match compatibility or completeness. */
export function ProgressRing({
  value,
  size = 72,
  strokeWidth = 6,
  label,
  className,
  colorClassName = "text-primary",
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  label?: React.ReactNode;
  className?: string;
  colorClassName?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  return (
    <div className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} strokeWidth={strokeWidth} className="fill-none stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={cn("fill-none transition-[stroke-dashoffset] duration-slow ease-out", colorClassName)}
          stroke="currentColor"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        {label ?? <span className="text-sm font-semibold tabular-nums">{Math.round(clamped)}%</span>}
      </div>
    </div>
  );
}
